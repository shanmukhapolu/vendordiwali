import { createHash, randomBytes } from 'node:crypto'
import { initializeApp } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'
import { FieldValue, getFirestore, Timestamp } from 'firebase-admin/firestore'
import { HttpsError, onCall } from 'firebase-functions/v2/https'
import { onDocumentCreated, onDocumentUpdated } from 'firebase-functions/v2/firestore'
import { defineSecret } from 'firebase-functions/params'

initializeApp()
const db = getFirestore()
const appsScriptEndpoint = defineSecret('APPS_SCRIPT_ENDPOINT')
const appsScriptToken = defineSecret('APPS_SCRIPT_TOKEN')
const inviteHash = (token: string) => createHash('sha256').update(token).digest('hex')
const text = (value: unknown, name: string, max: number, min = 1) => {
  if (typeof value !== 'string' || value.trim().length < min || value.trim().length > max) {
    throw new HttpsError('invalid-argument', `${name} is invalid.`)
  }
  return value.trim()
}
const adminOnly = async (request: { auth?: { uid: string; token: Record<string, unknown> } | null }) => {
  if (!request.auth) throw new HttpsError('permission-denied', 'Committee administrator access is required.')
  const profile = await db.collection('committeeUsers').doc(request.auth.uid).get()
  const allowed = profile.exists
    ? profile.get('role') === 'admin' && profile.get('disabled') === false
    : request.auth.token.admin === true
  if (!allowed) throw new HttpsError('permission-denied', 'Committee administrator access is required.')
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
const registrationIssue = (settings: Record<string, unknown>, vendorType?: string, checkWindow = true) => {
  if (vendorType === 'food' && settings.foodEnabled === false) return 'food_disabled'
  if (vendorType === 'product' && settings.productEnabled === false) return 'product_disabled'
  if (checkWindow) {
    const now = Date.now()
    if (typeof settings.opensAt === 'number' && now < settings.opensAt) return 'not_open'
    if (typeof settings.closesAt === 'number' && now > settings.closesAt) return 'closed'
  }
  return null
}
const getRegistrationBaseUrl = async () => {
  const settings = await db.doc('settings/public').get()
  return String(settings.get('registrationBaseUrl') || 'https://vendordiwali.web.app').replace(/\/$/, '')
}
const deliverEmail = async (message: { to: string; subject: string; body: string; deliveryId: string }) => {
  const url = new URL(appsScriptEndpoint.value())
  if (url.protocol !== 'https:' || url.hostname !== 'script.google.com' || !url.pathname.startsWith('/macros/s/') || !url.pathname.endsWith('/exec')) {
    throw new HttpsError('failed-precondition', 'Configure APPS_SCRIPT_ENDPOINT as a deployed Google Apps Script web-app URL.')
  }
  const response = await fetch(url, {
    method: 'POST',
    redirect: 'follow',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ...message, token: appsScriptToken.value() }),
  })
  if (!response.ok) throw new HttpsError('unavailable', 'The email service did not accept the message.')
  const result = await response.json().catch(() => null) as { ok?: boolean; duplicate?: boolean } | null
  if (!result?.ok) throw new HttpsError('unavailable', 'The email service returned an invalid response.')
  return result
}

