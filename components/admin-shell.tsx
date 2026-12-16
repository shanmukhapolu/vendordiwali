'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { FormEvent, ReactNode, useEffect, useState } from 'react'
import { onAuthStateChanged, signInWithEmailAndPassword, signOut, User } from 'firebase/auth'
import { ArrowUpRight, Check, Flower2, LayoutDashboard, LogOut, Mail, Settings2, Store, Users } from 'lucide-react'
import { auth } from '@/lib/firebase'

const links = [
  { href: '/admin', label: 'Dashboard', icon: LayoutDashboard },
  { href: '/admin/vendors', label: 'Vendors', icon: Store },
  { href: '/admin/approvals', label: 'Approvals', icon: Users },
  { href: '/admin/settings', label: 'Settings', icon: Settings2 },
]

export function AdminShell({ children, title, subtitle, action }: { children: ReactNode; title: string; subtitle: string; action?: ReactNode }) {
  const pathname = usePathname()
  const [user, setUser] = useState<User | null>(null)
  const [checking, setChecking] = useState(true)
  const [authorized, setAuthorized] = useState(false)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => onAuthStateChanged(auth, async current => {
    setUser(current)
    setAuthorized(false)
    if (current) {
      try { const token = await current.getIdTokenResult(); setAuthorized(token.claims.admin === true) }
      catch { setAuthorized(false) }
    }
    setChecking(false)
  }), [])

  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError('')
    try {
      const credential = await signInWithEmailAndPassword(auth, email.trim(), password)
      const token = await credential.user.getIdTokenResult(true)
      if (token.claims.admin !== true) { await signOut(auth); setError('This account does not have committee administrator access.') }
    } catch { setError('Sign in failed. Check your email and password, then try again.') }
    finally { setBusy(false) }
  }

  if (checking) return <div className="admin-loading" role="status">Checking committee access…</div>
  if (!user || !authorized) return <main className="admin-login-wrap"><form className="admin-login" onSubmit={login}><Link href="/" className="brand-lockup"><span className="brand-mark"><Flower2 size={18}/></span><span className="brand-name">Carmel <b>Diwali</b></span></Link><div className="eyebrow" style={{marginTop:36}}>COMMITTEE PORTAL</div><h1>Welcome back.</h1><p>Sign in with your committee account to manage festival vendors.</p><label htmlFor="admin-email">Email address</label><input id="admin-email" type="email" autoComplete="username" required value={email} onChange={e=>setEmail(e.target.value)}/><label htmlFor="admin-password">Password</label><input id="admin-password" type="password" autoComplete="current-password" required value={password} onChange={e=>setPassword(e.target.value)}/>{error && <div className="form-alert" role="alert">{error}</div>}<button className="button-primary admin-login-button" disabled={busy}>{busy?'Signing in…':'Sign in'} <ArrowUpRight size={15}/></button><small>Administrator access is controlled by Firebase Authentication claims.</small></form></main>

  return <div className="admin-frame"><aside className="admin-sidebar"><Link href="/" className="brand-lockup"><span className="brand-mark"><Flower2 size={18}/></span><span className="brand-name">Carmel <b>Diwali</b></span></Link><div className="sidebar-label">WORKSPACE</div><nav aria-label="Committee navigation">{links.map(({href,label,icon:Icon})=><Link key={href} href={href} className={`sidebar-link ${pathname===href?'active':''}`}><Icon size={17}/>{label}{label==='Approvals'&&<span className="sidebar-dot"/>}</Link>)}</nav><div className="sidebar-bottom"><div className="user-chip"><span className="user-avatar">{user.email?.[0]?.toUpperCase()||'C'}</span><span className="user-copy"><b>{user.email}</b><small>Committee admin</small></span><button aria-label="Sign out" title="Sign out" className="icon-button" onClick={()=>signOut(auth)}><LogOut size={15}/></button></div><Link className="sidebar-public" href="/"><ArrowUpRight size={14}/> View public portal</Link></div></aside><main className="admin-main"><header className="admin-page-heading"><div><div className="eyebrow"><span className="eyebrow-dot"/> CARMEL DIWALI · COMMITTEE</div><h1>{title}</h1><p>{subtitle}</p></div>{action}</header>{children}</main></div>
}
