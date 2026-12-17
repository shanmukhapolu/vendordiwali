'use client'

import Link from 'next/link'
import useSWR from 'swr'
import { useParams, useRouter } from 'next/navigation'
import { FormEvent, useState } from 'react'
import { collection, doc, getDoc, getDocs, query, where } from 'firebase/firestore'
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'
import { ArrowLeft, Clock3, ExternalLink, FileText, Trash2, Copy, Pencil, Eye, X } from 'lucide-react'
import { AdminShell } from '@/components/admin-shell'
import { db } from '@/lib/firebase'
import { deleteVendorCompletely, regenerateVendorInvitation, revokeVendorInvitation, setVendorPaymentVerification, updateVendorRecord } from '@/lib/portal-data'
import './profile.css'

type Vendor = Record<string, unknown> & {
  businessName?: string
  contactName?: string
  contactEmail?: string
  vendorType?: string
  status?: string
  registrationData?: Record<string, unknown>
  contractId?: string
  invitationId?: string
  paymentData?: Record<string, unknown>
  createdAt?: { toDate?: () => Date }
  registeredAt?: { toDate?: () => Date }
}
type Detail = { vendor: Vendor; contract: Record<string, unknown> | null; invitation: Record<string, unknown> | null; invitationUrl: string; invitationOpens: Record<string, unknown>[]; activity: Record<string, unknown>[]; settings: Record<string, unknown> }
const dateLabel = (value: unknown) => value && typeof value === 'object' && 'toDate' in value ? (value as { toDate: () => Date }).toDate().toLocaleString() : 'Not recorded'
const textLabel = (value: unknown) => typeof value === 'string' && value.trim() ? value : '—'
const displayValue = (value: unknown) => typeof value === 'string' || typeof value === 'number' ? String(value) : '—'
const fetchVendor = async (vendorId: string): Promise<Detail> => {
  const snapshot = await getDoc(doc(db, 'vendors', vendorId))
  if (!snapshot.exists()) throw new Error('Vendor record was not found.')
  const vendor = snapshot.data() as Vendor
  const [contractSnapshot, invitationSnapshot, activitySnapshot, settingsSnapshot, secretSnapshot, openSnapshot] = await Promise.all([
    vendor.contractId ? getDoc(doc(db, 'contracts', vendor.contractId)) : Promise.resolve(null),
    vendor.invitationId ? getDoc(doc(db, 'invitations', vendor.invitationId)) : Promise.resolve(null),
    getDocs(query(collection(db, 'activityLogs'), where('vendorId', '==', vendorId))),
    getDoc(doc(db, 'settings', 'public')),
    getDoc(doc(db, 'invitationSecrets', vendorId)),
    getDocs(query(collection(db, 'invitationOpens'), where('vendorId', '==', vendorId))),
  ])
  return {
    vendor,
    contract: contractSnapshot?.exists() ? contractSnapshot.data() : null,
    invitation: invitationSnapshot?.exists() ? invitationSnapshot.data() : null,
    invitationUrl: secretSnapshot.exists() ? String(secretSnapshot.data().url || '') : '',
    invitationOpens: openSnapshot.docs.map(item => item.data()).sort((a,b)=>(b.openedAt?.toMillis?.()||0)-(a.openedAt?.toMillis?.()||0)),
    activity: activitySnapshot.docs.map(item => item.data()).sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0)),
    settings: settingsSnapshot.exists() ? settingsSnapshot.data() : {},
  }
}