export const submitInterest = onCall(async request => {
  const input = request.data as Record<string, unknown> | undefined
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new HttpsError('invalid-argument', 'Application details are required.')
  const allowedKeys = ['requestId', 'businessName', 'contactName', 'email', 'phone', 'website', 'vendorType', 'description', 'offerings', 'comments']
  if (Object.keys(input).some(key => !allowedKeys.includes(key))) throw new HttpsError('invalid-argument', 'Application contains unsupported fields.')
  const requestId = text(input.requestId, 'Request ID', 36)
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)) throw new HttpsError('invalid-argument', 'Request ID is invalid.')
  const businessName = text(input.businessName, 'Business name', 120)
  const contactName = text(input.contactName, 'Contact name', 100)
  const email = text(input.email, 'Email', 254).toLowerCase()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpsError('invalid-argument', 'A valid email is required.')
  const phone = typeof input.phone === 'string' ? input.phone.trim().slice(0, 32) : ''
  const website = typeof input.website === 'string' ? input.website.trim().slice(0, 300) : ''
  if (website) {
    try { if (!['http:', 'https:'].includes(new URL(website).protocol)) throw new Error() }
    catch { throw new HttpsError('invalid-argument', 'Website must be a valid HTTP or HTTPS URL.') }
  }
  const vendorType = text(input.vendorType, 'Vendor category', 12)
  if (!['food', 'product'].includes(vendorType)) throw new HttpsError('invalid-argument', 'Choose a valid vendor category.')
  const description = text(input.description, 'Business description', 1500, 15)
  const offerings = text(input.offerings, 'Expected offerings', 1500, 5)
  const comments = typeof input.comments === 'string' ? input.comments.trim().slice(0, 1000) : ''
  const clientIp = request.rawRequest.ip
  if (!clientIp) throw new HttpsError('unavailable', 'Could not verify request network limits. Please retry.')
  const registrationSettings = (await db.doc('settings/registration').get()).data() || {}
  if (registrationSettings.interestEnabled === false) throw new HttpsError('failed-precondition', 'Interest applications are currently closed.')
  const availabilityIssue = registrationIssue(registrationSettings, vendorType)
  if (availabilityIssue) throw new HttpsError('failed-precondition', `Applications are unavailable: ${availabilityIssue.replace('_', ' ')}.`)
  const ipHash = createHash('sha256').update(`carmel-diwali:${clientIp}`).digest('hex')
  const emailHash = createHash('sha256').update(email).digest('hex')
  const applicationRef = db.collection('applications').doc(requestId)
  const ipRateRef = db.collection('interestRateLimits').doc(`ip_${ipHash}`)
  const emailRateRef = db.collection('interestRateLimits').doc(`email_${emailHash}`)
  const now = Date.now()
  await db.runTransaction(async tx => {
    const [existing, ipRate, emailRate] = await Promise.all([tx.get(applicationRef), tx.get(ipRateRef), tx.get(emailRateRef)])
    if (existing.exists) {
      if (existing.get('email') === email) return
      throw new HttpsError('already-exists', 'This request identifier was already used.')
    }
    const countWithin = (snapshot: FirebaseFirestore.DocumentSnapshot, period: number) => {
      const startedAt = snapshot.get('startedAt')
      return startedAt && now - startedAt.toMillis() < period ? Number(snapshot.get('count') || 0) : 0
    }
    const ipCount = countWithin(ipRate, 60 * 60 * 1000)
    const emailCount = countWithin(emailRate, 24 * 60 * 60 * 1000)
    if (ipCount >= 10 || emailCount >= 3) throw new HttpsError('resource-exhausted', 'Too many recent applications. Please wait before trying again.')
    tx.create(applicationRef, {
      businessName, contactName, email, phone, website, vendorType, description, offerings, comments,
      status: 'pending', createdAt: FieldValue.serverTimestamp(),
    })
    tx.create(db.collection('activityLogs').doc(), {
      type: 'application_submitted', applicationId: requestId, createdAt: FieldValue.serverTimestamp(),
    })
    tx.set(ipRateRef, { count: ipCount + 1, startedAt: ipCount ? ipRate.get('startedAt') : Timestamp.fromMillis(now), expiresAt: Timestamp.fromMillis(now + 48 * 60 * 60 * 1000) })
    tx.set(emailRateRef, { count: emailCount + 1, startedAt: emailCount ? emailRate.get('startedAt') : Timestamp.fromMillis(now), expiresAt: Timestamp.fromMillis(now + 48 * 60 * 60 * 1000) })
  })
  return { applicationId: requestId, status: 'pending' }
})

export const createInvitation = onCall(async request => {
  const uid = await adminOnly(request)
  const businessName = text(request.data?.businessName, 'Business name', 120)
  const contactName = text(request.data?.contactName, 'Contact name', 100)
  const email = text(request.data?.email, 'Email', 254).toLowerCase()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpsError('invalid-argument', 'A valid email is required.')
  const vendorType = text(request.data?.vendorType, 'Vendor category', 12)
  if (!['food', 'product'].includes(vendorType)) throw new HttpsError('invalid-argument', 'Choose a valid vendor category.')
  const registrationConfig = (await db.doc('settings/registration').get()).data() || {}
  const issue = registrationIssue(registrationConfig, vendorType, false)
  if (issue) throw new HttpsError('failed-precondition', `New registrations are unavailable: ${issue.replace('_', ' ')}.`)
  const input = { businessName, contactName, email, vendorType, phone: String(request.data?.phone || '').slice(0, 32), committeeNotes: String(request.data?.committeeNotes || '').slice(0, 2000) }
  const invitation = newInvite()
  const vendorRef = db.collection('vendors').doc()
  const settings = await db.doc('settings/invitations').get()
  const days = Math.max(1, Math.min(365, Number(settings.get('defaultExpirationDays') || 30)))
  const expiresAt = Timestamp.fromMillis(Date.now() + days * 86_400_000)
  const invitationRef = db.collection('invitations').doc(invitation.id)
  const registrationBaseUrl = await getRegistrationBaseUrl()
  await db.runTransaction(async tx => {
    tx.create(vendorRef, makeVendor(vendorRef.id, input, invitation.id, uid))
    tx.create(invitationRef, makeInvitation({ email, vendorId: vendorRef.id, id: invitation.id, hash: inviteHash(invitation.token), createdBy: uid, expiresAt }))
    tx.create(db.collection('activityLogs').doc(), { type: 'vendor_invited', vendorId: vendorRef.id, actorId: uid, createdAt: FieldValue.serverTimestamp() })
  })
  return { vendorId: vendorRef.id, url: `${registrationBaseUrl}/register/${invitation.token}`, expiresAt: expiresAt.toDate().toISOString() }
})

