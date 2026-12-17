'use client'

import {
  Timestamp, collection, doc, getDoc, getDocs, query, where, serverTimestamp, updateDoc,
  writeBatch, runTransaction,
} from 'firebase/firestore'
import { auth, db } from '@/lib/firebase'

type InviteInput = {
  businessName: string; contactName?: string; email?: string; phone?: string; website?: string;
  vendorType: string; committeeNotes?: string; businessDescription?: string; expectedOfferings?: string;
}
const randomToken = () => {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
}
export async function hashInvitationToken(token: string) {
  const bytes = new TextEncoder().encode(token)
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
}
const registrationUrl = (token: string) => `${window.location.origin}/register/${token}`
async function invitationExpiry() {
  const settings = await getDoc(doc(db, 'settings', 'invitations'))
  const days = Math.max(1, Math.min(365, Number(settings.data()?.defaultExpirationDays || 30)))
  return Timestamp.fromMillis(Date.now() + days * 86_400_000)
}
function requireAdminSession() {
  if (!auth.currentUser) throw new Error('Sign in with an enabled committee account.')
  return auth.currentUser.uid
}
function logEvent(batch: ReturnType<typeof writeBatch>, event: Record<string, unknown>) {
  batch.set(doc(collection(db, 'activityLogs')), { ...event, actorId: auth.currentUser?.uid || null, createdAt: serverTimestamp() })
}

export async function createVendorInvitation(input: InviteInput) {
  const uid = requireAdminSession()
  const settings = await getDoc(doc(db, 'settings', 'registration'))
  if (!input.businessName.trim()) throw new Error('Business name is required.')
  if (!['food', 'product'].includes(input.vendorType)) throw new Error('Choose a vendor type.')
  if (input.vendorType === 'food' && settings.data()?.foodEnabled === false) throw new Error('Food vendor registration is currently disabled.')
  if (input.vendorType === 'product' && settings.data()?.productEnabled === false) throw new Error('Product vendor registration is currently disabled.')
  const token = randomToken()
  const tokenHash = await hashInvitationToken(token)
  const vendorRef = doc(collection(db, 'vendors'))
  const inviteRef = doc(db, 'invitations', tokenHash)
  const expiresAt = await invitationExpiry()
  const batch = writeBatch(db)
  batch.set(vendorRef, {
    vendorId: vendorRef.id, businessName: input.businessName.trim(), contactName: (input.contactName || '').trim(),
    contactEmail: (input.email || '').trim().toLowerCase(), phone: (input.phone || '').trim(), website: (input.website || '').trim(),
    vendorType: input.vendorType, status: 'invited', invitationId: tokenHash,
    committeeNotes: (input.committeeNotes || '').trim(), businessDescription: (input.businessDescription || '').trim(), expectedOfferings: (input.expectedOfferings || '').trim(), createdBy: uid,
    createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
  })
  batch.set(doc(db, 'invitationSecrets', vendorRef.id), { url: registrationUrl(token), tokenHash, vendorId: vendorRef.id, createdAt: serverTimestamp() })
  batch.set(inviteRef, {
    invitationId: tokenHash, tokenHash, vendorId: vendorRef.id,
    businessName: input.businessName.trim(), contactName: (input.contactName || '').trim(),
    recipientEmail: (input.email || '').trim().toLowerCase(), phone: (input.phone || '').trim(),
    vendorType: input.vendorType, status: 'active', createdBy: uid,
    createdAt: serverTimestamp(), expiresAt, usedAt: null, revokedAt: null,
  })
  logEvent(batch, { type: 'vendor_invited', vendorId: vendorRef.id })
  await batch.commit()
  return { vendorId: vendorRef.id, url: registrationUrl(token), expiresAt: expiresAt.toDate().toISOString() }
}

