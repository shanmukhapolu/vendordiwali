import { createHash, randomBytes } from 'node:crypto'
import { initializeApp } from 'firebase-admin/app'
import { FieldValue, getFirestore, Timestamp } from 'firebase-admin/firestore'
import { HttpsError, onCall } from 'firebase-functions/v2/https'

initializeApp()
const db = getFirestore()
const inviteHash = (token: string) => createHash('sha256').update(token).digest('hex')
const text = (value: unknown, name: string, max: number, min = 1) => {
  if (typeof value !== 'string' || value.trim().length < min || value.trim().length > max) {
    throw new HttpsError('invalid-argument', `${name} is invalid.`)
  }
  return value.trim()
}
const adminOnly = (request: { auth?: { uid: string; token: Record<string, unknown> } | null }) => {
  if (!request.auth || request.auth.token.admin !== true) throw new HttpsError('permission-denied', 'Committee administrator access is required.')
  return request.auth.uid
}
const newInvite = () => ({ token: randomBytes(32).toString('base64url'), id: db.collection('invitations').doc().id })
const makeVendor = (vendorId: string, input: { businessName: string; contactName: string; email: string; vendorType: string; phone?: string; website?: string; committeeNotes?: string }, invitationId: string, createdBy: string) => ({
  vendorId, businessName: input.businessName, contactName: input.contactName, contactEmail: input.email,
  phone: input.phone || '', website: input.website || '', vendorType: input.vendorType, status: 'invited', invitationId,
  committeeNotes: input.committeeNotes || '', createdBy, createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(),
})
const makeInvitation = (input: { email: string; vendorId: string; id: string; hash: string; createdBy: string; expiresAt: Timestamp }) => ({
  invitationId: input.id, vendorId: input.vendorId, tokenHash: input.hash, recipientEmail: input.email,
  createdBy: input.createdBy, createdAt: FieldValue.serverTimestamp(), expiresAt: input.expiresAt,
  usedAt: null, revokedAt: null, status: 'active',
})

export const createInvitation = onCall(async request => {
  const uid = adminOnly(request)
  const businessName = text(request.data?.businessName, 'Business name', 120)
  const contactName = text(request.data?.contactName, 'Contact name', 100)
  const email = text(request.data?.email, 'Email', 254).toLowerCase()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpsError('invalid-argument', 'A valid email is required.')
  const vendorType = text(request.data?.vendorType, 'Vendor category', 12)
  if (!['food', 'product'].includes(vendorType)) throw new HttpsError('invalid-argument', 'Choose a valid vendor category.')
  const input = { businessName, contactName, email, vendorType, phone: String(request.data?.phone || '').slice(0, 32), committeeNotes: String(request.data?.committeeNotes || '').slice(0, 2000) }
  const invitation = newInvite()
  const vendorRef = db.collection('vendors').doc()
  const settings = await db.doc('settings/invitations').get()
  const days = Math.max(1, Math.min(365, Number(settings.get('defaultExpirationDays') || 30)))
  const expiresAt = Timestamp.fromMillis(Date.now() + days * 86_400_000)
  const invitationRef = db.collection('invitations').doc(invitation.id)
  await db.runTransaction(async tx => {
    tx.create(vendorRef, makeVendor(vendorRef.id, input, invitation.id, uid))
    tx.create(invitationRef, makeInvitation({ email, vendorId: vendorRef.id, id: invitation.id, hash: inviteHash(invitation.token), createdBy: uid, expiresAt }))
    tx.create(db.collection('activityLogs').doc(), { type: 'vendor_invited', vendorId: vendorRef.id, actorId: uid, createdAt: FieldValue.serverTimestamp() })
  })
  return { vendorId: vendorRef.id, url: `https://vendordiwali.web.app/register/${invitation.token}`, expiresAt: expiresAt.toDate().toISOString() }
})