export const regenerateInvitation = onCall({}, async request => {
  const uid = await adminOnly(request)
  const vendorId = text(request.data?.vendorId, 'Vendor ID', 128)
  const vendorRef = db.collection('vendors').doc(vendorId)
  const vendorSnapshot = await vendorRef.get()
  if (!vendorSnapshot.exists) throw new HttpsError('not-found', 'Vendor was not found.')
  if (vendorSnapshot.get('status') === 'registered') throw new HttpsError('failed-precondition', 'Registered vendors do not need a replacement link.')
  const previousRef = vendorSnapshot.get('invitationId') ? db.collection('invitations').doc(vendorSnapshot.get('invitationId')) : null
  const invitation = newInvite()
  const invitationRef = db.collection('invitations').doc(invitation.id)
  const [config, registrationBaseUrl] = await Promise.all([db.doc('settings/invitations').get(), getRegistrationBaseUrl()])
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
  return { url: `${registrationBaseUrl}/register/${invitation.token}`, expiresAt: expiresAt.toDate().toISOString() }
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
  const [contractSnapshot, publicSettings, registrationSettings] = await Promise.all([db.doc('settings/contracts').get(), db.doc('settings/public').get(), db.doc('settings/registration').get()])
  const issue = registrationIssue(registrationSettings.data() || {}, String(v.vendorType || ''))
  if (issue) return { valid: false, reason: issue }
  const contract = contractSnapshot.data() || {}
  if (!contract.text || !contract.version) return { valid: false, reason: 'not_configured' }
  return { valid: true, vendor: { businessName: v.businessName, contactName: v.contactName, email: v.contactEmail, phone: v.phone || '', vendorType: v.vendorType }, agreement: { title: contract.title || 'Vendor agreement', version: contract.version, text: contract.text, provisions: Array.isArray(contract.provisions) ? contract.provisions : [] }, payment: { fee: v.vendorType === 'food' ? publicSettings.get('foodFee') ?? null : publicSettings.get('productFee') ?? null, url: publicSettings.get('paymentUrl') || '', instructions: publicSettings.get('paymentInstructions') || 'Payment details will be shared by the festival committee.' }, committeeEmail: publicSettings.get('committeeEmail') || '' }
})

export const revokeInvitation = onCall({}, async request => {
  const uid = await adminOnly(request)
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
  const uid = await adminOnly(request)
  const applicationId = text(request.data?.applicationId, 'Application ID', 128)
  const appRef = db.collection('applications').doc(applicationId)
  const invite = newInvite()
  const vendorRef = db.collection('vendors').doc()
  const invitationRef = db.collection('invitations').doc(invite.id)
  const [invitationSettings, registrationBaseUrl] = await Promise.all([db.doc('settings/invitations').get(), getRegistrationBaseUrl()])
  const expirationDays = Math.max(1, Math.min(365, Number(invitationSettings.get('defaultExpirationDays') || 30)))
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
  return { vendorId: vendorRef.id, url: `${registrationBaseUrl}/register/${invite.token}`, expiresAt: expiresAt.toDate().toISOString() }
})