export async function regenerateVendorInvitation(vendorId: string) {
  const uid = requireAdminSession()
  const vendorRef = doc(db, 'vendors', vendorId)
  const snapshot = await getDoc(vendorRef)
  if (!snapshot.exists()) throw new Error('Vendor was not found.')
  const vendor = snapshot.data()
  if (vendor.status === 'registered') throw new Error('Registered vendors do not need a replacement link.')
  const oldId = String(vendor.invitationId || '')
  const token = randomToken()
  const tokenHash = await hashInvitationToken(token)
  const newRef = doc(db, 'invitations', tokenHash)
  const expiresAt = await invitationExpiry()
  const batch = writeBatch(db)
  if (oldId) {
    const oldRef = doc(db, 'invitations', oldId)
    const old = await getDoc(oldRef)
    if (old.exists() && old.data().status === 'active') batch.update(oldRef, { status: 'revoked', revokedAt: serverTimestamp(), revokedBy: uid })
  }
  batch.set(doc(db, 'invitationSecrets', vendorId), { url: registrationUrl(token), tokenHash, vendorId, createdAt: serverTimestamp() })
  batch.set(newRef, {
    invitationId: tokenHash, tokenHash, vendorId, businessName: vendor.businessName || '',
    contactName: vendor.contactName || '', recipientEmail: String(vendor.contactEmail || '').toLowerCase(),
    phone: vendor.phone || '', vendorType: vendor.vendorType || 'food',
    status: 'active', createdBy: uid, createdAt: serverTimestamp(), expiresAt, usedAt: null, revokedAt: null,
  })
  batch.update(vendorRef, { invitationId: tokenHash, updatedAt: serverTimestamp() })
  logEvent(batch, { type: 'invitation_regenerated', vendorId })
  await batch.commit()
  return { url: registrationUrl(token), expiresAt: expiresAt.toDate().toISOString() }
}

export async function revokeVendorInvitation(invitationId: string, vendorId?: string) {
  requireAdminSession()
  const batch = writeBatch(db)
  batch.update(doc(db, 'invitations', invitationId), { status: 'revoked', revokedAt: serverTimestamp() })
  logEvent(batch, { type: 'invitation_revoked', vendorId: vendorId || null })
  await batch.commit()
}

export async function approveVendorApplication(applicationId: string) {
  const uid = requireAdminSession()
  const applicationRef = doc(db, 'applications', applicationId)
  const applicationSnapshot = await getDoc(applicationRef)
  if (!applicationSnapshot.exists() || applicationSnapshot.data().status !== 'pending') throw new Error('This application is no longer awaiting review.')
  const a = applicationSnapshot.data()
  const input: InviteInput = {
    businessName: String(a.businessName || ''), contactName: String(a.contactName || ''),
    email: String(a.email || '').toLowerCase(), phone: String(a.phone || ''),
    vendorType: a.vendorType === 'product' ? 'product' : 'food', committeeNotes: '',
  }
  const token = randomToken()
  const tokenHash = await hashInvitationToken(token)
  const vendorRef = doc(collection(db, 'vendors'))
  const invitationRef = doc(db, 'invitations', tokenHash)
  const expiresAt = await invitationExpiry()
  const batch = writeBatch(db)
  batch.set(vendorRef, {
    vendorId: vendorRef.id, businessName: input.businessName, contactName: input.contactName,
    contactEmail: input.email, phone: input.phone || '', website: String(a.website || ''),
    vendorType: input.vendorType, status: 'invited', invitationId: tokenHash, committeeNotes: '',
    createdBy: uid, createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
    interestApplicationId: applicationId, businessDescription: String(a.description || ''),
    expectedOfferings: String(a.offerings || ''),
  })
  batch.set(doc(db, 'invitationSecrets', vendorRef.id), { url: registrationUrl(token), tokenHash, vendorId: vendorRef.id, createdAt: serverTimestamp() })
  batch.set(invitationRef, {
    invitationId: tokenHash, tokenHash, vendorId: vendorRef.id, businessName: input.businessName.trim(),
    contactName: (input.contactName || '').trim(), recipientEmail: (input.email || '').trim().toLowerCase(), phone: (input.phone || '').trim(), website: (input.website || '').trim(), businessDescription: (input.businessDescription || '').trim(), expectedOfferings: (input.expectedOfferings || '').trim(),
    vendorType: input.vendorType, status: 'active', createdBy: uid, createdAt: serverTimestamp(),
    expiresAt, usedAt: null, revokedAt: null,
  })
  batch.update(applicationRef, { status: 'approved', reviewedBy: uid, reviewedAt: serverTimestamp(), vendorId: vendorRef.id })
  logEvent(batch, { type: 'application_approved', applicationId, vendorId: vendorRef.id })
  await batch.commit()
  return { vendorId: vendorRef.id, url: registrationUrl(token), expiresAt: expiresAt.toDate().toISOString() }
}

