'use client'

import { FormEvent, ReactNode, useEffect, useState } from 'react'
import useSWR from 'swr'
import { collection, doc, getDoc, getDocs } from 'firebase/firestore'
import { getFunctions, httpsCallable } from 'firebase/functions'
import { AdminShell } from '@/components/admin-shell'
import { db } from '@/lib/firebase'
import './settings.css'

type Provision = { id: string; text: string }
type AdminUser = { uid: string; email: string; disabled: boolean }
type SettingsBundle = {
  public: Record<string, unknown>
  invitations: Record<string, unknown>
  registration: Record<string, unknown>
  contracts: Record<string, unknown>
}
type SettingsDraft = {
  festivalName: string
  eventDate: string
  eventLocation: string
  committeeEmail: string
  registrationBaseUrl: string
  foodFee: string
  productFee: string
  paymentInstructions: string
  paymentUrl: string
  defaultExpirationDays: string
  interestEnabled: boolean
  foodEnabled: boolean
  productEnabled: boolean
  opensAt: string
  closesAt: string
  contractTitle: string
  contractVersion: string
  contractText: string
  provisions: Provision[]
}

const functions = getFunctions(undefined, 'us-central1')
const readSetting = async (id: string) => {
  const snapshot = await getDoc(doc(db, 'settings', id))
  return snapshot.exists() ? snapshot.data() : {}
}
const fetchSettings = async (): Promise<SettingsBundle> => {
  const [publicSettings, invitations, registration, contracts] = await Promise.all([
    readSetting('public'), readSetting('invitations'), readSetting('registration'), readSetting('contracts'),
  ])
  return { public: publicSettings, invitations, registration, contracts }
}
const fetchCommitteeUsers = async () => {
  const result = await httpsCallable<undefined, { users: AdminUser[] }>(functions, 'listCommitteeUsers')()
  return result.data.users
}
const asText = (value: unknown) => typeof value === 'string' || typeof value === 'number' ? String(value) : ''
const toDateTimeInput = (value: unknown) => {
  if (typeof value !== 'number' || !Number.isFinite(value)) return ''
  const date = new Date(value)
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
}
const defaultDraft = (settings?: SettingsBundle): SettingsDraft => ({
  festivalName: asText(settings?.public.festivalName) || 'Carmel Diwali Festival of Lights',
  eventDate: asText(settings?.public.eventDate),
  eventLocation: asText(settings?.public.eventLocation),
  committeeEmail: asText(settings?.public.committeeEmail),
  registrationBaseUrl: asText(settings?.public.registrationBaseUrl) || 'https://vendordiwali.web.app',
  foodFee: asText(settings?.public.foodFee),
  productFee: asText(settings?.public.productFee),
  paymentInstructions: asText(settings?.public.paymentInstructions),
  paymentUrl: asText(settings?.public.paymentUrl),
  defaultExpirationDays: asText(settings?.invitations.defaultExpirationDays) || '30',
  interestEnabled: settings?.registration.interestEnabled !== false,
  foodEnabled: settings?.registration.foodEnabled !== false,
  productEnabled: settings?.registration.productEnabled !== false,
  opensAt: toDateTimeInput(settings?.registration.opensAt),
  closesAt: toDateTimeInput(settings?.registration.closesAt),
  contractTitle: asText(settings?.contracts.title),
  contractVersion: asText(settings?.contracts.version),
  contractText: asText(settings?.contracts.text),
  provisions: Array.isArray(settings?.contracts.provisions) ? settings.contracts.provisions as Provision[] : [],
})