export const submitRegistration = onCall({}, async request => {
  if (!request.auth || request.auth.token.email_verified !== true) throw new HttpsError('unauthenticated', 'Sign in and verify the invited email before submitting.')
  const token = text(request.data?.token, 'Invitation token', 128, 32)
  const registration = request.data?.registration
  const agreement = request.data?.agreement
  if (!registration || typeof registration !== 'object' || Array.isArray(registration) || !agreement || typeof agreement !== 'object' || Array.isArray(agreement)) throw new HttpsError('invalid-argument', 'Registration information and agreement consent are required.')
  const encoded = JSON.stringify(registration)
  if (encoded.length > 60_000) throw new HttpsError('invalid-argument', 'Registration information is too large.')
  const signature = text(agreement.signatureDataUrl, 'Signature', 220_000)
  if (!/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(signature)) throw new HttpsError('invalid-argument', 'Signature format is invalid.')
  if (agreement.readToEnd !== true || agreement.readAcknowledged !== true || agreement.finalConsent !== true || agreement.paymentAcknowledged !== true) throw new HttpsError('failed-precondition', 'Read the agreement, acknowledge it, provide your explicit signature consent, and confirm payment acknowledgment.')
  const printedName = text(agreement.printedName, 'Printed legal name', 120)
  const email = String(request.auth.token.email || '').toLowerCase()
  const matches = await db.collection('invitations').where('tokenHash', '==', inviteHash(token)).limit(1).get()
  if (matches.empty) throw new HttpsError('not-found', 'This invitation is invalid or unavailable.')
  const inviteRef = matches.docs[0].ref
  const vendorRef = db.collection('vendors').doc(matches.docs[0].get('vendorId'))
  const contractRef = db.collection('contracts').doc(vendorRef.id)
  const settingsRef = db.doc('settings/contracts')
  const publicSettingsRef = db.doc('settings/public')
  const registrationSettingsRef = db.doc('settings/registration')
  await db.runTransaction(async tx => {
    const [invitation, vendor, contractSettings, publicSettings, registrationSettings] = await Promise.all([tx.get(inviteRef), tx.get(vendorRef), tx.get(settingsRef), tx.get(publicSettingsRef), tx.get(registrationSettingsRef)])
    if (!invitation.exists || !vendor.exists || invitation.get('status') !== 'active' || invitation.get('usedAt')) throw new HttpsError('failed-precondition', 'This invitation is expired, revoked, or already used.')
    if (!invitation.get('expiresAt') || invitation.get('expiresAt').toMillis() <= Date.now()) throw new HttpsError('deadline-exceeded', 'This invitation has expired.')
    const unavailableReason = registrationIssue(registrationSettings.data() || {}, String(vendor.get('vendorType') || ''))
    if (unavailableReason) throw new HttpsError('failed-precondition', `Registration is unavailable: ${unavailableReason.replace('_', ' ')}.`)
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
    if (String(registration.businessName || '').trim() !== String(vendor.get('businessName') || '') || String(registration.contactName || '').trim() !== String(vendor.get('contactName') || '')) {
      throw new HttpsError('invalid-argument', 'Business and contact names must match the committee invitation.')
    }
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
      readToEnd: true, readAcknowledged: true, finalConsent: true, finalAcknowledgment: true, finalAcknowledgmentAt: now, createdAt: now,
    })
    tx.update(vendorRef, { status:'registered', registrationData: registration, registeredAt: now, updatedAt: now, contractId: contractRef.id, paymentData:{ acknowledged:true, acknowledgedAt:now, verified:false, fee:vendor.get('vendorType') === 'food' ? publicSettings.get('foodFee') ?? null : publicSettings.get('productFee') ?? null, instructions:publicSettings.get('paymentInstructions') || '', externalUrl:publicSettings.get('paymentUrl') || null } })
    tx.update(inviteRef, { status:'used', usedAt:now, redeemedBy:request.auth!.uid })
    tx.create(db.collection('activityLogs').doc(), { type:'registration_submitted', vendorId:vendorRef.id, actorId:request.auth!.uid, createdAt:now })
  })
  return { vendorId:vendorRef.id, reference:vendorRef.id }
})

export const reviewApplication = onCall(async request => {
  const uid = await adminOnly(request)
  const applicationId = text(request.data?.applicationId, 'Application ID', 128)
  const decision = text(request.data?.decision, 'Decision', 32)
  const committeeNotes = typeof request.data?.committeeNotes === 'string' ? request.data.committeeNotes.trim().slice(0, 2000) : ''
  if (!['rejected', 'more_info'].includes(decision)) throw new HttpsError('invalid-argument', 'Choose a supported application decision.')
  if (decision === 'more_info' && !committeeNotes) throw new HttpsError('invalid-argument', 'Add a note describing the information needed.')
  const ref = db.collection('applications').doc(applicationId)
  await db.runTransaction(async tx => {
    const application = await tx.get(ref)
    if (!application.exists || application.get('status') !== 'pending') throw new HttpsError('failed-precondition', 'This application is no longer awaiting review.')
    tx.update(ref, { status: decision, committeeNotes, reviewedBy: uid, reviewedAt: FieldValue.serverTimestamp() })
    tx.create(db.collection('activityLogs').doc(), { type: decision === 'rejected' ? 'application_rejected' : 'application_more_info', applicationId, actorId: uid, createdAt: FieldValue.serverTimestamp() })
  })
  return { status: decision }
})

