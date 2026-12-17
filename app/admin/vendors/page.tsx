'use client'

import Link from 'next/link'
import { FormEvent, useEffect, useMemo, useState } from 'react'
import useSWR from 'swr'
import { collection, getDocs } from 'firebase/firestore'
import { Check, Copy, Plus, Search, Store, X, Trash2, RefreshCw, Ban } from 'lucide-react'
import { AdminShell } from '@/components/admin-shell'
import { db } from '@/lib/firebase'
import { createVendorInvitation, regenerateVendorInvitation, revokeVendorInvitation, deleteVendorCompletely } from '@/lib/portal-data'
import './vendors.css'

type Vendor = { id: string; businessName?: string; contactName?: string; contactEmail?: string; vendorType?: string; status?: string; invitationId?: string; registrationUrl?: string; createdAt?: { toDate?: () => Date }; registeredAt?: { toDate?: () => Date } }
type InviteResult = { vendorId: string; url: string; expiresAt: string }
type SortKey = 'businessName' | 'contactName' | 'contactEmail' | 'vendorType' | 'status' | 'createdAt'
const pageSize = 15
const fetchVendors = async () => {
  const [snapshot, secretSnapshot] = await Promise.all([getDocs(collection(db, 'vendors')), getDocs(collection(db, 'invitationSecrets'))])
  const links = new Map(secretSnapshot.docs.map(item => [item.id, String(item.data().url || '')]))
  return snapshot.docs.map(item => ({ id: item.id, ...item.data(), registrationUrl: links.get(item.id) || '' } as Vendor))
}
const dateValue = (value?: { toDate?: () => Date }) => value?.toDate?.().getTime() || 0
const csvCell = (value: unknown) => {
  const text = String(value ?? '')
  const safe = /^\s*[=+@-]/.test(text) ? `'${text}` : text
  return `"${safe.replaceAll('"', '""')}"`
}