export default function SettingsPage() {
  const { data: settings, error, isLoading, mutate } = useSWR('committee-settings', fetchSettings)
  const { data: admins = [], error: adminsError, mutate: mutateAdmins } = useSWR('committee-users', fetchCommitteeUsers)
  const [draft, setDraft] = useState<SettingsDraft>(defaultDraft())
  const [adminEmail, setAdminEmail] = useState('')
  const [busy, setBusy] = useState(false)
  const [adminBusy, setAdminBusy] = useState('')
  const [message, setMessage] = useState('')
  const [formError, setFormError] = useState('')
  const [adminMessage, setAdminMessage] = useState('')
  const [adminError, setAdminError] = useState('')

  useEffect(() => {
    if (settings) setDraft(defaultDraft(settings))
  }, [settings])

  function update<K extends keyof SettingsDraft>(key: K, value: SettingsDraft[K]) {
    setDraft(current => ({ ...current, [key]: value }))
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setMessage('')
    setFormError('')
    const payload = {
      public: {
        festivalName: draft.festivalName.trim(), eventDate: draft.eventDate.trim(), eventLocation: draft.eventLocation.trim(),
        committeeEmail: draft.committeeEmail.trim(), registrationBaseUrl: draft.registrationBaseUrl.trim(),
        foodFee: draft.foodFee === '' ? null : Number(draft.foodFee),
        productFee: draft.productFee === '' ? null : Number(draft.productFee), paymentInstructions: draft.paymentInstructions.trim(),
        paymentUrl: draft.paymentUrl.trim(),
      },
      invitations: { defaultExpirationDays: Number(draft.defaultExpirationDays) },
      registration: {
        interestEnabled: draft.interestEnabled, foodEnabled: draft.foodEnabled, productEnabled: draft.productEnabled,
        opensAt: draft.opensAt ? new Date(draft.opensAt).getTime() : null,
        closesAt: draft.closesAt ? new Date(draft.closesAt).getTime() : null,
      },
      contracts: {
        title: draft.contractTitle.trim(), version: draft.contractVersion.trim(), text: draft.contractText.trim(),
        provisions: draft.provisions.filter(provision => provision.text.trim()).map(provision => ({ ...provision, text: provision.text.trim() })),
      },
    }
    try {
      await httpsCallable<typeof payload, { saved: boolean }>(functions, 'saveSettings')(payload)
      await mutate()
      setMessage('Settings saved. Signed agreements remain attached to their original contract versions.')
    } catch (cause) {
      setFormError(cause instanceof Error ? cause.message : 'Unable to save settings. Check your administrator access and try again.')
    } finally {
      setBusy(false)
    }
  }

  async function changeAdminAccess(emailValue: string, enabled: boolean) {
    const normalizedEmail = emailValue.trim()
    if (!enabled && !window.confirm(`Remove committee access for ${normalizedEmail}?`)) return
    setAdminBusy(enabled ? 'grant' : normalizedEmail)
    setAdminMessage('')
    setAdminError('')
    try {
      await httpsCallable<{ email: string; enabled: boolean }, { email: string }>(functions, 'setCommitteeUserAccess')({ email: normalizedEmail, enabled })
      await mutateAdmins()
      setAdminMessage(`${normalizedEmail} ${enabled ? 'can now access' : 'no longer has access to'} the committee portal.`)
      if (enabled) setAdminEmail('')
    } catch (cause) {
      setAdminError(cause instanceof Error ? cause.message : 'Unable to update committee access.')
    } finally {
      setAdminBusy('')
    }
  }

  async function setAdminAccess(event: FormEvent<HTMLFormElement>, enabled: boolean) {
    event.preventDefault()
    await changeAdminAccess(adminEmail, enabled)
  }

  return <AdminShell title="Settings" subtitle="Manage festival details, registration rules, agreement versions, and committee access.">
    {error && <div className="admin-alert" role="alert">Unable to load settings. Confirm Firestore setup and administrator permissions.</div>}
    {isLoading ? <div className="admin-panel admin-empty">Loading settings…</div> : <form className="settings-form" onSubmit={save}>
      <section className="admin-panel setting-panel">
        <h2>Festival information</h2>
        <p className="settings-description">Only publish dates, location, and contact details confirmed by the committee.</p>
        <div className="settings-field-grid">
          <Field label="Festival name"><input required maxLength={150} value={draft.festivalName} onChange={event => update('festivalName', event.target.value)} /></Field>
          <Field label="Event date"><input maxLength={120} placeholder="Not announced" value={draft.eventDate} onChange={event => update('eventDate', event.target.value)} /></Field>
          <Field label="Event location"><input maxLength={200} value={draft.eventLocation} onChange={event => update('eventLocation', event.target.value)} /></Field>
          <Field label="Committee contact email"><input type="email" maxLength={254} value={draft.committeeEmail} onChange={event => update('committeeEmail', event.target.value)} /></Field>
          <Field label="Public registration website"><input type="url" required maxLength={500} value={draft.registrationBaseUrl} onChange={event => update('registrationBaseUrl', event.target.value)} /><small>Invitation links use this HTTPS origin. The current configured domain is prefilled.</small></Field>
        </div>
      </section>

      <section className="admin-panel setting-panel">
        <h2>Registration</h2>
        <div className="settings-toggles">
          <Toggle label="Accept interest applications" checked={draft.interestEnabled} onChange={value => update('interestEnabled', value)} />
          <Toggle label="Accept food vendors" checked={draft.foodEnabled} onChange={value => update('foodEnabled', value)} />
          <Toggle label="Accept product vendors" checked={draft.productEnabled} onChange={value => update('productEnabled', value)} />
        </div>
        <div className="settings-field-grid">
          <Field label="Registration opens (local time)"><input type="datetime-local" value={draft.opensAt} onChange={event => update('opensAt', event.target.value)} /></Field>
          <Field label="Registration closes (local time)"><input type="datetime-local" value={draft.closesAt} onChange={event => update('closesAt', event.target.value)} /></Field>
          <Field label="Default invitation expiry (days)"><input type="number" min="1" max="365" step="1" required value={draft.defaultExpirationDays} onChange={event => update('defaultExpirationDays', event.target.value)} /></Field>
        </div>
      </section>

      <section className="admin-panel setting-panel">
        <h2>Fees and payment</h2>
        <div className="settings-field-grid">
          <Field label="Food vendor fee"><input type="number" min="0" max="100000" step="0.01" value={draft.foodFee} onChange={event => update('foodFee', event.target.value)} /></Field>
          <Field label="Product vendor fee"><input type="number" min="0" max="100000" step="0.01" value={draft.productFee} onChange={event => update('productFee', event.target.value)} /></Field>
          <Field label="External payment URL"><input type="url" maxLength={500} placeholder="https://" value={draft.paymentUrl} onChange={event => update('paymentUrl', event.target.value)} /></Field>
          <Field label="Payment instructions"><textarea maxLength={2000} rows={3} value={draft.paymentInstructions} onChange={event => update('paymentInstructions', event.target.value)} /></Field>
        </div>
        <p className="settings-description">Vendor payment confirmation is recorded as self-attestation only. It does not verify a transaction.</p>
      </section>

      <section className="admin-panel setting-panel">
        <h2>Vendor agreement</h2>
        <p className="settings-description">Enter only committee-approved contract language. Leave these fields blank until the official agreement is ready. Changing the text requires a new version and never alters agreements already signed.</p>
        <div className="settings-field-grid">
          <Field label="Agreement title"><input maxLength={150} value={draft.contractTitle} onChange={event => update('contractTitle', event.target.value)} /></Field>
          <Field label="Version"><input maxLength={40} placeholder="Committee-supplied version" value={draft.contractVersion} onChange={event => update('contractVersion', event.target.value)} /></Field>
          <Field label="Full agreement text" wide><textarea maxLength={30000} rows={12} value={draft.contractText} onChange={event => update('contractText', event.target.value)} /></Field>
        </div>
        <div className="provision-editor">
          <div className="settings-subheading"><h3>Required initialed provisions</h3><button type="button" className="button-secondary" onClick={() => update('provisions', [...draft.provisions, { id: crypto.randomUUID(), text: '' }])}>Add provision</button></div>
          {draft.provisions.map((provision, index) => <div className="provision-editor-row" key={provision.id}>
            <label htmlFor={`provision-${provision.id}`}>Provision {index + 1}</label>
            <textarea id={`provision-${provision.id}`} maxLength={3000} rows={3} value={provision.text} onChange={event => update('provisions', draft.provisions.map(item => item.id === provision.id ? { ...item, text: event.target.value } : item))} />
            <button type="button" className="text-button danger-action" onClick={() => update('provisions', draft.provisions.filter(item => item.id !== provision.id))}>Remove</button>
          </div>)}
          {draft.provisions.length === 0 && <p className="settings-description">No individual provisions require initials.</p>}
        </div>
      </section>

      <section className="admin-panel setting-panel">
        <h2>Email delivery</h2>
        <p className="settings-description">The trusted gateway source is <code>google-apps-script.gs</code> at the project root. Deploy it as a Google Apps Script web app, set its Script Property <code>CARMEL_EMAIL_TOKEN</code>, then configure Firebase Functions secrets <code>APPS_SCRIPT_ENDPOINT</code> (the deployed <code>script.google.com/macros/s/.../exec</code> URL) and <code>APPS_SCRIPT_TOKEN</code> (the same token). Run the web app as the committee account and allow access to anyone; the shared token protects delivery. These values are never stored in Firestore. Without those secrets, automated delivery fails visibly and private invitation links remain available for manual sending.</p>
      </section>
      {formError && <div className="admin-alert" role="alert">{formError}</div>}
      {message && <div className="settings-success" role="status">{message}</div>}
      <div className="settings-save-row"><button className="button-primary" type="submit" disabled={busy}>{busy ? 'Saving settings…' : 'Save settings'}</button></div>
    </form>}

    <section className="admin-panel setting-panel committee-users-panel">
      <h2>Committee users</h2>
      <p className="settings-description">Grant portal access to an existing Firebase Authentication account. Access changes take effect after that person refreshes their ID token or signs in again.</p>
      {adminsError && <div className="admin-alert" role="alert">Unable to load committee users. Confirm that the deployed listCommitteeUsers function is available.</div>}
      {adminMessage && <div className="settings-success" role="status">{adminMessage}</div>}
      {adminError && <div className="admin-alert" role="alert">{adminError}</div>}
      <form className="committee-user-form" onSubmit={event => setAdminAccess(event, true)}>
        <Field label="Firebase account email"><input type="email" required maxLength={254} value={adminEmail} onChange={event => setAdminEmail(event.target.value)} /></Field>
        <button className="button-primary" type="submit" disabled={adminBusy !== ''}>{adminBusy === 'grant' ? 'Updating…' : 'Grant committee access'}</button>
      </form>
      <div className="committee-user-list">
        {admins.map(user => <div className="committee-user-row" key={user.uid}><span>{user.email}{user.disabled && <small> · Disabled in Firebase Authentication</small>}</span><button type="button" className="text-button danger-action" disabled={adminBusy !== '' || user.disabled} onClick={() => changeAdminAccess(user.email, false)}>Remove access</button></div>)}
        {admins.length === 0 && !adminsError && <p className="settings-description">No committee administrators were returned.</p>}
      </div>
    </section>
  </AdminShell>
}

function Field({ label, children, wide = false }: { label: string; children: ReactNode; wide?: boolean }) {
  return <label className={`form-field settings-field${wide ? ' full' : ''}`}><span>{label}</span>{children}</label>
}

function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (value: boolean) => void }) {
  return <label className="settings-toggle"><input type="checkbox" checked={checked} onChange={event => onChange(event.target.checked)} /><span>{label}</span></label>
}