export const saveSettings = onCall(async request => {
  const uid = await adminOnly(request)
  const input = request.data as Record<string, unknown> | undefined
  if (!input || typeof input !== 'object') throw new HttpsError('invalid-argument', 'Settings are required.')
  const publicInput = input.public as Record<string, unknown> | undefined
  const invitationInput = input.invitations as Record<string, unknown> | undefined
  const registrationInput = input.registration as Record<string, unknown> | undefined
  const contractInput = input.contracts as Record<string, unknown> | undefined
  if (!publicInput || !invitationInput || !registrationInput || !contractInput) throw new HttpsError('invalid-argument', 'Complete each settings section before saving.')
  const optionalText = (value: unknown, name: string, max: number) => value === undefined || value === '' ? '' : text(value, name, max, 0)
  const festivalName = text(publicInput.festivalName, 'Festival name', 150)
  const eventDate = optionalText(publicInput.eventDate, 'Event date', 120)
  const eventLocation = optionalText(publicInput.eventLocation, 'Event location', 200)
  const committeeEmail = optionalText(publicInput.committeeEmail, 'Committee email', 254).toLowerCase()
  if (committeeEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(committeeEmail)) throw new HttpsError('invalid-argument', 'Committee email is invalid.')
  const paymentInstructions = optionalText(publicInput.paymentInstructions, 'Payment instructions', 2000)
  const paymentUrl = optionalText(publicInput.paymentUrl, 'Payment URL', 500)
  const registrationBaseUrl = optionalText(publicInput.registrationBaseUrl, 'Registration URL', 500) || 'https://vendordiwali.web.app'
  try {
    const base = new URL(registrationBaseUrl)
    if (base.protocol !== 'https:' || (base.pathname !== '/' && base.pathname !== '') || base.search || base.hash) throw new Error()
  } catch { throw new HttpsError('invalid-argument', 'Registration URL must be an HTTPS website origin with no path or query.') }
  if (paymentUrl) {
    try { if (new URL(paymentUrl).protocol !== 'https:') throw new Error() }
    catch { throw new HttpsError('invalid-argument', 'Payment URL must be a valid HTTPS URL.') }
  }
  const fees: Record<string, number | null> = {}
  for (const key of ['foodFee', 'productFee']) {
    const raw = publicInput[key]
    if (raw === '' || raw === undefined || raw === null) fees[key] = null
    else if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 0 && raw <= 100000) fees[key] = raw
    else throw new HttpsError('invalid-argument', `${key} must be a non-negative amount.`)
  }
  const defaultExpirationDays = Number(invitationInput.defaultExpirationDays)
  if (!Number.isInteger(defaultExpirationDays) || defaultExpirationDays < 1 || defaultExpirationDays > 365) throw new HttpsError('invalid-argument', 'Invitation expiry must be between 1 and 365 days.')
  const dateMillis = (value: unknown, name: string) => {
    if (value === undefined || value === null || value === '') return null
    const parsed = typeof value === 'number' ? value : typeof value === 'string' ? Date.parse(value) : Number.NaN
    if (!Number.isFinite(parsed) || parsed <= 0) throw new HttpsError('invalid-argument', `${name} is invalid.`)
    return parsed
  }
  const opensAt = dateMillis(registrationInput.opensAt, 'Registration opening date')
  const closesAt = dateMillis(registrationInput.closesAt, 'Registration closing date')
  const registration = {
    interestEnabled: registrationInput.interestEnabled === true,
    foodEnabled: registrationInput.foodEnabled === true,
    productEnabled: registrationInput.productEnabled === true,
    opensAt,
    closesAt,
  }
  if (opensAt && closesAt && closesAt <= opensAt) throw new HttpsError('invalid-argument', 'The closing date must be after the opening date.')
  const title = optionalText(contractInput.title, 'Contract title', 150)
  const version = optionalText(contractInput.version, 'Contract version', 40)
  const contractText = optionalText(contractInput.text, 'Contract text', 30000)
  const rawProvisions = contractInput.provisions
  if (!Array.isArray(rawProvisions) || rawProvisions.length > 30) throw new HttpsError('invalid-argument', 'Agreement provisions are invalid.')
  const hasContractConfiguration = Boolean(title || version || contractText || rawProvisions.length)
  if (hasContractConfiguration && (!title || !version || !contractText)) throw new HttpsError('invalid-argument', 'Provide the agreement title, version, and full approved text together.')
  if (rawProvisions.length && !contractText) throw new HttpsError('invalid-argument', 'Add a full agreement before configuring initialed provisions.')
  const provisionIds = new Set<string>()
  const provisions = rawProvisions.map((value: unknown, index: number) => {
    if (!value || typeof value !== 'object') throw new HttpsError('invalid-argument', 'Agreement provision is invalid.')
    const provision = value as Record<string, unknown>
    const id = text(provision.id, `Provision ${index + 1} ID`, 80)
    const provisionText = text(provision.text, `Provision ${index + 1}`, 3000)
    if (provisionIds.has(id)) throw new HttpsError('invalid-argument', 'Agreement provision IDs must be unique.')
    provisionIds.add(id)
    return { id, text: provisionText, version }
  })
  const contractRef = db.doc('settings/contracts')
  const now = FieldValue.serverTimestamp()
  await db.runTransaction(async tx => {
    const current = await tx.get(contractRef)
    if (hasContractConfiguration && current.exists && current.get('text') !== contractText && current.get('version') === version) {
      throw new HttpsError('failed-precondition', 'Changing agreement text requires a new contract version.')
    }
    tx.set(db.doc('settings/public'), {
      festivalName, eventDate, eventLocation, committeeEmail, paymentInstructions, paymentUrl, registrationBaseUrl,
      foodFee: fees.foodFee, productFee: fees.productFee, updatedAt: now,
    }, { merge: true })
    tx.set(db.doc('settings/invitations'), { defaultExpirationDays, updatedAt: now, updatedBy: uid }, { merge: true })
    tx.set(db.doc('settings/registration'), { ...registration, updatedAt: now }, { merge: true })
    if (hasContractConfiguration) tx.set(contractRef, { title, version, text: contractText, provisions, updatedAt: now, updatedBy: uid }, { merge: true })
    tx.create(db.collection('activityLogs').doc(), { type: 'settings_updated', actorId: uid, createdAt: now })
  })
  return { saved: true }
})

