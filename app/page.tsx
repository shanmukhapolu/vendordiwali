'use client'

import Link from 'next/link'
import { ArrowDown, ArrowRight, ArrowUpRight, Check, Clock3, CookingPot, Flower2, MapPin, Package, Sparkles } from 'lucide-react'

export default function HomePage() {
  return (
    <main className="public-shell">
      <header className="public-nav">
        <Link href="/" className="brand-lockup" aria-label="Carmel Diwali home">
          <span className="brand-mark"><Flower2 size={19} strokeWidth={1.8} /></span>
          <span className="brand-name">Carmel <b>Diwali</b></span>
        </Link>
        <nav className="public-nav-links" aria-label="Main navigation">
          <a href="#vendors">For vendors</a><a href="#process">How it works</a>
          <Link className="nav-admin" href="/admin">Committee sign in <ArrowUpRight size={15} /></Link>
        </nav>
      </header>

      <section className="hero-section">
        <div className="hero-copy">
          <div className="eyebrow"><span className="eyebrow-dot" /> VENDOR REGISTRATION</div>
          <h1>Bring your craft<br />to the <em>festival of lights.</em></h1>
          <p className="hero-description">Join the Carmel Diwali community as a food or product vendor. Share what you make, meet your neighbors, and be part of a celebration rooted in light and togetherness.</p>
          <div className="hero-actions"><Link className="button-primary" href="/interest">Express interest <ArrowRight size={16} /></Link><a className="text-link" href="#process">Explore the process <ArrowDown size={15} /></a></div>
          <div className="hero-note"><Clock3 size={15} /> Registration details are shared by the committee</div>
        </div>
        <div className="hero-art" aria-label="Illustration of festival lamps">
          <div className="art-caption">A COMMUNITY IN CELEBRATION</div>
          <div className="lamp-scene"><div className="lamp-glow"/><div className="lamp-flame"/><div className="lamp-bowl"><span /></div><div className="lamp-base"/></div>
          <span className="art-spark spark-one">✳</span><span className="art-spark spark-two">✦</span><span className="art-spark spark-three">✳</span>
          <div className="art-foot"><span>LIGHT</span><span className="art-foot-line"/><span>COMMUNITY</span></div>
        </div>
      </section>

      <section className="event-strip" aria-label="Event information">
        <div><span className="strip-icon"><MapPin size={17}/></span><span><small>LOCATION</small><strong>Details to be announced</strong></span></div>
        <div><span className="strip-icon orange"><Clock3 size={17}/></span><span><small>DATE & TIME</small><strong>Coming soon</strong></span></div>
        <p>Event information will be updated by the committee.</p>
      </section>

      <section id="vendors" className="vendor-types">
        <div className="section-heading"><div><div className="eyebrow">FIND YOUR PLACE</div><h2>Two ways to be part<br className="desktop-break"/> part of the celebration.</h2></div><p>Whether you serve something delicious or make something wonderful, there’s a place for your work here.</p></div>
        <div className="type-grid">
          <article className="type-panel food-panel"><div className="type-icon"><CookingPot size={20}/></div><div className="type-label">01 <span>FOOD & DRINK</span></div><h3>Food vendors</h3><p>Share the flavors, recipes, and traditions that bring people together around a table.</p><Link href="/interest?type=food" aria-label="Express interest as a food vendor">I’m a food vendor <ArrowRight size={16}/></Link></article>
          <article className="type-panel product-panel"><div className="type-icon orange-icon"><Package size={20}/></div><div className="type-label">02 <span>MADE & FOUND</span></div><h3>Product vendors</h3><p>Showcase your goods, handmade pieces, and the ideas you’ve put your heart into.</p><Link href="/interest?type=product" aria-label="Express interest as a product vendor">I’m a product vendor <ArrowRight size={16}/></Link></article>
        </div>
      </section>

      <section id="process" className="process-section"><div className="process-intro"><div className="eyebrow">A SIMPLE START</div><h2>From first hello<br/>to festival day.</h2><p>Expressing interest is just the beginning. The committee will guide you through each next step.</p><Link href="/interest" className="inline-cta">Start with an introduction <ArrowRight size={16}/></Link></div><div className="process-list"><div className="process-item"><div className="process-number">1</div><div><h3>Tell us about your business</h3><p>Share a few details about what you do and what you’d bring to the festival.</p></div><Check className="process-check" size={17}/></div><div className="process-item"><div className="process-number">2</div><div><h3>Hear back from the committee</h3><p>Our team reviews every application and follows up with selected vendors.</p></div><Check className="process-check" size={17}/></div><div className="process-item"><div className="process-number">3</div><div><h3>Complete your registration</h3><p>Invited vendors receive a private link to complete their registration.</p></div><Check className="process-check" size={17}/></div></div></section>

      <footer className="public-footer"><Link href="/" className="brand-lockup"><span className="brand-mark"><Flower2 size={17}/></span><span className="brand-name">Carmel <b>Diwali</b></span></Link><p>Festival of Lights · Vendor Portal</p><a href="mailto:committee@carmeldiwali.org">Questions? Contact the committee <ArrowUpRight size={14}/></a></footer>
    </main>
  )
}