export async function reviewVendorApplication(applicationId: string, decision: 'rejected' | 'more_info', committeeNotes: string) {
  requireAdminSession()
  if (decision === 'more_info' && !committeeNotes.trim()) throw new Error('Add a note describing the information needed.')
  const batch = writeBatch(db)
  batch.update(doc(db, 'applications', applicationId), {
    status: decision, committeeNotes: committeeNotes.trim(), reviewedBy: auth.currentUser?.uid,
    reviewedAt: serverTimestamp(),
  })
  logEvent(batch, { type: decision === 'rejected' ? 'application_rejected' : 'application_more_info', applicationId })
  await batch.commit()
}

export async function submitVendorRegistration(token: string, registration: Record<string, unknown>, agreement: Record<string, unknown>) {
  const tokenHash = await hashInvitationToken(token)
  const inviteRef = doc(db, 'invitations', tokenHash)
  const inviteSnapshot = await getDoc(inviteRef)
  if (!inviteSnapshot.exists()) throw new Error('This invitation is invalid or unavailable.')
  const vendorId = String(inviteSnapshot.data().vendorId || '')
  if (!vendorId) throw new Error('This invitation is incomplete. Contact the committee.')
  const vendorRef = doc(db, 'vendors', vendorId)
  const contractRef = doc(db, 'contracts', vendorId)
  const contractSettingsRef = doc(db, 'settings', 'contracts')
  const publicSettingsRef = doc(db, 'settings', 'public')
  const registrationSettingsRef = doc(db, 'settings', 'registration')
  const [contractSettings, publicSettings, registrationSettings] = await Promise.all([getDoc(contractSettingsRef), getDoc(publicSettingsRef), getDoc(registrationSettingsRef)])
  const signature = String(agreement.signatureDataUrl || '')
  if (!/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(signature) || signature.length > 220000) throw new Error('Please provide a valid signature.')
  if (agreement.readToEnd !== true || agreement.readAcknowledged !== true || agreement.finalConsent !== true || agreement.paymentAcknowledged !== true) throw new Error('Complete every agreement and payment acknowledgment before submitting.')
  if (!String(agreement.printedName || '').trim()) throw new Error('Enter your printed legal name.')
  const contract = contractSettings.data() || {}
  if (!contract.text || !contract.version) throw new Error('The committee has not configured the vendor agreement yet.')
  const provisions = Array.isArray(contract.provisions) ? contract.provisions as { id: string; text: string; version?: string }[] : []
  const initials = agreement.initials && typeof agreement.initials === 'object' ? agreement.initials as Record<string, string> : {}
  for (const item of provisions) if (!String(initials[item.id] || '').trim()) throw new Error('Initial every required agreement provision.')
  await runTransaction(db, async tx => {
    const [invite, vendor] = await Promise.all([tx.get(inviteRef), tx.get(vendorRef)])
    if (!invite.exists() || !vendor.exists() || invite.data().status !== 'active') throw new Error('This invitation is no longer active.')
    if (!invite.data().expiresAt || invite.data().expiresAt.toMillis() <= Date.now()) throw new Error('This invitation has expired.')
    if (vendor.data().status === 'registered') throw new Error('This vendor is already registered.')
    const submittedBusinessName = String(registration.businessName || '').trim()
    const submittedVendorType = String(registration.vendorType || '')
    if (!submittedBusinessName || !['food', 'product'].includes(submittedVendorType)) throw new Error('Enter a business name and choose a vendor type.')
    const registrationConfig = registrationSettings.data() || {}
    if (submittedVendorType === 'food' && registrationConfig.foodEnabled === false) throw new Error('Food vendor registration is currently disabled.')
    if (submittedVendorType === 'product' && registrationConfig.productEnabled === false) throw new Error('Product vendor registration is currently disabled.')
    const now = serverTimestamp()
    tx.set(contractRef, {
      vendorId, contractVersion: String(contract.version), contractTitle: String(contract.title || 'Vendor agreement'),
      contractTextSnapshot: String(contract.text),
      provisions: provisions.map(item => ({ id: item.id, text: item.text, version: item.version || contract.version, initials: String(initials[item.id]).trim().slice(0, 8) })),
      signatureDataUrl: signature, printedName: String(agreement.printedName).trim(),
      invitedEmail: String(invite.data().recipientEmail || ''), signatureTimestamp: now,
      readToEnd: true, readAcknowledged: true, finalConsent: true, finalAcknowledgment: true,
      finalAcknowledgmentAt: now, createdAt: now,
    })
    tx.update(vendorRef, {
      businessName: submittedBusinessName, contactName: String(registration.contactName || '').trim(), contactEmail: String(registration.contactEmail || '').trim().toLowerCase(), phone: String(registration.phone || '').trim(), website: String(registration.website || '').trim(), vendorType: submittedVendorType,
      businessDescription: String(registration.description || '').trim(), expectedOfferings: String(registration.products || registration.menu || '').trim(),
      status: 'registered', registrationData: registration, registeredAt: now, updatedAt: now, contractId: vendorId,
      paymentData: {
        acknowledged: true, acknowledgedAt: now, verified: false,
        fee: submittedVendorType === 'food' ? publicSettings.data()?.foodFee ?? null : publicSettings.data()?.productFee ?? null,
        instructions: publicSettings.data()?.paymentInstructions || '',
        externalUrl: publicSettings.data()?.paymentUrl || null,
      },
    })
    tx.update(inviteRef, { status: 'used', usedAt: now, businessName: submittedBusinessName, contactName: String(registration.contactName || '').trim(), recipientEmail: String(registration.contactEmail || '').trim().toLowerCase(), phone: String(registration.phone || '').trim(), vendorType: submittedVendorType })
  })
  return { reference: vendorId }
}