export const sendApplicationDecisionEmail = onCall({ secrets: [appsScriptEndpoint, appsScriptToken] }, async request => {
  const uid = await adminOnly(request)
  const applicationId = text(request.data?.applicationId, 'Application ID', 128)
  const resend = request.data?.resend === true
  const applicationRef = db.collection('applications').doc(applicationId)
  const applicationSnapshot = await applicationRef.get()
  if (!applicationSnapshot.exists) throw new HttpsError('not-found', 'Application was not found.')
  const application = applicationSnapshot.data()!
  if (!['rejected', 'more_info'].includes(String(application.status))) throw new HttpsError('failed-precondition', 'Only a rejected or information-requested application can receive this update.')
  const recipient = text(application.email, 'Applicant email', 254).toLowerCase()
  let attemptNumber = 0
  await db.runTransaction(async tx => {
    const current = await tx.get(applicationRef)
    if (!current.exists || !['rejected', 'more_info'].includes(String(current.get('status')))) throw new HttpsError('failed-precondition', 'This application is not ready for an update email.')
    if (current.get('decisionEmailStatus') === 'sent' && !resend) throw new HttpsError('failed-precondition', 'This application update email was already sent.')
    const attemptedAt = current.get('decisionEmailAttemptedAt')
    if (current.get('decisionEmailStatus') === 'sending' && attemptedAt?.toMillis() > Date.now() - 300_000) throw new HttpsError('aborted', 'An application update email is already being sent.')
    attemptNumber = Number(current.get('decisionEmailAttemptCount') || 0) + 1
    tx.update(applicationRef, { decisionEmailStatus: 'sending', decisionEmailAttemptCount: attemptNumber, decisionEmailAttemptedAt: FieldValue.serverTimestamp(), decisionEmailAttemptedBy: uid })
  })
  const body = application.status === 'more_info'
    ? `Hello ${String(application.contactName || 'there')},\n\nThe Carmel Diwali Festival of Lights committee reviewed your vendor interest application and would like a little more information before making a decision:\n\n${String(application.committeeNotes || 'Please contact the committee for details.')}\n\nReply to this email if you have questions.\n\nCarmel Diwali Festival Committee`
    : `Hello ${String(application.contactName || 'there')},\n\nThank you for your interest in the Carmel Diwali Festival of Lights. After review, the committee is unable to move forward with the application for ${String(application.businessName || 'your business')} at this time.\n\nThank you for considering the festival.\n\nCarmel Diwali Festival Committee`
  await applicationRef.update({ decisionEmailStatus: 'sending', decisionEmailAttemptedAt: FieldValue.serverTimestamp(), decisionEmailAttemptedBy: uid })
  try {
    await deliverEmail({ to: recipient, subject: application.status === 'more_info' ? 'A follow-up about your Carmel Diwali application' : 'An update about your Carmel Diwali application', body, deliveryId: `application-update:${applicationId}:${attemptNumber}` })
    await applicationRef.update({ decisionEmailStatus: 'sent', decisionEmailSentAt: FieldValue.serverTimestamp(), decisionEmailError: FieldValue.delete() })
    await db.collection('activityLogs').add({ type: 'application_update_email_sent', applicationId, actorId: uid, createdAt: FieldValue.serverTimestamp() })
    return { sent: true }
  } catch (error) {
    await applicationRef.update({ decisionEmailStatus: 'failed', decisionEmailError: error instanceof Error ? error.message.slice(0, 300) : 'Email delivery failed.' })
    throw new HttpsError('unavailable', 'Email delivery failed. Check Apps Script setup and retry.')
  }
})

