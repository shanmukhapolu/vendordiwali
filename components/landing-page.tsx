'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import { doc, getDoc } from 'firebase/firestore'
import { ArrowRight, ArrowUpRight, CalendarDays, CheckCircle2, Flower2, MapPin, ShoppingBag, Sparkles, Store, Utensils } from 'lucide-react'
import { db } from '@/lib/firebase'

type PublicDetails = { festivalName?: string; eventDate?: string; eventLocation?: string }

export function LandingPage() {
  const [details, setDetails] = useState<PublicDetails>({})

  useEffect(() => {
    getDoc(doc(db, 'settings', 'public'))
      .then(snapshot => { if (snapshot.exists()) setDetails(snapshot.data() as PublicDetails) })
      .catch(() => undefined)
  }, [])

  return (
    <main className="public-page">
      <header className="public-nav">
        <div className="public-shell nav-inner">
          <Link href="/" className="brand-lockup" aria-label="Carmel Diwali home">
            <span className="brand-mark"><Sparkles size={17} /></span>
            <span className="brand-name">Carmel <b>Diwali</b></span>
          </Link>
          <nav className="public-nav-links" aria-label="Main navigation">
            <a href="#vendors">Vendor categories</a>
            <a href="#process">How it works</a>
            <Link className="nav-admin" href="/admin">Committee portal <ArrowUpRight size={14} /></Link>
          </nav>
        </div>
      </header>

      <section className="public-shell hero-section">
        <div className="hero-copy">
          <div className="eyebrow"><span className="eyebrow-dot" /> VENDOR PARTICIPATION · CARMEL DIWALI</div>
          <h1>Bring something <em>special</em> to the celebration.</h1>
          <p className="hero-description">Share your food, craft, or products with the Carmel Diwali community. We welcome vendors who help make the Festival of Lights memorable.</p>
          <div className="hero-actions">
            <Link href="/interest" className="button-primary">Express interest <ArrowRight size={16} /></Link>
            <a href="#vendors" className="text-link">Explore vendor categories <ArrowRight size={14} /></a>
          </div>
          <div className="hero-note"><CheckCircle2 size={15} /> Interest applications are reviewed by the festival committee.</div>
        </div>
        <div className="hero-art" aria-label="Abstract Diwali-inspired illustration">
          <span className="art-caption">A FESTIVAL OF LIGHTS</span>
          <div className="art-orbit orbit-one" />
          <div className="art-orbit orbit-two" />
          <div className="art-sun"><span /></div>
          <div className="art-diya">
            <span className="diya-flame" />
            <span className="diya-bowl" />
            <span className="diya-base" />
          </div>
          <Flower2 className="art-flower" size={35} strokeWidth={1.1} />
          <Sparkles className="art-spark spark-a" size={19} />
          <Sparkles className="art-spark spark-b" size={13} />
          <span className="art-dot dot-a" /><span className="art-dot dot-b" /><span className="art-dot dot-c" />
          <div className="art-foot"><span>FOOD</span><i /><span>CRAFT</span><i /><span>COMMUNITY</span></div>
        </div>
      </section>

      {(details.eventDate || details.eventLocation) && (
        <section className="public-shell event-strip" aria-label="Festival details">
          {details.eventDate && <div><span className="strip-icon"><CalendarDays size={17} /></span><span><small>FESTIVAL DATE</small><strong>{details.eventDate}</strong></span></div>}
          {details.eventLocation && <div><span className="strip-icon orange"><MapPin size={17} /></span><span><small>LOCATION</small><strong>{details.eventLocation}</strong></span></div>}
          <p>{details.festivalName || 'Carmel Diwali Festival of Lights'}</p>
        </section>
      )}

      <section className="public-shell vendor-types" id="vendors">
        <div className="section-heading">
          <div><div className="eyebrow">WHO CAN PARTICIPATE</div><h2>Two ways to be part of it.</h2></div>
          <p>Whether you cook, create, or curate, tell us what you would bring to the festival.</p>
        </div>
        <div className="type-grid">
          <article className="type-panel">
            <div className="type-icon"><Utensils size={20} /></div>
            <span className="type-label">01 <span>FOOD</span></span>
            <h3>Food vendors</h3>
            <p>Restaurants, caterers, home-based food businesses, dessert makers, and beverage vendors.</p>
            <Link href="/interest?type=food">Express food vendor interest <ArrowRight size={14} /></Link>
          </article>
          <article className="type-panel">
            <div className="type-icon orange-icon"><ShoppingBag size={20} /></div>
            <span className="type-label">02 <span>PRODUCTS</span></span>
            <h3>Product vendors</h3>
            <p>Artists, makers, boutiques, craft businesses, and vendors with products to share.</p>
            <Link href="/interest?type=product">Express product vendor interest <ArrowRight size={14} /></Link>
          </article>
        </div>
      </section>

      <section className="process-section" id="process">
        <div className="process-intro">
          <div className="eyebrow">THE PROCESS</div>
          <h2>Clear steps.<br />One bright day.</h2>
          <p>Start with a short introduction. If selected, the committee will send a private registration invitation with the remaining details.</p>
          <Link href="/interest" className="inline-cta">Start an interest application <ArrowRight size={14} /></Link>
        </div>
        <div className="process-list">
          <div className="process-item"><span className="process-number">1</span><div><h3>Tell us about your business</h3><p>Share your contact details, vendor category, and what you plan to offer.</p></div><Store className="process-check" size={17} /></div>
          <div className="process-item"><span className="process-number">2</span><div><h3>Committee review</h3><p>The committee reviews interest applications and follows up with selected vendors.</p></div><CheckCircle2 className="process-check" size={17} /></div>
          <div className="process-item"><span className="process-number">3</span><div><h3>Complete your registration</h3><p>Invited vendors receive a secure link to submit details, review the agreement, and finish registration.</p></div><ArrowRight className="process-check" size={17} /></div>
        </div>
      </section>

      <footer className="public-shell public-footer">
        <Link href="/" className="brand-lockup"><span className="brand-mark"><Sparkles size={15} /></span><span className="brand-name">Carmel <b>Diwali</b></span></Link>
        <p>Made for the people who make the celebration.</p>
        <Link href="/admin">Committee sign in <ArrowUpRight size={13} /></Link>
      </footer>
    </main>
  )
}