export async function savePortalSettings(payload: {
  public: Record<string, unknown>; invitations: Record<string, unknown>;
  registration: Record<string, unknown>; contracts: Record<string, unknown>;
}) {
  requireAdminSession()
  const contractRef = doc(db, 'settings', 'contracts')
  const currentContract = await getDoc(contractRef)
  const nextContract = payload.contracts
  if (nextContract.text && currentContract.exists() && currentContract.data().text !== nextContract.text && currentContract.data().version === nextContract.version) {
    throw new Error('Changing agreement text requires a new contract version.')
  }
  const batch = writeBatch(db)
  batch.set(doc(db, 'settings', 'public'), { ...payload.public, updatedAt: serverTimestamp() }, { merge: true })
  batch.set(doc(db, 'settings', 'invitations'), { ...payload.invitations, updatedAt: serverTimestamp() }, { merge: true })
  batch.set(doc(db, 'settings', 'registration'), { ...payload.registration, updatedAt: serverTimestamp() }, { merge: true })
  if (nextContract.title && nextContract.version && nextContract.text) batch.set(contractRef, { ...nextContract, updatedAt: serverTimestamp(), updatedBy: auth.currentUser?.uid }, { merge: true })
  logEvent(batch, { type: 'settings_updated' })
  await batch.commit()
}

export async function setCommitteeAccess(uid: string, enabled: boolean) {
  const actor = requireAdminSession()
  if (uid === actor && !enabled) throw new Error('You cannot remove your own committee access.')
  await updateDoc(doc(db, 'committeeUsers', uid), { admin: enabled ? 'enabled' : 'disabled', updatedAt: serverTimestamp() })
  const batch = writeBatch(db)
  logEvent(batch, { type: enabled ? 'committee_access_granted' : 'committee_access_removed', targetUid: uid })
  await batch.commit()
}