export const sendInvitationEmail = onCall({ secrets: [appsScriptEndpoint, appsScriptToken] }, async request => {
  const uid = await adminOnly(request)
  const vendorId = text(request.data?.vendorId, 'Vendor ID', 128)
  const token = text(request.data?.token, 'Invitation token', 128, 32)
  const resend = request.data?.resend === true
  const vendorRef = db.collection('vendors').doc(vendorId)
  const vendorSnapshot = await vendorRef.get()
  if (!vendorSnapshot.exists) throw new HttpsError('not-found', 'Vendor was not found.')
  const vendor = vendorSnapshot.data()!
  const invitationId = text(vendor.invitationId, 'Invitation ID', 128)
  const invitationRef = db.collection('invitations').doc(invitationId)
  const invitationSnapshot = await invitationRef.get()
  if (!invitationSnapshot.exists || invitationSnapshot.get('vendorId') !== vendorId || invitationSnapshot.get('tokenHash') !== inviteHash(token)) {
    throw new HttpsError('permission-denied', 'This registration link does not match the vendor’s current invitation.')
  }
  let deliveryId = ''
  await db.runTransaction(async tx => {
    const current = await tx.get(invitationRef)
    if (!current.exists || current.get('status') !== 'active' || !current.get('expiresAt') || current.get('expiresAt').toMillis() <= Date.now()) {
      throw new HttpsError('failed-precondition', 'This invitation is no longer active.')
    }
    if (current.get('emailStatus') === 'sent' && !resend) throw new HttpsError('failed-precondition', 'This invitation email was already sent. Choose resend to send it again.')
    const attemptedAt = current.get('emailAttemptedAt')
    if (current.get('emailStatus') === 'sending' && attemptedAt?.toMillis() > Date.now() - 300_000) {
      throw new HttpsError('aborted', 'An invitation email is already being sent.')
    }
    const attemptNumber = Number(current.get('emailAttemptCount') || 0) + 1
    deliveryId = `invitation:${invitationId}:${attemptNumber}`
    tx.update(invitationRef, { emailStatus: 'sending', emailAttemptCount: attemptNumber, emailAttemptedAt: FieldValue.serverTimestamp(), emailAttemptedBy: uid })
  })
  const businessName = String(vendor.businessName || 'your business')
  const recipient = String(vendor.contactEmail || invitationSnapshot.get('recipientEmail') || '')
  const registrationBaseUrl = await getRegistrationBaseUrl()
  try {
    await deliverEmail({
      to: recipient,
      subject: `Your Carmel Diwali vendor registration invitation`,
      body: `Hello ${String(vendor.contactName || 'there')},\n\nThe committee has invited ${businessName} to register for the Carmel Diwali Festival of Lights.\n\nComplete your registration using this private link:\n${registrationBaseUrl}/register/${token}\n\nThis link expires ${invitationSnapshot.get('expiresAt').toDate().toLocaleDateString('en-US', { timeZone: 'UTC' })}. If you need help, reply to this email.\n\nCarmel Diwali Festival Committee`,
      deliveryId,
    })
    await invitationRef.update({ emailStatus: 'sent', emailSentAt: FieldValue.serverTimestamp(), emailError: FieldValue.delete() })
    await db.collection('activityLogs').add({ type: 'invitation_email_sent', vendorId, actorId: uid, createdAt: FieldValue.serverTimestamp() })
    return { sent: true }
  } catch (error) {
    await invitationRef.update({ emailStatus: 'failed', emailError: error instanceof Error ? error.message.slice(0, 300) : 'Email delivery failed.' })
    throw new HttpsError('unavailable', 'Email delivery failed. Check the Apps Script endpoint and secrets, then retry.')
  }
})

export const setPaymentVerification = onCall(async request => {
  const actorId = await adminOnly(request)
  const vendorId = text(request.data?.vendorId, 'Vendor ID', 128)
  const verified = request.data?.verified
  const verificationNote = text(request.data?.verificationNote, 'Verification note', 500)
  if (typeof verified !== 'boolean') throw new HttpsError('invalid-argument', 'Payment verification state is invalid.')
  const vendorRef = db.collection('vendors').doc(vendorId)
  await db.runTransaction(async tx => {
    const vendor = await tx.get(vendorRef)
    if (!vendor.exists) throw new HttpsError('not-found', 'Vendor was not found.')
    const payment = vendor.get('paymentData') as Record<string, unknown> | undefined
    if (!payment?.acknowledged) throw new HttpsError('failed-precondition', 'The vendor has not acknowledged payment.')
    tx.update(vendorRef, { 'paymentData.verified': verified, 'paymentData.verificationNote': verificationNote, 'paymentData.verifiedAt': verified ? FieldValue.serverTimestamp() : null, 'paymentData.verifiedBy': verified ? actorId : null, updatedAt: FieldValue.serverTimestamp() })
    tx.create(db.collection('activityLogs').doc(), { type: verified ? 'payment_verified' : 'payment_verification_reversed', vendorId, actorId, note: verificationNote, createdAt: FieldValue.serverTimestamp() })
  })
  return { verified }
})

export const listCommitteeUsers = onCall(async request => {
  await adminOnly(request)
  const [profiles, authUsers] = await Promise.all([
    db.collection('committeeUsers').where('role', '==', 'admin').get(),
    getAuth().listUsers(1000),
  ])
  const profileIds = new Set(profiles.docs.map(profile => profile.id))
  const users = profiles.docs.map(profile => ({
    uid: profile.id,
    email: String(profile.get('email') || ''),
    role: 'admin',
    disabled: profile.get('disabled') !== false,
    firebaseDisabled: authUsers.users.find(user => user.uid === profile.id)?.disabled ?? false,
  }))
  for (const user of authUsers.users) {
    if (!profileIds.has(user.uid) && user.customClaims?.admin === true) {
      users.push({ uid: user.uid, email: user.email || '', role: 'admin', disabled: false, firebaseDisabled: user.disabled })
    }
  }
  return { users }
})

