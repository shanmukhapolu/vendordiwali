'use client'

import Link from 'next/link'
import { FormEvent, useEffect, useRef, useState } from 'react'
import { doc, getDoc } from 'firebase/firestore'
import { getFunctions, httpsCallable } from 'firebase/functions'
import useSWR from 'swr'
import { db } from '@/lib/firebase'

type PublicSettings = { festivalName?: string; committeeEmail?: string; interestEnabled?: boolean; foodEnabled?: boolean; productEnabled?: boolean; opensAt?: number; closesAt?: number }
const functions = getFunctions(undefined, 'us-central1')
const fetchIntakeSettings = async () => {
  const [publicSnapshot, registrationSnapshot] = await Promise.all([
    getDoc(doc(db, 'settings', 'public')),
    getDoc(doc(db, 'settings', 'registration')),
  ])
  return {
    public: publicSnapshot.exists() ? publicSnapshot.data() as PublicSettings : {},
    registration: registrationSnapshot.exists() ? registrationSnapshot.data() as PublicSettings : {},
  }
}

export function InterestForm() {
  const { data: intakeSettings, error: settingsError, isLoading: checkingAvailability } = useSWR('public-intake-settings', fetchIntakeSettings, { revalidateOnFocus: false })
  const [vendorType, setVendorType] = useState('')
  const [busy, setBusy] = useState(false)
  const submitting = useRef(false)
  const submissionId = useRef('')
  useEffect(() => {
    const requestedType = new URLSearchParams(window.location.search).get('type')
    if (requestedType === 'food' || requestedType === 'product') setVendorType(requestedType)
  }, [])
  const [sent, setSent] = useState(false)
  const [error, setError] = useState('')
  const registrationSettings = intakeSettings?.registration || {}
  const foodEnabled = registrationSettings.foodEnabled !== false
  const productEnabled = registrationSettings.productEnabled !== false
  const now = Date.now()
  const acceptingApplications = registrationSettings.interestEnabled !== false
    && !(typeof registrationSettings.opensAt === 'number' && now < registrationSettings.opensAt)
    && !(typeof registrationSettings.closesAt === 'number' && now > registrationSettings.closesAt)
    && (foodEnabled || productEnabled)

  useEffect(() => {
    if (vendorType === 'food' && !foodEnabled) setVendorType(productEnabled ? 'product' : '')
    if (vendorType === 'product' && !productEnabled) setVendorType(foodEnabled ? 'food' : '')
  }, [foodEnabled, productEnabled, vendorType])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (checkingAvailability || !acceptingApplications) return
    if (submitting.current) return
    submitting.current = true
    const form = new FormData(event.currentTarget)
    const values = Object.fromEntries(form.entries())
    setBusy(true)
    setError('')
    try {
      if (!submissionId.current) submissionId.current = crypto.randomUUID()
      await httpsCallable(functions, 'submitInterest')({
        requestId: submissionId.current,
        businessName: String(values.businessName).trim(),
        contactName: String(values.contactName).trim(),
        email: String(values.email).trim().toLowerCase(),
        phone: String(values.phone).trim(),
        website: String(values.website).trim(),
        vendorType: String(values.vendorType),
        description: String(values.description).trim(),
        offerings: String(values.offerings).trim(),
        comments: String(values.comments).trim(),
      })
      setSent(true)
      window.scrollTo({ top: 0, behavior: 'smooth' })
    } catch {
      submitting.current = false
      setError('We couldn’t submit your application. Please try again, or contact the committee for help.')
    } finally {
      setBusy(false)
    }
  }

  return <main className="interest-page"><div className="interest-wrap">
    <div className="interest-top"><Link href="/" className="brand-lockup"><span className="brand-name">Carmel <b>Diwali</b></span></Link><Link href="/admin" className="back-home">Committee sign in</Link></div>
    <section className="interest-card">
      {sent ? <div className="form-success"><div className="eyebrow">APPLICATION RECEIVED</div><h1>Thank you for introducing yourself.</h1><p className="interest-lead">Your interest has been sent to the Carmel Diwali committee for review. This isn’t a registration invitation; the committee will follow up with you directly.</p></div> : !acceptingApplications ? <div className="form-success"><div className="eyebrow">VENDOR INTEREST</div><h1>Applications are not open.</h1><p className="interest-lead">The committee is not accepting vendor interest applications right now. Please check back later or contact the committee{intakeSettings?.public.committeeEmail ? <> at <a href={`mailto:${intakeSettings.public.committeeEmail}`}>{intakeSettings.public.committeeEmail}</a></> : ''}.</p></div> : <>
        <div className="eyebrow"><span className="eyebrow-dot"/> {intakeSettings?.public.festivalName || 'CARMEL DIWALI FESTIVAL OF LIGHTS'}</div><h1>Vendor interest form</h1><p className="interest-lead">Tell the committee about your food or product business. This form is an introduction, not a registration or invitation.</p>{settingsError && <div className="form-alert" role="alert">Could not load current committee availability. Default categories are shown; the trusted server still validates every submission.</div>}
        <form className="interest-form" onSubmit={submit}>
          <div className="form-field"><label htmlFor="businessName">Business name *</label><input id="businessName" name="businessName" required maxLength={120} autoComplete="organization" /></div>
          <div className="form-field"><label htmlFor="contactName">Contact person *</label><input id="contactName" name="contactName" required maxLength={100} autoComplete="name" /></div>
          <div className="form-field"><label htmlFor="email">Email address *</label><input id="email" name="email" type="email" required maxLength={254} autoComplete="email" /></div>
          <div className="form-field"><label htmlFor="phone">Phone number</label><input id="phone" name="phone" type="tel" maxLength={32} autoComplete="tel" /></div>
          <div className="form-field"><label htmlFor="website">Website or social link</label><input id="website" name="website" type="url" maxLength={300} placeholder="https://" /></div>
          <div className="form-field"><label htmlFor="vendorType">Vendor category *</label><select id="vendorType" name="vendorType" required value={vendorType} onChange={e=>setVendorType(e.target.value)}><option value="" disabled>Select a category</option>{foodEnabled && <option value="food">Food vendor</option>}{productEnabled && <option value="product">Product vendor</option>}</select></div>
          <div className="form-field full"><label htmlFor="description">Tell us about your business *</label><textarea id="description" name="description" required minLength={15} maxLength={1500} placeholder="What do you make, serve, or do?"/><span className="form-help">A short introduction (15–1,500 characters).</span></div>
          <div className="form-field full"><label htmlFor="offerings">{vendorType === 'food' ? 'What food and beverages would you offer? *' : vendorType === 'product' ? 'What products would you offer? *' : 'What would you like to offer at the festival? *'}</label><textarea id="offerings" name="offerings" required minLength={5} maxLength={1500} placeholder={vendorType === 'food' ? 'Share an early idea of your menu and beverages.' : vendorType === 'product' ? 'Describe the products you make or sell.' : 'Choose a category, then describe your expected offerings.'}/></div>
          <div className="form-field full"><label htmlFor="comments">Anything else the committee should know?</label><textarea id="comments" name="comments" maxLength={1000}/></div>
          {error && <div className="form-alert" role="alert">{error}</div>}
          <div className="interest-submit"><button className="button-primary" type="submit" disabled={busy || checkingAvailability || !acceptingApplications}>{busy ? 'Sending…' : checkingAvailability ? 'Checking availability…' : 'Send application'}</button><small>The committee will review your application and follow up by email.</small></div>
        </form>
      </>}
    </section>
  </div></main>
}
