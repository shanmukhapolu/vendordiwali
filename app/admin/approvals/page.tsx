'use client'

import { useMemo, useState } from 'react'
import useSWR from 'swr'
import { collection, getDocs } from 'firebase/firestore'
import { getFunctions, httpsCallable } from 'firebase/functions'
import { AdminShell } from '@/components/admin-shell'
import { db } from '@/lib/firebase'
import './approvals.css'

type Application = {
  id: string
  businessName?: string
  contactName?: string
  email?: string
  phone?: string
  website?: string
  vendorType?: string
  description?: string
  offerings?: string
  comments?: string
  committeeNotes?: string
  status?: string
  receiptEmailStatus?: string
  receiptEmailError?: string
  decisionEmailStatus?: string
  createdAt?: { toDate?: () => Date }
}
type Approved = { vendorId: string; url: string; expiresAt: string }
const functions = getFunctions(undefined, 'us-central1')
const fetchApplications = async () => {
  const snapshot = await getDocs(collection(db, 'applications'))
  return snapshot.docs.map(item => ({ id: item.id, ...item.data() } as Application))
    .sort((left, right) => (right.createdAt?.toDate?.().getTime() || 0) - (left.createdAt?.toDate?.().getTime() || 0))
}

export default function ApprovalsPage() {
  const { data: items = [], error, isLoading, mutate } = useSWR('committee-applications', fetchApplications)
  const [filter, setFilter] = useState('pending')
  const [notes, setNotes] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState('')
  const [message, setMessage] = useState('')
  const [errorMessage, setErrorMessage] = useState('')
  const [link, setLink] = useState('')
  const [linkVendorId, setLinkVendorId] = useState('')
  const [invitationEmailSent, setInvitationEmailSent] = useState(false)
  const [emailBusy, setEmailBusy] = useState('')
  const visible = useMemo(() => filter === 'all' ? items : items.filter(application => application.status === filter), [filter, items])
  const pendingCount = items.filter(application => application.status === 'pending').length

  async function approve(applicationId: string) {
    setBusy(applicationId)
    setErrorMessage('')
    setMessage('')
    setLink('')
    try {
      const result = await httpsCallable<{ applicationId: string }, Approved>(functions, 'approveApplication')({ applicationId })
      setLink(result.data.url)
      setLinkVendorId(result.data.vendorId)
      setInvitationEmailSent(false)
      setMessage('Application approved. The vendor and private registration link are ready. Send the invitation now or copy it for later.')
      await mutate()
    } catch (cause) {
      setErrorMessage(cause instanceof Error ? cause.message : 'Unable to approve the application.')
    } finally {
      setBusy('')
    }
  }

  async function review(applicationId: string, decision: 'rejected' | 'more_info') {
    const committeeNotes = (notes[applicationId] || '').trim()
    if (decision === 'rejected' && !window.confirm('Reject this application? This records the decision but does not email the applicant.')) return
    if (decision === 'more_info' && !committeeNotes) {
      setErrorMessage('Add a note describing the information you need before requesting more information.')
      return
    }
    setBusy(applicationId)
    setErrorMessage('')
    setMessage('')
    setLink('')
    try {
      await httpsCallable<{ applicationId: string; decision: string; committeeNotes: string }, { status: string }>(functions, 'reviewApplication')({ applicationId, decision, committeeNotes })
      setMessage(decision === 'rejected' ? 'Application marked as rejected. No email was sent.' : 'The request for more information was saved. Follow up with the applicant using the committee email account.')
      await mutate()
    } catch (cause) {
      setErrorMessage(cause instanceof Error ? cause.message : 'Unable to update this application.')
    } finally {
      setBusy('')
    }
  }

  async function sendInvitationEmail(resend = false) {
    if (!link || !linkVendorId) return
    const token = new URL(link).pathname.split('/').pop()
    if (!token) { setErrorMessage('The registration link could not be read.'); return }
    setEmailBusy('invitation')
    setErrorMessage('')
    try {
      await httpsCallable(functions, 'sendInvitationEmail')({ vendorId: linkVendorId, token, resend })
      setInvitationEmailSent(true)
      setMessage('Invitation email sent to the vendor.')
    } catch (cause) {
      setErrorMessage(cause instanceof Error ? cause.message : 'Unable to send the invitation email. Check Settings for email gateway setup.')
    } finally {
      setEmailBusy('')
    }
  }

  async function sendDecisionEmail(applicationId: string, resend: boolean) {
    setEmailBusy(applicationId)
    setErrorMessage('')
    setMessage('')
    try {
      await httpsCallable(functions, 'sendApplicationDecisionEmail')({ applicationId, resend })
      setMessage('Application update email sent.')
      await mutate()
    } catch (cause) {
      setErrorMessage(cause instanceof Error ? cause.message : 'Unable to send the application update email. Check Settings for email gateway setup.')
    } finally {
      setEmailBusy('')
    }
  }

  return <AdminShell title="Approvals" subtitle="Review initial interest and record committee decisions.">
    <div className="approval-tabs" role="group" aria-label="Filter applications">
      {['pending', 'approved', 'rejected', 'more_info', 'all'].map(status => <button key={status} type="button" className={filter === status ? 'selected' : ''} onClick={() => setFilter(status)}>{status === 'more_info' ? 'More information' : status === 'all' ? 'All' : status[0].toUpperCase() + status.slice(1)}{status === 'pending' ? ` · ${pendingCount}` : ''}</button>)}
    </div>
    {(error || errorMessage) && <div className="admin-alert" role="alert">{errorMessage || 'Unable to load applications. Confirm Firestore setup and administrator permissions.'}</div>}
    {message && <div className="approval-result" role="status"><span>{message}</span>{link && <><span className="approval-link">{link}</span><button className="button-secondary" type="button" onClick={() => navigator.clipboard.writeText(link)}>Copy registration link</button><button className="button-secondary" type="button" disabled={emailBusy === 'invitation'} onClick={() => sendInvitationEmail(invitationEmailSent)}>{emailBusy === 'invitation' ? 'Sending email…' : invitationEmailSent ? 'Resend invitation email' : 'Send invitation email'}</button></>}</div>}
    <section className="approval-list">
      {isLoading ? <div className="admin-empty">Loading applications…</div> : visible.length === 0 ? <div className="admin-empty"><h3>{filter === 'pending' ? 'No applications awaiting review' : 'No applications in this view'}</h3><p>Submitted vendor interest forms will appear here.</p></div> : visible.map(application => <article className="application-row" key={application.id}>
        <div className="application-top"><div><h2>{application.businessName || 'Unnamed business'}</h2><p>{application.contactName || '—'} · {application.email || '—'}</p></div><span className={`status-label ${application.status === 'approved' ? 'registered' : ''}`}>{application.status || 'pending'}</span></div>
        <div className="application-details"><p><b>Category</b> {application.vendorType === 'food' ? 'Food vendor' : application.vendorType === 'product' ? 'Product vendor' : 'Not specified'}</p><p><b>Phone</b> {application.phone || '—'}</p><p><b>Website</b> {application.website || '—'}</p><p><b>Received</b> {application.createdAt?.toDate?.().toLocaleString() || 'Date unavailable'}</p><p><b>Interest receipt email</b> {application.receiptEmailStatus || 'pending'}</p><p><b>Business</b><br/>{application.description || '—'}</p><p><b>Expected offerings</b><br/>{application.offerings || '—'}</p>{application.comments && <p><b>Applicant comments</b><br/>{application.comments}</p>}{application.committeeNotes && <p><b>Committee note</b><br/>{application.committeeNotes}</p>}</div>
        {application.status === 'pending' && <>
          <label className="application-note" htmlFor={`note-${application.id}`}>Committee note<textarea id={`note-${application.id}`} maxLength={2000} rows={2} value={notes[application.id] || ''} onChange={event => setNotes(current => ({ ...current, [application.id]: event.target.value }))} placeholder="Internal note, or the information requested from the applicant"/></label>
          <div className="application-actions"><button className="button-primary" type="button" disabled={busy !== ''} onClick={() => approve(application.id)}>{busy === application.id ? 'Working…' : 'Approve & create invitation'}</button><button className="button-secondary" type="button" disabled={busy !== ''} onClick={() => review(application.id, 'more_info')}>Request more information</button><button className="text-button danger-action" type="button" disabled={busy !== ''} onClick={() => review(application.id, 'rejected')}>Reject</button></div>
        </>}
        {(application.status === 'rejected' || application.status === 'more_info') && <div className="application-actions"><button className="button-secondary" type="button" disabled={emailBusy === application.id} onClick={() => sendDecisionEmail(application.id, application.decisionEmailStatus === 'sent')}>{emailBusy === application.id ? 'Sending email…' : application.decisionEmailStatus === 'sent' ? 'Resend application update' : 'Send application update'}</button>{application.decisionEmailStatus && <small>Email: {application.decisionEmailStatus}</small>}</div>}
      </article>)}
    </section>
  </AdminShell>
}