export const regenerateInvitation = onCall({}, async request => {
  const uid = adminOnly(request)
  const vendorId = text(request.data?.vendorId, 'Vendor ID', 128)
  const vendorRef = db.collection('vendors').doc(vendorId)
  const vendorSnapshot = await vendorRef.get()
  if (!vendorSnapshot.exists) throw new HttpsError('not-found', 'Vendor was not found.')
  if (vendorSnapshot.get('status') === 'registered') throw new HttpsError('failed-precondition', 'Registered vendors do not need a replacement link.')
  const previousRef = vendorSnapshot.get('invitationId') ? db.collection('invitations').doc(vendorSnapshot.get('invitationId')) : null
  const invitation = newInvite()
  const invitationRef = db.collection('invitations').doc(invitation.id)
  const config = await db.doc('settings/invitations').get()
  const days = Math.max(1, Math.min(365, Number(config.get('defaultExpirationDays') || 30)))
  const expiresAt = Timestamp.fromMillis(Date.now() + days * 86_400_000)
  await db.runTransaction(async tx => {
    const currentVendor = await tx.get(vendorRef)
    if (!currentVendor.exists || currentVendor.get('status') === 'registered') throw new HttpsError('failed-precondition', 'This vendor can no longer be invited.')
    if (currentVendor.get('invitationId') !== vendorSnapshot.get('invitationId')) throw new HttpsError('aborted', 'The invitation changed. Refresh and try again.')
    if (previousRef) {
      const previous = await tx.get(previousRef)
      if (previous.exists && previous.get('status') === 'active') tx.update(previousRef, { status: 'revoked', revokedAt: FieldValue.serverTimestamp(), revokedBy: uid })
    }
    tx.create(invitationRef, makeInvitation({ email: String(currentVendor.get('contactEmail')).toLowerCase(), vendorId, id: invitation.id, hash: inviteHash(invitation.token), createdBy: uid, expiresAt }))
    tx.update(vendorRef, { invitationId: invitation.id, updatedAt: FieldValue.serverTimestamp() })
    tx.create(db.collection('activityLogs').doc(), { type: 'invitation_regenerated', vendorId, actorId: uid, createdAt: FieldValue.serverTimestamp() })
  })
  return { url: `https://vendordiwali.web.app/register/${invitation.token}`, expiresAt: expiresAt.toDate().toISOString() }
})

export const validateInvitation = onCall({}, async request => {
  const token = text(request.data?.token, 'Invitation token', 128, 32)
  const snapshot = await db.collection('invitations').where('tokenHash', '==', inviteHash(token)).limit(1).get()
  if (snapshot.empty) return { valid: false, reason: 'invalid' }
  const invite = snapshot.docs[0]
  const data = invite.data()
  if (data.status !== 'active' || data.revokedAt) return { valid: false, reason: data.status === 'used' ? 'used' : 'revoked' }
  if (!data.expiresAt || data.expiresAt.toMillis() <= Date.now()) return { valid: false, reason: 'expired' }
  const vendor = await db.collection('vendors').doc(data.vendorId).get()
  if (!vendor.exists) return { valid: false, reason: 'invalid' }
  const v = vendor.data()!
  const [contractSnapshot, publicSettings] = await Promise.all([db.doc('settings/contracts').get(), db.doc('settings/public').get()])
  const contract = contractSnapshot.data() || {}
  if (!contract.text || !contract.version) return { valid: false, reason: 'not_configured' }
  return { valid: true, vendor: { businessName: v.businessName, contactName: v.contactName, email: v.contactEmail, phone: v.phone || '', vendorType: v.vendorType }, agreement: { title: contract.title || 'Vendor agreement', version: contract.version, text: contract.text, provisions: Array.isArray(contract.provisions) ? contract.provisions : [] }, payment: { fee: v.vendorType === 'food' ? publicSettings.get('foodFee') ?? null : publicSettings.get('productFee') ?? null, url: publicSettings.get('paymentUrl') || '', instructions: publicSettings.get('paymentInstructions') || 'Payment details will be shared by the festival committee.' } }
})

export const revokeInvitation = onCall({}, async request => {
  const uid = adminOnly(request)
  const invitationId = text(request.data?.invitationId, 'Invitation ID', 128)
  const ref = db.collection('invitations').doc(invitationId)
  await db.runTransaction(async tx => {
    const invite = await tx.get(ref)
    if (!invite.exists || invite.get('status') !== 'active') throw new HttpsError('failed-precondition', 'This invitation is no longer active.')
    tx.update(ref, { status: 'revoked', revokedAt: FieldValue.serverTimestamp(), revokedBy: uid })
    tx.create(db.collection('activityLogs').doc(), { type: 'invitation_revoked', vendorId: invite.get('vendorId'), actorId: uid, createdAt: FieldValue.serverTimestamp() })
  })
  return { revoked: true }
})