export default function VendorProfilePage() {
  const { id } = useParams<{ id: string }>()
  const router = useRouter()
  const { data, error, isLoading, mutate } = useSWR(id ? ['vendor-profile', id] : null, ([, vendorId]) => fetchVendor(String(vendorId)))
  const [actionError, setActionError] = useState('')
  const [actionMessage, setActionMessage] = useState('')
  const [newLink, setNewLink] = useState('')
  const [verificationNote, setVerificationNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deleteConfirm, setDeleteConfirm] = useState('')
  const [deleting, setDeleting] = useState(false)
  const [editOpen, setEditOpen] = useState(false)
  const [previewOpen, setPreviewOpen] = useState(false)
  const [editFields, setEditFields] = useState({ businessName: '', contactName: '', contactEmail: '', phone: '', website: '', vendorType: 'food', committeeNotes: '', businessDescription: '', expectedOfferings: '', registrationJson: '{}' })
  const vendor = data?.vendor
  const registration = vendor?.registrationData || {}
  const payment = vendor?.paymentData || {}
  const contract = data?.contract
  const type = vendor?.vendorType === 'food' ? 'Food vendor' : vendor?.vendorType === 'product' ? 'Product vendor' : 'Vendor'


  function openEdit() {
    if (!vendor) return
    setEditFields({ businessName: vendor.businessName || '', contactName: vendor.contactName || '', contactEmail: vendor.contactEmail || '', phone: String(vendor.phone || ''), website: String(vendor.website || ''), vendorType: vendor.vendorType || 'food', committeeNotes: String(vendor.committeeNotes || ''), businessDescription: String(vendor.businessDescription || ''), expectedOfferings: String(vendor.expectedOfferings || ''), registrationJson: JSON.stringify(vendor.registrationData || {}, null, 2) })
    setEditOpen(true)
  }

  async function saveVendorEdits(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!vendor) return
    setBusy(true); setActionError(''); setActionMessage('')
    try {
      let registrationData: Record<string, unknown> | undefined
      if (vendor.status === 'registered') {
        const parsed: unknown = JSON.parse(editFields.registrationJson)
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Registration responses must be a valid JSON object.')
        registrationData = parsed as Record<string, unknown>
      }
      await updateVendorRecord(id, { businessName: editFields.businessName.trim(), contactName: editFields.contactName.trim(), contactEmail: editFields.contactEmail.trim(), phone: editFields.phone.trim(), website: editFields.website.trim(), vendorType: editFields.vendorType, committeeNotes: editFields.committeeNotes, businessDescription: editFields.businessDescription, expectedOfferings: editFields.expectedOfferings, ...(registrationData ? { registrationData } : {}) })
      setEditOpen(false); setActionMessage('Vendor information was updated.'); await mutate()
    } catch (cause) { setActionError(cause instanceof Error ? cause.message : 'Unable to update vendor information.') }
    finally { setBusy(false) }
  }

  async function deleteVendor() {
    if (!vendor || deleteConfirm.trim() !== String(vendor.businessName || '')) return
    setDeleting(true)
    setActionError('')
    try {
      await deleteVendorCompletely(id)
      router.push('/admin/vendors')
      router.refresh()
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : 'Unable to completely delete this vendor.')
      setDeleting(false)
      setDeleteOpen(false)
    }
  }

  async function regenerateInvitation() {
    if (!vendor) return
    if (!window.confirm('Generate a replacement registration link? The current invitation will be revoked.')) return
    setBusy(true)
    setActionError('')
    setActionMessage('')
    try {
      const result = await regenerateVendorInvitation(id)
      setNewLink(result.url)
      setActionMessage('A replacement invitation is ready. Copy it and send it using the committee email account.')
      await mutate()
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : 'Unable to generate a replacement invitation.')
    } finally {
      setBusy(false)
    }
  }

  async function revokeInvitation() {
    if (!data?.invitation || !window.confirm('Revoke this invitation? Vendors will no longer be able to use it.')) return
    setBusy(true)
    setActionError('')
    try {
      await revokeVendorInvitation(String(data.invitation.invitationId || vendor?.invitationId), id)
      setActionMessage('The invitation was revoked.')
      await mutate()
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : 'Unable to revoke this invitation.')
    } finally {
      setBusy(false)
    }
  }

  async function updatePaymentVerification(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!vendor || !verificationNote.trim()) return
    const verified = payment.verified !== true
    if (!window.confirm(verified ? 'Record that payment was independently verified?' : 'Reverse the payment verification record?')) return
    setBusy(true)
    setActionError('')
    setActionMessage('')
    try {
      await setVendorPaymentVerification(id, verified, verificationNote.trim())
      setVerificationNote('')
      setActionMessage(verified ? 'Payment verification was recorded.' : 'Payment verification was reversed and the reason was recorded.')
      await mutate()
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : 'Unable to update payment verification.')
    } finally {
      setBusy(false)
    }
  }

  async function downloadSignedAgreement() {
    if (!contract || !vendor) return
    setActionError('')
    setBusy(true)
    try {
      const pdf = await PDFDocument.create()
      const regular = await pdf.embedFont(StandardFonts.Helvetica)
      const bold = await pdf.embedFont(StandardFonts.HelveticaBold)
      const width = 612
      const height = 792
      const margin = 52
      const safeText = (value: string) => value.normalize('NFKD')
        .replace(/[–—]/g, '-')
        .replace(/[“”]/g, '"')
        .replace(/[‘’]/g, "'")
        .replace(/₹/g, 'INR ')
        .replace(/[^\x20-\x7E\xA0-\xFF]/g, '?')
      let page = pdf.addPage([width, height])
      let y = height - margin
      const addPage = () => { page = pdf.addPage([width, height]); y = height - margin }
      const paragraph = (value: string, size = 10, font = regular, gap = 7) => {
        const maxWidth = width - margin * 2
        const lines: string[] = []
        for (const sourceLine of safeText(value).split('\n')) {
          if (!sourceLine.trim()) { lines.push(''); continue }
          let current = ''
          for (const word of sourceLine.split(/\s+/)) {
            const candidate = current ? `${current} ${word}` : word
            if (font.widthOfTextAtSize(candidate, size) > maxWidth && current) { lines.push(current); current = word }
            else current = candidate
          }
          if (current) lines.push(current)
        }
        for (const line of lines) {
          if (y < margin + size * 1.5) addPage()
          if (line) page.drawText(line, { x: margin, y, size, font, color: rgb(0.13, 0.12, 0.14) })
          y -= size * 1.5
        }
        y -= gap
      }
      paragraph('Vendor Agreement', 9, bold)
      paragraph(String(contract.contractTitle || 'Signed vendor agreement'), 18, bold, 4)
      paragraph(`Contract version: ${displayValue(contract.contractVersion)}\nVendor: ${displayValue(vendor.businessName)}\nContact: ${displayValue(vendor.contactName)}\nSigned: ${dateLabel(contract.signatureTimestamp)}`, 10, regular, 14)
      paragraph('AGREEMENT', 11, bold, 7)
      paragraph(String(contract.contractTextSnapshot || ''), 10, regular, 14)
      const provisions = Array.isArray(contract.provisions) ? contract.provisions as { text?: string; initials?: string }[] : []
      if (provisions.length) {
        paragraph('INITIALLED PROVISIONS', 11, bold)
        for (const provision of provisions) paragraph(`${provision.text || ''}\nInitials: ${provision.initials || '—'}`, 10, regular, 8)
      }
      paragraph(`Full contract scrolled: ${contract.readToEnd ? 'Yes' : 'No'}\nRead acknowledgment: ${contract.readAcknowledged ? 'Recorded' : 'Not recorded'}\nFinal agreement consent: ${contract.finalConsent ? 'Recorded' : 'Not recorded'}\nFinal acknowledgment timestamp: ${dateLabel(contract.finalAcknowledgmentAt)}\nPayment acknowledgment: ${payment.acknowledged ? `Yes, ${dateLabel(payment.acknowledgedAt)}` : 'Not recorded'}\nPayment verification: ${payment.verified === true ? 'Manually verified' : 'Not verified'}`, 10, regular, 12)
      if (typeof contract.signatureDataUrl === 'string' && contract.signatureDataUrl.startsWith('data:image/png;base64,')) {
        const signatureBytes = Uint8Array.from(atob(contract.signatureDataUrl.split(',')[1]), char => char.charCodeAt(0))
        const signatureImage = await pdf.embedPng(signatureBytes)
        if (y < margin + 100) addPage()
        paragraph('ELECTRONIC SIGNATURE', 11, bold, 3)
        const scale = Math.min(240 / signatureImage.width, 70 / signatureImage.height)
        page.drawImage(signatureImage, { x: margin, y: y - signatureImage.height * scale, width: signatureImage.width * scale, height: signatureImage.height * scale })
        y -= signatureImage.height * scale + 16
        paragraph(`Printed legal name: ${displayValue(contract.printedName)}\nInvitation email: ${displayValue((contract.invitedEmail || contract.verifiedEmail))}\nTimestamp: ${dateLabel(contract.signatureTimestamp)}`, 9, regular)
      }
      const bytes = await pdf.save()
      const blob = new Blob([bytes], { type: 'application/pdf' })
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = `${String(vendor.businessName || 'vendor').replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase()}-signed-agreement.pdf`
      anchor.click()
      URL.revokeObjectURL(url)
      setActionMessage('The signed agreement PDF was downloaded. Characters outside the embedded standard-font set are substituted; review the PDF before treating it as an authoritative copy.')
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : 'Unable to create the signed agreement PDF.')
    } finally {
      setBusy(false)
    }
  }

  return <AdminShell title={isLoading ? 'Vendor profile' : textLabel(vendor?.businessName)} subtitle={`${type} · ${vendor?.status || 'Status unavailable'}`} action={<div className="profile-header-actions"><Link className="button-secondary" href="/admin/vendors"><ArrowLeft size={14} /> Vendor directory</Link>{vendor && <button type="button" className="button-secondary" onClick={openEdit}><Pencil size={14}/> Edit vendor</button>}{vendor && <button type="button" className="button-danger" onClick={()=>{setDeleteConfirm("");setDeleteOpen(true)}}><Trash2 size={15}/> Delete vendor</button>}</div>}>
    {(error || actionError) && <div className="admin-alert" role="alert">{actionError || error?.message || 'Unable to load vendor profile.'}</div>}
    {actionMessage && <div className="profile-message" role="status">{actionMessage}</div>}
    {newLink && <div className="profile-message profile-link-message"><span>{newLink}</span><button type="button" className="button-secondary" onClick={() => navigator.clipboard.writeText(newLink)}>Copy link</button></div>}
    {isLoading ? <div className="admin-panel admin-empty">Loading vendor details…</div> : vendor && <>
      <div className="profile-grid">
        <section className="admin-panel profile-panel"><div className="panel-heading"><div><h2>Business and contact</h2><p>Information provided to the committee</p></div></div><dl className="profile-details">
          <DetailRow label="Business name" value={textLabel(vendor.businessName)} /><DetailRow label="Contact person" value={textLabel(vendor.contactName)} /><DetailRow label="Email" value={textLabel(vendor.contactEmail)} /><DetailRow label="Phone" value={textLabel(vendor.phone)} /><DetailRow label="Category" value={type} /><DetailRow label="Status" value={textLabel(vendor.status)} /><DetailRow label="Invited" value={dateLabel(vendor.createdAt)} /><DetailRow label="Registered" value={dateLabel(vendor.registeredAt)} />
        </dl></section>
        <section className="admin-panel profile-panel"><div className="panel-heading"><div><h2>Invitation</h2><p>Private registration access</p></div></div>
          {data?.invitation ? <><div className="invitation-open-summary"><div><small>Expires</small><strong>{dateLabel(data.invitation.expiresAt)}</strong></div><div><small>Status</small><strong>{textLabel(data.invitation.status)}</strong></div><div><small>Link opens</small><strong>{data.invitationOpens.length}</strong></div><div><small>Last opened</small><strong>{data.invitationOpens.length ? dateLabel(data.invitationOpens[0].openedAt) : 'Not opened'}</strong></div></div>{data.invitationUrl && data.invitation.status === 'active' && <div className="profile-invitation-url"><code>{data.invitationUrl}</code><button type="button" className="button-secondary" onClick={async()=>{try{await navigator.clipboard.writeText(data.invitationUrl);setActionMessage('Current registration link copied.')}catch{setActionError('Clipboard access was denied.')}}}><Copy size={14}/> Copy link</button></div>}</> : <div className="profile-pending">No invitation record found.</div>}
          {vendor.status !== 'registered' && <div className="profile-actions"><button className="button-secondary" type="button" disabled={busy} onClick={regenerateInvitation}>Generate replacement link</button>{data?.invitation?.status === 'active' && <button className="text-button danger-action" type="button" disabled={busy} onClick={revokeInvitation}>Revoke invitation</button>}</div>}
          <p className="directory-note">Link opens are recorded when the registration page loads. This measures page visits, not unique people or completed reads.</p>
        </section>
      </div>

      <section className="admin-panel profile-panel"><div className="panel-heading"><div><h2>Registration information</h2><p>Vendor-submitted responses</p></div></div>
        {vendor.status !== 'registered' ? <div className="profile-pending"><Clock3 size={15} /> Registration has not been submitted.</div> : <div className="profile-answer-grid">
          <Answer label="Business address" value={registration.businessAddress} /><Answer label="Phone" value={registration.phone} /><Answer label="Website" value={registration.website} /><Answer label="Social links" value={registration.socialLinks} /><Answer label="Business description" value={registration.description} full />
          {vendor.vendorType === 'food' ? <>
            <div className="profile-answer full"><small>Menu items</small>{Array.isArray(registration.menuItems) ? (registration.menuItems as Record<string, unknown>[]).map((item, index) => <p key={`${String(item.name)}-${index}`}><b>{displayValue(item.name)}</b>{item.description ? ` · ${displayValue(item.description)}` : ''}{item.price ? ` · ${displayValue(item.price)}` : ''}</p>) : <p>{displayValue(registration.menu)}</p>}</div>
            <Answer label="Beverages" value={registration.beverages} /><Answer label="Dietary options" value={registration.dietary} /><Answer label="Food preparation" value={registration.foodPreparation} /><Answer label="Equipment" value={registration.equipment} /><Answer label="Electricity" value={registration.electricity} /><Answer label="Water" value={registration.water} /><Answer label="Other operations" value={registration.operations} full />
          </> : <>
            <Answer label="Products" value={registration.products} full /><Answer label="Product categories" value={registration.categories} /><Answer label="Expected merchandise" value={registration.merchandise} /><Answer label="Display requirements" value={registration.displayRequirements} /><Answer label="Electricity and operations" value={registration.operations} full />
          </>}
        </div>}
      </section>

      <section className="admin-panel profile-panel"><div className="panel-heading"><div><h2>Contract and signature</h2><p>Signed snapshot, consent, and audit details</p></div>{contract && <button className="button-secondary" type="button" disabled={busy} onClick={downloadSignedAgreement}><FileText size={14} /> Download signed PDF</button>}</div>
        {contract ? <>
          <dl className="profile-details"><DetailRow label="Contract title" value={textLabel(contract.contractTitle)} /><DetailRow label="Version" value={textLabel(contract.contractVersion)} /><DetailRow label="Printed name" value={textLabel(contract.printedName)} /><DetailRow label="Signature date" value={dateLabel(contract.signatureTimestamp)} /></dl>
          <div className="contract-preview-callout"><p>View the complete signed agreement, including the vendor's initials and electronic signature, in a formatted preview.</p><button className="button-secondary" type="button" onClick={() => setPreviewOpen(true)}><Eye size={14}/> Preview contract</button></div>
        </> : <div className="profile-pending"><FileText size={15} /> No completed contract on file.</div>}
      </section>

      <section className="admin-panel profile-panel"><div className="panel-heading"><div><h2>Payment</h2><p>Self-attestation is separate from independent verification</p></div></div>
        <dl className="profile-details"><DetailRow label="Fee at registration" value={displayValue(payment.fee ?? (vendor.vendorType === 'food' ? data?.settings.foodFee : data?.settings.productFee))} /><DetailRow label="Payment acknowledged" value={payment.acknowledged ? 'Yes' : 'No'} /><DetailRow label="Acknowledged at" value={dateLabel(payment.acknowledgedAt)} /><DetailRow label="Verification" value={payment.verified === true ? 'Manually verified' : 'Not verified'} />{typeof payment.instructions === 'string' && payment.instructions && <DetailRow label="Payment instructions" value={payment.instructions} />}{typeof payment.verificationNote === 'string' && payment.verificationNote && <DetailRow label="Verification note" value={textLabel(payment.verificationNote)} />}</dl>
        {typeof data?.settings.paymentUrl === 'string' && data.settings.paymentUrl && <p className="profile-link"><a href={String(data.settings.paymentUrl)} target="_blank" rel="noreferrer">Open configured payment link <ExternalLink size={13} /></a></p>}
        {payment.acknowledged === true && <form className="payment-verification-form" onSubmit={updatePaymentVerification}><label htmlFor="verification-note">{payment.verified === true ? 'Reason for reversing verification' : 'Evidence or reference used to verify payment'}<textarea id="verification-note" required maxLength={500} rows={2} value={verificationNote} onChange={event => setVerificationNote(event.target.value)} /></label><button className="button-secondary" type="submit" disabled={busy || !verificationNote.trim()}>{busy ? 'Saving…' : payment.verified === true ? 'Reverse verification' : 'Mark payment verified'}</button></form>}
      </section>

      <section className="admin-panel profile-panel"><div className="panel-heading"><div><h2>Activity history</h2><p>Recorded committee and vendor events</p></div></div>
        {data?.activity.length || data?.invitationOpens.length ? <>{data.activity.map((event, index) => <div className="activity-row" key={`event-${String(event.type)}-${index}`}><span className="activity-row-copy"><b>{String(event.type || 'Vendor activity').replaceAll('_', ' ')}</b><small>{dateLabel(event.createdAt)}{typeof event.actorId === 'string' ? ` · ${event.actorId}` : ''}</small></span></div>)}{data.invitationOpens.map((event,index)=><div className="activity-row" key={`open-${index}`}><span className="activity-row-copy"><b>Invitation link opened</b><small>{dateLabel(event.openedAt)}</small></span></div>)}</> : <div className="profile-pending">No activity has been recorded yet.</div>}
      </section>
    </>}
    {previewOpen && contract && <div className="modal-backdrop contract-preview-backdrop" role="presentation"><section className="contract-preview-modal" role="dialog" aria-modal="true" aria-labelledby="contract-preview-title"><header><div><h2 id="contract-preview-title">{String(contract.contractTitle || 'Signed vendor agreement')}</h2><p>{String(vendor?.businessName || '')} · Version {String(contract.contractVersion || '—')}</p></div><button className="icon-button" type="button" aria-label="Close preview" onClick={() => setPreviewOpen(false)}><X size={18}/></button></header><div className="contract-preview-body"><pre>{String(contract.contractTextSnapshot || '')}</pre>{Array.isArray(contract.provisions) && <section className="preview-provisions"><h3>Initialled provisions</h3>{(contract.provisions as {id?:string;text?:string;initials?:string}[]).map((item,index)=><div className="preview-provision" key={item.id || index}><p>{item.text}</p><span>{item.initials || '—'}</span></div>)}</section>}<section className="preview-signature"><h3>Electronic signature</h3>{typeof contract.signatureDataUrl === 'string' && <img src={contract.signatureDataUrl} alt="Vendor electronic signature"/>}<strong>{String(contract.printedName || '—')}</strong><small>Signed {dateLabel(contract.signatureTimestamp)}</small></section></div></section></div>}
    {editOpen && vendor && <div className="modal-backdrop" role="presentation"><section className="vendor-edit-modal" role="dialog" aria-modal="true" aria-labelledby="edit-vendor-title"><header><div><h2 id="edit-vendor-title">Edit vendor</h2><p>Changes are saved to the vendor record. Original timestamps remain unchanged.</p></div><button className="icon-button" type="button" aria-label="Close editor" onClick={() => setEditOpen(false)}><X size={18}/></button></header><form onSubmit={saveVendorEdits}><div className="vendor-edit-grid">{[['Business name','businessName'],['Contact person','contactName'],['Contact email','contactEmail'],['Phone','phone'],['Website','website']].map(([label,key])=><label key={key}>{label}<input value={editFields[key as keyof typeof editFields] as string} onChange={event=>setEditFields(current=>({...current,[key]:event.target.value}))}/></label>)}<label>Vendor type<select value={editFields.vendorType} onChange={event=>setEditFields(current=>({...current,vendorType:event.target.value}))}><option value="food">Food vendor</option><option value="product">Product vendor</option></select></label></div><label className="registration-json-editor">Committee notes<textarea rows={3} value={editFields.committeeNotes} onChange={event=>setEditFields(current=>({...current,committeeNotes:event.target.value}))}/></label><label className="registration-json-editor">Business description<textarea rows={3} value={editFields.businessDescription} onChange={event=>setEditFields(current=>({...current,businessDescription:event.target.value}))}/></label><label className="registration-json-editor">Expected offerings<textarea rows={3} value={editFields.expectedOfferings} onChange={event=>setEditFields(current=>({...current,expectedOfferings:event.target.value}))}/></label>{vendor.status === 'registered' && <label className="registration-json-editor">Registration responses (JSON)<textarea spellCheck={false} rows={16} value={editFields.registrationJson} onChange={event=>setEditFields(current=>({...current,registrationJson:event.target.value}))}/><small>Use valid JSON. This lets the committee correct any submitted response, including menu and product details.</small></label>}<footer><button type="button" className="button-secondary" onClick={()=>setEditOpen(false)}>Cancel</button><button type="submit" className="button-primary" disabled={busy}>{busy?'Saving…':'Save changes'}</button></footer></form></section></div>}
    {deleteOpen && vendor && <div className="modal-backdrop" role="presentation"><section className="delete-confirm-modal" role="alertdialog" aria-modal="true" aria-labelledby="delete-vendor-title" aria-describedby="delete-vendor-description"><h2 id="delete-vendor-title">Delete {String(vendor.businessName || 'this vendor')}?</h2><p id="delete-vendor-description">This permanently deletes the vendor record, every invitation for this vendor, the saved registration link, contract and signature, submitted application, payment information, invitation-open history, and associated activity records from Firestore. This cannot be undone.</p><div className="form-field"><label htmlFor="delete-vendor-confirm">Type <b>{String(vendor.businessName || '')}</b> to confirm</label><input id="delete-vendor-confirm" autoComplete="off" value={deleteConfirm} onChange={event=>setDeleteConfirm(event.target.value)}/></div>{actionError&&<div className="form-alert" role="alert">{actionError}</div>}<div className="modal-footer"><button type="button" className="button-secondary" disabled={deleting} onClick={()=>setDeleteOpen(false)}>Cancel</button><button type="button" className="button-danger" disabled={deleting||deleteConfirm.trim()!==String(vendor.businessName||'')} onClick={deleteVendor}>{deleting?'Deleting…':'Permanently delete vendor'}</button></div></section></div>}
  </AdminShell>
}

function DetailRow({ label, value }: { label: string; value: string }) { return <div className="detail-row"><dt>{label}</dt><dd>{value}</dd></div> }
function Answer({ label, value, full = false }: { label: string; value: unknown; full?: boolean }) { return <div className={`profile-answer${full ? ' full' : ''}`}><small>{label}</small><p>{displayValue(value)}</p></div> }