export const setCommitteeUserAccess = onCall(async request => {
  const actorId = await adminOnly(request)
  const targetUid = text(request.data?.uid, 'User ID', 128)
  const enabled = request.data?.enabled
  if (typeof enabled !== 'boolean' || !/^[A-Za-z0-9:_-]+$/.test(targetUid)) throw new HttpsError('invalid-argument', 'Provide a valid user and access state.')
  if (targetUid === actorId && !enabled) throw new HttpsError('failed-precondition', 'You cannot remove your own committee access.')
  const auth = getAuth()
  const target = await auth.getUser(targetUid).catch(() => {
    throw new HttpsError('not-found', 'The Firebase Authentication account was not found.')
  })
  const profileRef = db.collection('committeeUsers').doc(targetUid)
  const profile = await profileRef.get()
  if (!enabled && !profile.exists && target.customClaims?.admin !== true) {
    throw new HttpsError('failed-precondition', 'This account does not have committee access to remove.')
  }
  if (!enabled) {
    const profiles = await db.collection('committeeUsers').where('role', '==', 'admin').get()
    const profileIds = new Set(profiles.docs.map(item => item.id))
    const authUsers = await auth.listUsers(1000)
    const activeProfiles = profiles.docs.filter(item => item.get('disabled') === false).length
    const legacyAdmins = authUsers.users.filter(user => !profileIds.has(user.uid) && user.customClaims?.admin === true).length
    const targetIsActive = profile.exists
      ? profile.get('role') === 'admin' && profile.get('disabled') === false
      : target.customClaims?.admin === true
    if (targetIsActive && activeProfiles + legacyAdmins <= 1) {
      throw new HttpsError('failed-precondition', 'At least one committee administrator must remain.')
    }
  }
  await profileRef.set({
    uid: target.uid,
    email: target.email || '',
    role: 'admin',
    disabled: !enabled,
    ...(profile.exists ? {} : { createdAt: FieldValue.serverTimestamp() }),
    updatedAt: FieldValue.serverTimestamp(),
  }, { merge: true })
  await db.collection('activityLogs').add({
    type: enabled ? 'committee_access_granted' : 'committee_access_removed',
    actorId,
    targetUid: target.uid,
    targetEmail: target.email || '',
    createdAt: FieldValue.serverTimestamp(),
  })
  return { uid: target.uid, email: target.email || '', enabled }
})

export const sendInterestReceipt = onDocumentCreated({
  document: 'applications/{applicationId}',
  retry: true,
  secrets: [appsScriptEndpoint, appsScriptToken],
}, async event => {
  const snapshot = event.data
  if (!snapshot) return
  const application = snapshot.data()
  const recipient = typeof application.email === 'string' ? application.email.toLowerCase() : ''
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) return
  await snapshot.ref.update({ receiptEmailStatus: 'sending', receiptEmailAttemptedAt: FieldValue.serverTimestamp() })
  try {
    await deliverEmail({
      to: recipient,
      subject: 'We received your Carmel Diwali vendor interest application',
      body: `Hello ${String(application.contactName || 'there')},\n\nThe Carmel Diwali Festival of Lights committee has received the interest application for ${String(application.businessName || 'your business')}. The committee will review it and follow up with you directly. This is not a registration invitation.\n\nCarmel Diwali Festival Committee`,
      deliveryId: `application:${event.id}`,
    })
    await snapshot.ref.update({ receiptEmailStatus: 'sent', receiptEmailSentAt: FieldValue.serverTimestamp(), receiptEmailError: FieldValue.delete() })
  } catch (error) {
    await snapshot.ref.update({ receiptEmailStatus: 'failed', receiptEmailError: error instanceof Error ? error.message.slice(0, 300) : 'Email delivery failed.' })
    throw error
  }
})

export const sendRegistrationReceipt = onDocumentUpdated({
  document: 'vendors/{vendorId}',
  retry: true,
  secrets: [appsScriptEndpoint, appsScriptToken],
}, async event => {
  const before = event.data?.before.data()
  const afterSnapshot = event.data?.after
  const after = afterSnapshot?.data()
  if (!before || !after || before.status === 'registered' || after.status !== 'registered') return
  const recipient = typeof after.contactEmail === 'string' ? after.contactEmail.toLowerCase() : ''
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) return
  try {
    await deliverEmail({
      to: recipient,
      subject: 'Your Carmel Diwali vendor registration was received',
      body: `Hello ${String(after.contactName || 'there')},\n\nThe committee has received the completed registration for ${String(after.businessName || 'your business')}. Your payment confirmation is recorded as a self-attestation and has not been independently verified. The committee will contact you if anything else is needed.\n\nCarmel Diwali Festival Committee`,
      deliveryId: `registration:${event.id}`,
    })
    await afterSnapshot!.ref.update({ registrationEmailStatus: 'sent', registrationEmailSentAt: FieldValue.serverTimestamp() })
  } catch (error) {
    await afterSnapshot!.ref.update({ registrationEmailStatus: 'failed', registrationEmailError: error instanceof Error ? error.message.slice(0, 300) : 'Email delivery failed.' })
    throw error
  }
})