export const approveApplication = onCall({}, async request => {
  const uid = adminOnly(request)
  const applicationId = text(request.data?.applicationId, 'Application ID', 128)
  const appRef = db.collection('applications').doc(applicationId)
  const invite = newInvite()
  const vendorRef = db.collection('vendors').doc()
  const invitationRef = db.collection('invitations').doc(invite.id)
  const expirationDays = Math.max(1, Math.min(365, Number((await db.doc('settings/invitations').get()).get('defaultExpirationDays') || 30)))
  const expiresAt = Timestamp.fromMillis(Date.now() + expirationDays * 86_400_000)
  await db.runTransaction(async tx => {
    const application = await tx.get(appRef)
    if (!application.exists || application.get('status') !== 'pending') throw new HttpsError('failed-precondition', 'This application is not pending review.')
    const a = application.data()!
    const input = { businessName: text(a.businessName, 'Business name', 120), contactName: text(a.contactName, 'Contact name', 100), email: text(a.email, 'Email', 254).toLowerCase(), vendorType: text(a.vendorType, 'Vendor category', 12), phone: String(a.phone || '').slice(0, 32), website: String(a.website || '').slice(0, 300), committeeNotes: '' }
    if (!['food', 'product'].includes(input.vendorType)) throw new HttpsError('failed-precondition', 'Application category is invalid.')
    tx.create(vendorRef, { ...makeVendor(vendorRef.id, input, invite.id, uid), interestApplicationId: applicationId, businessDescription: String(a.description || '').slice(0, 1500), expectedOfferings: String(a.offerings || '').slice(0, 1500) })
    tx.create(invitationRef, makeInvitation({ email: input.email, vendorId: vendorRef.id, id: invite.id, hash: inviteHash(invite.token), createdBy: uid, expiresAt }))
    tx.update(appRef, { status: 'approved', reviewedBy: uid, reviewedAt: FieldValue.serverTimestamp(), vendorId: vendorRef.id })
    tx.create(db.collection('activityLogs').doc(), { type: 'application_approved', applicationId, vendorId: vendorRef.id, actorId: uid, createdAt: FieldValue.serverTimestamp() })
  })
  return { vendorId: vendorRef.id, url: `https://vendordiwali.web.app/register/${invite.token}`, expiresAt: expiresAt.toDate().toISOString() }
})