export async function deleteVendorCompletely(vendorId: string) {
  requireAdminSession()
  const vendorRef = doc(db, 'vendors', vendorId)
  const vendorSnapshot = await getDoc(vendorRef)
  if (!vendorSnapshot.exists()) throw new Error('Vendor record was not found.')
  const vendor = vendorSnapshot.data()
  const [invites, contracts, activity, opens, applications, secret] = await Promise.all([
    getDocs(query(collection(db, 'invitations'), where('vendorId', '==', vendorId))),
    getDocs(query(collection(db, 'contracts'), where('vendorId', '==', vendorId))),
    getDocs(query(collection(db, 'activityLogs'), where('vendorId', '==', vendorId))),
    getDocs(query(collection(db, 'invitationOpens'), where('vendorId', '==', vendorId))),
    getDocs(query(collection(db, 'applications'), where('vendorId', '==', vendorId))),
    getDoc(doc(db, 'invitationSecrets', vendorId)),
  ])
  const refs = [vendorRef, ...invites.docs.map(item => item.ref), ...contracts.docs.map(item => item.ref),
    ...activity.docs.map(item => item.ref), ...opens.docs.map(item => item.ref), ...applications.docs.map(item => item.ref),
    ...(secret.exists() ? [secret.ref] : []),
    ...(vendor.interestApplicationId ? [doc(db, 'applications', String(vendor.interestApplicationId))] : [])]
  const unique = [...new Map(refs.map(ref => [ref.path, ref])).values()]
  for (let offset = 0; offset < unique.length; offset += 450) {
    const batch = writeBatch(db)
    unique.slice(offset, offset + 450).forEach(ref => batch.delete(ref))
    await batch.commit()
  }
}

export async function setVendorPaymentVerification(vendorId: string, verified: boolean, note: string) {
  requireAdminSession()
  if (!note.trim()) throw new Error('Add a note describing the verification or reversal.')
  const vendorRef = doc(db, 'vendors', vendorId)
  const snapshot = await getDoc(vendorRef)
  if (!snapshot.exists() || snapshot.data().paymentData?.acknowledged !== true) throw new Error('The vendor has not acknowledged payment.')
  const payment = snapshot.data().paymentData || {}
  const batch = writeBatch(db)
  batch.update(vendorRef, {
    paymentData: { ...payment, verified, verificationNote: note.trim(), verifiedAt: verified ? serverTimestamp() : null, verifiedBy: verified ? auth.currentUser?.uid : null },
    updatedAt: serverTimestamp(),
  })
  logEvent(batch, { type: verified ? 'payment_verified' : 'payment_verification_reversed', vendorId, note: note.trim() })
  await batch.commit()
}


export async function updateVendorRecord(vendorId: string, updates: { businessName: string; contactName: string; contactEmail: string; phone: string; website: string; vendorType: string; committeeNotes?: string; businessDescription?: string; expectedOfferings?: string; registrationData?: Record<string, unknown> }) {
  requireAdminSession()
  if (!updates.businessName.trim()) throw new Error('Business name is required.')
  if (!['food', 'product'].includes(updates.vendorType)) throw new Error('Choose a valid vendor type.')
  const vendorRef = doc(db, 'vendors', vendorId)
  const snapshot = await getDoc(vendorRef)
  if (!snapshot.exists()) throw new Error('Vendor record was not found.')
  const current = snapshot.data()
  if (current.status === 'registered' && !updates.registrationData) throw new Error('Registration responses are required when editing a registered vendor.')
  const batch = writeBatch(db)
  batch.update(vendorRef, {
    businessName: updates.businessName.trim(), contactName: updates.contactName.trim(),
    contactEmail: updates.contactEmail.trim().toLowerCase(), phone: updates.phone.trim(),
    website: updates.website.trim(), vendorType: updates.vendorType,
    committeeNotes: String(updates.committeeNotes || '').trim(), businessDescription: String(updates.businessDescription || '').trim(), expectedOfferings: String(updates.expectedOfferings || '').trim(),
    ...(updates.registrationData ? { registrationData: updates.registrationData } : {}),
    updatedAt: serverTimestamp(),
  })
  if (current.invitationId) batch.update(doc(db, 'invitations', String(current.invitationId)), {
    businessName: updates.businessName.trim(), contactName: updates.contactName.trim(),
    recipientEmail: updates.contactEmail.trim().toLowerCase(), phone: updates.phone.trim(), vendorType: updates.vendorType,
  })
  logEvent(batch, { type: 'vendor_details_updated', vendorId })
  await batch.commit()
}