export default function VendorsPage() {
  const { data: items = [], error: loadError, isLoading, mutate } = useSWR('committee-vendors', fetchVendors)
  const [queryText, setQueryText] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [typeFilter, setTypeFilter] = useState('all')
  const [sortKey, setSortKey] = useState<SortKey>('createdAt')
  const [ascending, setAscending] = useState(false)
  const [page, setPage] = useState(1)
  const [showForm, setShowForm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [link, setLink] = useState('')
  const [linkVendorId, setLinkVendorId] = useState('')
  const [copiedVendorId, setCopiedVendorId] = useState('')
  const [emailSent, setEmailSent] = useState(false)
  const [emailBusy, setEmailBusy] = useState(false)
  const [emailError, setEmailError] = useState('')
  const [notice, setNotice] = useState('')
  const [newVendor, setNewVendor] = useState({ businessName: '', contactName: '', email: '', phone: '', website: '', vendorType: 'food', committeeNotes: '', businessDescription: '', expectedOfferings: '' })
  useEffect(() => { if (new URLSearchParams(window.location.search).get('invite') === '1') setShowForm(true) }, [])
  const filtered = useMemo(() => items.filter(vendor => {
    const haystack = `${vendor.businessName || ''} ${vendor.contactName || ''} ${vendor.contactEmail || ''}`.toLowerCase()
    return haystack.includes(queryText.trim().toLowerCase())
      && (statusFilter === 'all' || vendor.status === statusFilter)
      && (typeFilter === 'all' || vendor.vendorType === typeFilter)
  }).sort((left, right) => {
    const direction = ascending ? 1 : -1
    if (sortKey === 'createdAt') return direction * (dateValue(left.createdAt) - dateValue(right.createdAt))
    return direction * String(left[sortKey] || '').localeCompare(String(right[sortKey] || ''), undefined, { sensitivity: 'base' })
  }), [items, queryText, statusFilter, typeFilter, sortKey, ascending])
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize))
  const visiblePage = Math.min(page, pageCount)
  const visible = filtered.slice((visiblePage - 1) * pageSize, visiblePage * pageSize)
  useEffect(() => { if (page > pageCount) setPage(pageCount) }, [page, pageCount])

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const result = await createVendorInvitation(newVendor)
      setLink(result.url)
      setLinkVendorId(result.vendorId)
      setEmailSent(false)
      setEmailError('')
      setNotice(`Invitation created. It expires ${new Date(result.expiresAt).toLocaleDateString()}. You can send it now or copy the link.`)
      await mutate()
      setNewVendor({ businessName: '', contactName: '', email: '', phone: '', website: '', vendorType: 'food', committeeNotes: '', businessDescription: '', expectedOfferings: '' })
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to create this invitation.')
    } finally {
      setBusy(false)
    }
  }

  async function regenerate(vendorId: string) {
    if (!window.confirm('Generate a replacement registration link? Any previous active invitation will be revoked.')) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const result = await regenerateVendorInvitation(vendorId)
      setLink(result.url)
      setLinkVendorId(vendorId)
      setEmailSent(false)
      setEmailError('')
      setNotice(`Replacement link ready. It expires ${new Date(result.expiresAt).toLocaleDateString()}.`)
      setShowForm(true)
      await mutate()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to regenerate this invitation.')
    } finally {
      setBusy(false)
    }
  }

  async function removeVendor(vendor: Vendor) {
    const name = String(vendor.businessName || 'this vendor')
    if (!window.confirm(`Permanently delete ${name} and all associated Firestore records? This cannot be undone.`)) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await deleteVendorCompletely(vendor.id)
      setNotice(`${name} and its associated records were deleted.`)
      await mutate()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to delete this vendor.')
    } finally {
      setBusy(false)
    }
  }

  async function revoke(invitationId: string) {
    if (!window.confirm('Revoke this vendor invitation? This cannot be undone.')) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await revokeVendorInvitation(invitationId)
      setNotice('The invitation was revoked.')
      await mutate()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to revoke this invitation.')
    } finally {
      setBusy(false)
    }
  }



  function exportCsv() {
    const headers = ['Business name', 'Contact person', 'Email', 'Category', 'Status', 'Invited date', 'Registered date']
    const rows = filtered.map(vendor => [vendor.businessName, vendor.contactName, vendor.contactEmail, vendor.vendorType, vendor.status, vendor.createdAt?.toDate?.().toISOString(), vendor.registeredAt?.toDate?.().toISOString()])
    const csv = [headers, ...rows].map(row => row.map(csvCell).join(',')).join('\r\n')
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'carmel-diwali-vendors.csv'
    anchor.click()
    URL.revokeObjectURL(url)
  }

  function changeSort(key: SortKey) {
    if (sortKey === key) setAscending(value => !value)
    else { setSortKey(key); setAscending(true) }
  }

  const action = <button className="button-primary admin-action" type="button" onClick={() => { setLink(''); setShowForm(true) }}><Plus size={15} /> Invite a vendor</button>
  return <AdminShell title="Vendors" subtitle="One directory for invitations and completed registrations." action={action}>
    <div className="directory-toolbar"><div className="search-box"><Search size={16} /><input aria-label="Search vendors" placeholder="Search business, contact, or email" value={queryText} onChange={event => { setQueryText(event.target.value); setPage(1) }} /></div>
      <div className="directory-filter-row"><div className="filter-tabs" role="group" aria-label="Filter by registration status">{[['all', 'All'], ['invited', 'Invited'], ['registered', 'Registered']].map(([key, label]) => <button key={key} type="button" className={statusFilter === key ? 'selected' : ''} onClick={() => { setStatusFilter(key); setPage(1) }}>{label}</button>)}</div>
        <label className="category-filter">Category<select value={typeFilter} onChange={event => { setTypeFilter(event.target.value); setPage(1) }}><option value="all">All categories</option><option value="food">Food vendors</option><option value="product">Product vendors</option></select></label>
      </div>
    </div>
    {(error || loadError) && <div className="admin-alert" role="alert">{error || 'Unable to load vendor records. Check Firestore and administrator permissions.'}</div>}
    {notice && <div className="directory-notice" role="status">{notice}</div>}
    <section className="directory-panel"><div className="directory-panel-heading"><div className="directory-count">{isLoading ? 'Loading vendors…' : `${filtered.length} ${filtered.length === 1 ? 'vendor' : 'vendors'}`}</div><button type="button" className="button-secondary" disabled={filtered.length === 0} onClick={exportCsv}>Export filtered CSV</button></div>
      <div className="table-scroll"><table className="vendor-table"><thead><tr>{([['businessName', 'BUSINESS'], ['contactName', 'CONTACT'], ['contactEmail', 'EMAIL'], ['vendorType', 'CATEGORY'], ['status', 'STATUS'], ['createdAt', 'INVITED']] as [SortKey, string][]).map(([key, label]) => <th key={key}><button type="button" onClick={() => changeSort(key)} aria-label={`Sort by ${label.toLowerCase()}`}>{label}{sortKey === key ? ascending ? ' ↑' : ' ↓' : ''}</button></th>)}<th>REGISTERED</th><th>INVITATION LINK</th><th>ACTIONS</th></tr></thead><tbody>
        {visible.map(vendor => <tr key={vendor.id}><td><Link className="vendor-name-link" href={`/admin/vendors/${vendor.id}`}>{vendor.businessName || 'Unnamed business'}</Link></td><td>{vendor.contactName || '—'}</td><td>{vendor.contactEmail || '—'}</td><td><span className="category-label">{vendor.vendorType === 'food' ? 'Food vendor' : vendor.vendorType === 'product' ? 'Product vendor' : '—'}</span></td><td><span className={`status-label ${vendor.status === 'registered' ? 'registered' : ''}`}>{vendor.status || '—'}</span></td><td>{vendor.createdAt?.toDate?.().toLocaleDateString() || '—'}</td><td>{vendor.registeredAt?.toDate?.().toLocaleDateString() || '—'}</td><td><div className="invitation-link-cell">{vendor.status === 'invited' && vendor.registrationUrl ? <><span>Active</span><button type="button" className="invitation-copy-button" aria-label={`Copy registration link for ${vendor.businessName || 'vendor'}`} title="Copy registration link" onClick={async()=>{try{await navigator.clipboard.writeText(vendor.registrationUrl!);setCopiedVendorId(vendor.id);setNotice('Registration link copied.')}catch{setNotice('Clipboard access was denied. Open the vendor profile to copy the link.')}}}>{copiedVendorId === vendor.id ? <Check size={15}/> : <Copy size={15}/>}</button></> : vendor.status === 'invited' ? <span>Link unavailable</span> : '—'}</div></td><td><div className="row-actions">{vendor.status !== 'registered' && <button type="button" className="row-icon-action" data-tooltip="Generate a new invitation link" aria-label="Generate a new invitation link" disabled={busy} onClick={() => regenerate(vendor.id)}><RefreshCw size={15}/></button>}{vendor.status === 'invited' && vendor.invitationId && <button type="button" className="row-icon-action revoke" data-tooltip="Revoke this invitation" aria-label="Revoke this invitation" disabled={busy} onClick={() => revoke(vendor.invitationId!)}><Ban size={15}/></button>}<button type="button" className="vendor-delete-icon" aria-label={`Delete ${vendor.businessName || 'vendor'}`} title="Delete vendor and all associated data" disabled={busy} onClick={() => removeVendor(vendor)}><Trash2 size={15}/></button></div></td></tr>)}
        </tbody></table></div>
      {!isLoading && filtered.length === 0 && <div className="admin-empty"><div className="empty-mark"><Store size={19} /></div><h3>{queryText || statusFilter !== 'all' || typeFilter !== 'all' ? 'No matches' : 'No vendor records'}</h3><p>{queryText || statusFilter !== 'all' || typeFilter !== 'all' ? 'Try a different search or filter.' : 'Create a vendor invitation to get started.'}</p></div>}
      {!isLoading && filtered.length > 0 && <div className="directory-pagination"><span>Page {visiblePage} of {pageCount}</span><div><button type="button" className="button-secondary" disabled={page <= 1} onClick={() => setPage(value => Math.max(1, value - 1))}>Previous</button><button type="button" className="button-secondary" disabled={page >= pageCount} onClick={() => setPage(value => Math.min(pageCount, value + 1))}>Next</button></div></div>}
    </section>
    <p className="directory-note">Invitation links are private, expire automatically, and can be used once. If a link is lost, generate a replacement; the previous link will be revoked.</p>
    {showForm && <div className="modal-backdrop" role="presentation"><section className="vendor-modal" role="dialog" aria-modal="true" aria-labelledby="vendor-modal-title"><div className="modal-heading"><div><div className="eyebrow">COMMITTEE WORKSPACE</div><h2 id="vendor-modal-title">{link ? 'Invitation link ready' : 'Invite a vendor'}</h2></div><button className="icon-button" type="button" aria-label="Close dialog" onClick={() => { setShowForm(false); setLink('') }}><X size={17} /></button></div>
      {link ? <div className="invite-success"><p>{notice || 'Share this private registration link with the invited vendor.'}</p><div className="invite-url">{link}</div><button className="button-primary" type="button" onClick={async () => { try { await navigator.clipboard.writeText(link); setNotice('Registration link copied.') } catch { setError('Clipboard access was denied. Select and copy the link manually.') } }}><Copy size={14} /> Copy registration link</button><p>Copy this private link and send it to the invited vendor using your committee email account.</p></div> : <form className="vendor-form" onSubmit={create}>
        <div className="form-field"><label htmlFor="invite-business">Business name *</label><input id="invite-business" required maxLength={120} value={newVendor.businessName} onChange={event => setNewVendor({ ...newVendor, businessName: event.target.value })} /></div>
        <div className="form-field"><label htmlFor="invite-contact">Contact person <span className="optional-label">Optional</span></label><input id="invite-contact" maxLength={100} value={newVendor.contactName} onChange={event => setNewVendor({ ...newVendor, contactName: event.target.value })} /></div>
        <div className="form-field"><label htmlFor="invite-email">Contact email <span className="optional-label">Optional</span></label><input id="invite-email" type="email" maxLength={254} value={newVendor.email} onChange={event => setNewVendor({ ...newVendor, email: event.target.value })} /></div>
        <div className="vendor-form-row"><div className="form-field"><label htmlFor="invite-phone">Phone <span className="optional-label">Optional</span></label><input id="invite-phone" type="tel" maxLength={32} value={newVendor.phone} onChange={event => setNewVendor({ ...newVendor, phone: event.target.value })} /></div><div className="form-field"><label htmlFor="invite-type">Vendor type *</label><select id="invite-type" required value={newVendor.vendorType} onChange={event => setNewVendor({ ...newVendor, vendorType: event.target.value })}><option value="food">Food vendor</option><option value="product">Product vendor</option></select></div></div>
        <div className="form-field"><label htmlFor="invite-website">Website <span className="optional-label">Optional</span></label><input id="invite-website" type="url" maxLength={300} value={newVendor.website} onChange={event => setNewVendor({ ...newVendor, website: event.target.value })} /></div><div className="form-field"><label htmlFor="invite-description">Business description <span className="optional-label">Optional</span></label><textarea id="invite-description" maxLength={1200} value={newVendor.businessDescription} onChange={event => setNewVendor({ ...newVendor, businessDescription: event.target.value })} /></div><div className="form-field"><label htmlFor="invite-offerings">Expected products / menu <span className="optional-label">Optional</span></label><textarea id="invite-offerings" maxLength={1500} value={newVendor.expectedOfferings} onChange={event => setNewVendor({ ...newVendor, expectedOfferings: event.target.value })} /></div><div className="form-field"><label htmlFor="invite-notes">Internal notes <span className="optional-label">Optional</span></label><textarea id="invite-notes" maxLength={2000} value={newVendor.committeeNotes} onChange={event => setNewVendor({ ...newVendor, committeeNotes: event.target.value })} /></div>
        {error && <div className="form-alert" role="alert">{error}</div>}
        <div className="modal-footer"><button type="button" className="button-secondary" onClick={() => setShowForm(false)}>Cancel</button><button className="button-primary" disabled={busy}>{busy ? 'Creating…' : 'Create invitation'}</button></div>
      </form>}</section></div>}
  </AdminShell>
}
