'use client'

import Link from 'next/link'
import { FormEvent, useEffect, useState } from 'react'
import { addDoc, collection, serverTimestamp } from 'firebase/firestore'
import { ArrowLeft, Check, Flower2 } from 'lucide-react'
import { db } from '@/lib/firebase'

export default function InterestPage() {
  const [vendorType, setVendorType] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    const requestedType = new URLSearchParams(window.location.search).get('type')
    if (requestedType === 'food' || requestedType === 'product') setVendorType(requestedType)
  }, [])
  const [sent, setSent] = useState(false)
  const [error, setError] = useState('')

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const values = Object.fromEntries(form.entries())
    setBusy(true)
    setError('')
    try {
      await addDoc(collection(db, 'applications'), {
        businessName: String(values.businessName).trim(),
        contactName: String(values.contactName).trim(),
        email: String(values.email).trim().toLowerCase(),
        phone: String(values.phone).trim(),
        website: String(values.website).trim(),
        vendorType: String(values.vendorType),
        description: String(values.description).trim(),
        offerings: String(values.offerings).trim(),
        comments: String(values.comments).trim(),
        status: 'pending',
        createdAt: serverTimestamp(),
      })
      setSent(true)
      window.scrollTo({ top: 0, behavior: 'smooth' })
    } catch {
      setError('We couldn’t submit your application. Please try again, or contact the committee for help.')
    } finally {
      setBusy(false)
    }
  }

  return <main className="interest-page"><div className="interest-wrap">
    <div className="interest-top"><Link href="/" className="brand-lockup"><span className="brand-mark"><Flower2 size={18}/></span><span className="brand-name">Carmel <b>Diwali</b></span></Link><Link href="/" className="back-home"><ArrowLeft size={14}/> Back to festival</Link></div>
    <section className="interest-card">
      {sent ? <div className="form-success"><span className="form-success-icon"><Check size={22}/></span><div className="eyebrow" style={{marginTop:22}}>APPLICATION RECEIVED</div><h1>Thank you for introducing yourself.</h1><p className="interest-lead">Your interest has been sent to the Carmel Diwali committee for review. This isn’t a registration invitation; the committee will follow up with you directly.</p><Link className="button-primary" href="/">Return to the festival</Link></div> : <>
        <div className="eyebrow"><span className="eyebrow-dot"/> VENDOR INTEREST</div><h1>Tell us what you bring.</h1><p className="interest-lead">A few details help the committee get to know your business. All fields marked required need to be completed.</p>
        <form className="interest-form" onSubmit={submit}>
          <div className="form-field"><label htmlFor="businessName">Business name *</label><input id="businessName" name="businessName" required maxLength={120} autoComplete="organization" /></div>
          <div className="form-field"><label htmlFor="contactName">Contact person *</label><input id="contactName" name="contactName" required maxLength={100} autoComplete="name" /></div>
          <div className="form-field"><label htmlFor="email">Email address *</label><input id="email" name="email" type="email" required maxLength={254} autoComplete="email" /></div>
          <div className="form-field"><label htmlFor="phone">Phone number</label><input id="phone" name="phone" type="tel" maxLength={32} autoComplete="tel" /></div>
          <div className="form-field"><label htmlFor="website">Website or social link</label><input id="website" name="website" type="url" maxLength={300} placeholder="https://" /></div>
          <div className="form-field"><label htmlFor="vendorType">Vendor category *</label><select id="vendorType" name="vendorType" required value={vendorType} onChange={e=>setVendorType(e.target.value)}><option value="" disabled>Select a category</option><option value="food">Food vendor</option><option value="product">Product vendor</option></select></div>
          <div className="form-field full"><label htmlFor="description">Tell us about your business *</label><textarea id="description" name="description" required minLength={15} maxLength={1500} placeholder="What do you make, serve, or do?"/><span className="form-help">A short introduction (15–1,500 characters).</span></div>
          <div className="form-field full"><label htmlFor="offerings">What would you like to offer at the festival? *</label><textarea id="offerings" name="offerings" required minLength={5} maxLength={1500} placeholder="Food vendors: share an early idea of your menu. Product vendors: describe your products."/></div>
          <div className="form-field full"><label htmlFor="comments">Anything else the committee should know?</label><textarea id="comments" name="comments" maxLength={1000}/></div>
          {error && <div className="form-alert" role="alert">{error}</div>}
          <div className="interest-submit"><button className="button-primary" type="submit" disabled={busy}>{busy ? 'Sending…' : 'Send application'} <Check size={15}/></button><small>The committee will review your application and follow up by email.</small></div>
        </form>
      </>}
    </section>
  </div></main>
}
