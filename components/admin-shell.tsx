'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { FormEvent, ReactNode, useEffect, useRef, useState } from 'react'
import { createUserWithEmailAndPassword, onAuthStateChanged, sendEmailVerification, signInWithEmailAndPassword, signOut, User } from 'firebase/auth'
import { getFunctions, httpsCallable } from 'firebase/functions'
import { ArrowUpRight, Check, Flower2, LayoutDashboard, LogOut, Mail, Settings2, Store, Users } from 'lucide-react'
import { auth } from '@/lib/firebase'
import './admin-shell.css'

const functions = getFunctions(undefined, 'us-central1')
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
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const bootstrapping = useRef(false)

  useEffect(() => onAuthStateChanged(auth, async current => {
    setUser(current)
    setAuthorized(false)
    if (current && !bootstrapping.current) {
      try { const token = await current.getIdTokenResult(); setAuthorized(token.claims.admin === true) }
      catch { setAuthorized(false) }
    }
    setChecking(false)
  }), [])

  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(''); setNotice('')
    try {
      const credential = await signInWithEmailAndPassword(auth, email.trim(), password)
      const token = await credential.user.getIdTokenResult(true)
      if (token.claims.admin !== true) { await signOut(auth); setError('This account does not have committee administrator access.') }
    } catch { setError('Sign in failed. Check your email and password, then try again.') }
    finally { setBusy(false) }
  }

  async function createFirstAdminAccount() {
    if (!email.trim() || !password) { setError('Enter the initial administrator email and a password of at least 8 characters first.'); return }
    if (password.length < 8) { setError('Use a password of at least 8 characters.'); return }
    bootstrapping.current = true
    setBusy(true)
    setError('')
    setNotice('')
    try {
      let account: User
      try {
        account = (await createUserWithEmailAndPassword(auth, email.trim().toLowerCase(), password)).user
      } catch (cause) {
        if (!(cause && typeof cause === 'object' && 'code' in cause && cause.code === 'auth/email-already-in-use')) throw cause
        account = (await signInWithEmailAndPassword(auth, email.trim().toLowerCase(), password)).user
      }
      setUser(account)
      setChecking(false)
      if (account.emailVerified) {
        setNotice('This account is already verified. Choose Set up first committee admin to continue.')
      } else {
        await sendEmailVerification(account)
        setNotice('Verification email sent. Verify the account, return here, then choose Set up first committee admin.')
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not create or verify the initial administrator account.')
    } finally {
      bootstrapping.current = false
      setBusy(false)
    }
  }

  async function bootstrapFirstAdmin() {
    if (!email.trim() || !password) { setError('Enter the initial administrator email and password first.'); return }
    bootstrapping.current = true
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const credential = await signInWithEmailAndPassword(auth, email.trim(), password)
      await httpsCallable(functions, 'bootstrapFirstCommitteeAdmin')({})
      await credential.user.getIdToken(true)
      const token = await credential.user.getIdTokenResult()
      setUser(credential.user)
      setAuthorized(token.claims.admin === true)
      setChecking(false)
      if (token.claims.admin !== true) throw new Error('Initial administrator setup did not grant committee access.')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to bootstrap the first administrator. Verify the email and one-time Firebase secret setup.')
    } finally {
      bootstrapping.current = false
      setBusy(false)
    }
  }

  if (checking) return <div className="admin-loading" role="status">Checking committee access…</div>
  if (!user || !authorized) return <main className="admin-login-wrap"><form className="admin-login" onSubmit={login}><Link href="/" className="brand-lockup"><span className="brand-mark"><Flower2 size={18}/></span><span className="brand-name">Carmel <b>Diwali</b></span></Link><div className="eyebrow" style={{marginTop:36}}>COMMITTEE PORTAL</div><h1>Welcome back.</h1><p>Sign in with your committee account to manage festival vendors.</p><label htmlFor="admin-email">Email address</label><input id="admin-email" type="email" autoComplete="username" required value={email} onChange={e=>setEmail(e.target.value)}/><label htmlFor="admin-password">Password</label><input id="admin-password" type="password" autoComplete="current-password" required value={password} onChange={e=>setPassword(e.target.value)}/>{error && <div className="form-alert" role="alert">{error}</div>}{notice && <div className="admin-login-notice" role="status">{notice}</div>}<button type="submit" className="button-primary admin-login-button" disabled={busy}>{busy?'Signing in…':'Sign in'} <ArrowUpRight size={15}/></button><button type="button" className="button-secondary admin-bootstrap-button" disabled={busy} onClick={createFirstAdminAccount}>{busy?'Preparing account…':'Create first admin account'}</button><button type="button" className="button-secondary admin-bootstrap-button" disabled={busy} onClick={bootstrapFirstAdmin}>{busy?'Setting up…':'Set up first committee admin'}</button><small>First setup is one-time: create the account, verify its email, then use the account matching Firebase Functions secret BOOTSTRAP_ADMIN_EMAIL. Later committee users are managed in Settings.</small></form></main>

  return <div className="admin-frame"><aside className="admin-sidebar"><Link href="/" className="brand-lockup"><span className="brand-mark"><Flower2 size={18}/></span><span className="brand-name">Carmel <b>Diwali</b></span></Link><div className="sidebar-label">WORKSPACE</div><nav aria-label="Committee navigation">{links.map(({href,label,icon:Icon})=><Link key={href} href={href} className={`sidebar-link ${pathname===href?'active':''}`}><Icon size={17}/>{label}{label==='Approvals'&&<span className="sidebar-dot"/>}</Link>)}</nav><div className="sidebar-bottom"><div className="user-chip"><span className="user-avatar">{user.email?.[0]?.toUpperCase()||'C'}</span><span className="user-copy"><b>{user.email}</b><small>Committee admin</small></span><button aria-label="Sign out" title="Sign out" className="icon-button" onClick={()=>signOut(auth)}><LogOut size={15}/></button></div><Link className="sidebar-public" href="/"><ArrowUpRight size={14}/> View public portal</Link></div></aside><main className="admin-main"><header className="admin-page-heading"><div><div className="eyebrow"><span className="eyebrow-dot"/> CARMEL DIWALI · COMMITTEE</div><h1>{title}</h1><p>{subtitle}</p></div>{action}</header>{children}</main></div>
}