export const submitRegistration = onCall({}, async request => {
  if (!request.auth || request.auth.token.email_verified !== true) throw new HttpsError('unauthenticated', 'Sign in and verify the invited email before submitting.')
  const token = text(request.data?.token, 'Invitation token', 128, 32)
  const registration = request.data?.registration
  const agreement = request.data?.agreement
  if (!registration || typeof registration !== 'object' || !agreement || typeof agreement !== 'object') throw new HttpsError('invalid-argument', 'Registration information and agreement consent are required.')
  const encoded = JSON.stringify(registration)
  if (encoded.length > 60_000) throw new HttpsError('invalid-argument', 'Registration information is too large.')
  const signature = text(agreement.signatureDataUrl, 'Signature', 220_000)
  if (!/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(signature)) throw new HttpsError('invalid-argument', 'Signature format is invalid.')
  if (agreement.readToEnd !== true || agreement.agreed !== true || agreement.paymentAcknowledged !== true) throw new HttpsError('failed-precondition', 'Read the agreement and confirm the agreement and payment acknowledgment.')
  const printedName = text(agreement.printedName, 'Printed legal name', 120)
  const email = String(request.auth.token.email || '').toLowerCase()
  const matches = await db.collection('invitations').where('tokenHash', '==', inviteHash(token)).limit(1).get()
  if (matches.empty) throw new HttpsError('not-found', 'This invitation is invalid or unavailable.')
  const inviteRef = matches.docs[0].ref
  const vendorRef = db.collection('vendors').doc(matches.docs[0].get('vendorId'))
  const contractRef = db.collection('contracts').doc(vendorRef.id)
  const settingsRef = db.doc('settings/contracts')
  const publicSettingsRef = db.doc('settings/public')
  await db.runTransaction(async tx => {
    const [invitation, vendor, contractSettings, publicSettings] = await Promise.all([tx.get(inviteRef), tx.get(vendorRef), tx.get(settingsRef), tx.get(publicSettingsRef)])
    if (!invitation.exists || !vendor.exists || invitation.get('status') !== 'active' || invitation.get('usedAt')) throw new HttpsError('failed-precondition', 'This invitation is expired, revoked, or already used.')
    if (!invitation.get('expiresAt') || invitation.get('expiresAt').toMillis() <= Date.now()) throw new HttpsError('deadline-exceeded', 'This invitation has expired.')
    if (String(invitation.get('recipientEmail')).toLowerCase() !== email) throw new HttpsError('permission-denied', 'Sign in with the email address invited by the committee.')
    if (vendor.get('status') === 'registered') throw new HttpsError('already-exists', 'This vendor is already registered.')
    const contract = contractSettings.data() || {}
    const provisions = Array.isArray(contract.provisions) ? contract.provisions : []
    if (!contract.text || !contract.version) throw new HttpsError('failed-precondition', 'The committee has not configured the contract yet.')
    const initials = agreement.initials && typeof agreement.initials === 'object' ? agreement.initials as Record<string,unknown> : {}
    for (const provision of provisions) if (typeof initials[provision.id] !== 'string' || !(initials[provision.id] as string).trim()) throw new HttpsError('failed-precondition', 'Initial every required agreement provision.')
    const vendorType = vendor.get('vendorType')
    const commonFields = ['businessName', 'contactName', 'contactEmail', 'vendorType', 'businessAddress', 'phone', 'website', 'socialLinks', 'description', 'operations']
    const categoryFields = vendorType === 'food'
      ? ['menuItems', 'menu', 'beverages', 'dietary', 'foodPreparation', 'equipment', 'electricity', 'water']
      : ['products', 'categories', 'merchandise', 'displayRequirements']
    if (Object.keys(registration).some(key => ![...commonFields, ...categoryFields].includes(key))) throw new HttpsError('invalid-argument', 'Registration contains unsupported fields.')
    if (registration.vendorType !== vendorType || String(registration.contactEmail || '').toLowerCase() !== email) throw new HttpsError('invalid-argument', 'Registration identity does not match this invitation.')
    for (const key of ['businessName', 'contactName', 'businessAddress', 'description']) {
      const limit = key === 'description' ? 1200 : key === 'businessAddress' ? 250 : 120
      const min = key === 'description' ? 10 : 1
      text(registration[key], key, limit, min)
    }
    if (registration.phone !== undefined && (typeof registration.phone !== 'string' || registration.phone.length > 32)) throw new HttpsError('invalid-argument', 'Phone number is invalid.')
    for (const key of [...categoryFields, 'website', 'socialLinks', 'operations']) {
      if (key === 'menuItems') continue
      if (registration[key] !== undefined && (typeof registration[key] !== 'string' || registration[key].length > 1500)) throw new HttpsError('invalid-argument', `${key} is invalid.`)
    }
    if (vendorType === 'food') {
      if (!Array.isArray(registration.menuItems) || registration.menuItems.length < 1 || registration.menuItems.length > 50) throw new HttpsError('invalid-argument', 'Add at least one menu item.')
      for (const item of registration.menuItems) {
        if (!item || typeof item !== 'object') throw new HttpsError('invalid-argument', 'Menu item is invalid.')
        text(item.name, 'Menu item name', 120)
        text(item.description, 'Menu item description', 500, 1)
        if (item.price !== undefined && (typeof item.price !== 'string' || item.price.length > 30)) throw new HttpsError('invalid-argument', 'Menu item price is invalid.')
      }
    } else if (vendorType === 'product') {
      text(registration.products, 'Product description', 1500, 5)
    } else {
      throw new HttpsError('failed-precondition', 'Vendor category is invalid.')
    }
    const now = FieldValue.serverTimestamp()
    tx.create(contractRef, {
      vendorId: vendorRef.id, contractVersion: String(contract.version), contractTitle: String(contract.title || 'Vendor agreement'), contractTextSnapshot: String(contract.text),
      provisions: provisions.map((p: Record<string,string>) => ({ id:p.id, text:p.text, version:p.version || contract.version, initials:String(initials[p.id]).trim().slice(0,8) })),
      signatureDataUrl: signature, printedName, verifiedEmail: email, signatureTimestamp: now,
      readToEnd: true, finalAcknowledgment: true, finalAcknowledgmentAt: now, createdAt: now,
    })
    tx.update(vendorRef, { status:'registered', registrationData: registration, registeredAt: now, updatedAt: now, contractId: contractRef.id, paymentData:{ acknowledged:true, acknowledgedAt:now, verified:false, externalUrl:publicSettings.get('paymentUrl') || null } })
    tx.update(inviteRef, { status:'used', usedAt:now, redeemedBy:request.auth!.uid })
    tx.create(db.collection('activityLogs').doc(), { type:'registration_submitted', vendorId:vendorRef.id, actorId:request.auth!.uid, createdAt:now })
  })
  return { vendorId:vendorRef.id, reference:vendorRef.id }
})
