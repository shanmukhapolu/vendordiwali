'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { FormEvent, ReactNode, useEffect, useRef, useState } from 'react'
import { createUserWithEmailAndPassword, deleteUser, onAuthStateChanged, signInWithEmailAndPassword, signOut, User } from 'firebase/auth'
import { doc, getDoc, onSnapshot, serverTimestamp, setDoc } from 'firebase/firestore'
import { ArrowUpRight, LayoutDashboard, LogOut, Settings2, Store, Users } from 'lucide-react'
import { auth, db } from '@/lib/firebase'
import './admin-shell.css'

const links = [
  { href: '/admin', label: 'Dashboard', icon: LayoutDashboard },
  { href: '/admin/vendors', label: 'Vendors', icon: Store },
  { href: '/admin/approvals', label: 'Approvals', icon: Users },
  { href: '/admin/settings', label: 'Settings', icon: Settings2 },
]

function hasActiveAccess(profile: { role?: unknown; disabled?: unknown } | undefined, legacyAdmin = false) {
  return profile ? profile.role === 'admin' && profile.disabled === false : legacyAdmin
}

export function AdminShell({ children, title, subtitle, action }: { children: ReactNode; title: string; subtitle: string; action?: ReactNode }) {
  const pathname = usePathname()
  const [user, setUser] = useState<User | null>(null)
  const [checking, setChecking] = useState(true)
  const [authorized, setAuthorized] = useState(false)
  const creatingAccount = useRef(false)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let stopProfile = () => {}
    const stopAuth = onAuthStateChanged(auth, current => {
      stopProfile()
      stopProfile = () => {}
      setUser(current)
      setAuthorized(false)
      if (current && creatingAccount.current) {
        setChecking(false)
        return
      }
      if (!current) {
        setChecking(false)
        return
      }
      setChecking(true)
      current.getIdTokenResult().then(token => {
        stopProfile = onSnapshot(doc(db, 'committeeUsers', current.uid), snapshot => {
          const profile = snapshot.exists() ? snapshot.data() : undefined
          const allowed = hasActiveAccess(profile, token.claims.admin === true)
          setAuthorized(allowed)
          setChecking(false)
          if (!allowed) void signOut(auth)
        }, () => {
          setAuthorized(false)
          setChecking(false)
          void signOut(auth)
        })
      }).catch(() => {
        setAuthorized(false)
        setChecking(false)
        void signOut(auth)
      })
    })
    return () => {
      stopProfile()
      stopAuth()
    }
  }, [])

  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const credential = await signInWithEmailAndPassword(auth, email.trim(), password)
      const [profileSnapshot, token] = await Promise.all([
        getDoc(doc(db, 'committeeUsers', credential.user.uid)),
        credential.user.getIdTokenResult(),
      ])
      const profile = profileSnapshot.exists() ? profileSnapshot.data() : undefined
      if (!hasActiveAccess(profile, token.claims.admin === true)) {
        await signOut(auth)
        setError('This account is waiting for committee access to be enabled.')
        return
      }
      setUser(credential.user)
      setAuthorized(true)
    } catch {
      setError('Sign in failed. Check your email and password, then try again.')
    } finally {
      setBusy(false)
    }
  }

  async function signUp() {
    const normalizedEmail = email.trim().toLowerCase()
    if (!normalizedEmail || !password) {
      setError('Enter an email address and a password of at least 8 characters.')
      return
    }
    if (password.length < 8) {
      setError('Use a password of at least 8 characters.')
      return
    }
    creatingAccount.current = true
    setBusy(true)
    setError('')
    setNotice('')
    let account: User | undefined
    try {
      account = (await createUserWithEmailAndPassword(auth, normalizedEmail, password)).user
      await setDoc(doc(db, 'committeeUsers', account.uid), {
        uid: account.uid,
        email: account.email || normalizedEmail,
        role: 'admin',
        disabled: true,
        createdAt: serverTimestamp(),
      })
      await signOut(auth)
      setUser(null)
      setAuthorized(false)
      setPassword('')
      setNotice(`Account created. Set disabled to false on committeeUsers/${account.uid} to enable portal access.`)
    } catch {
      if (account) {
        await deleteUser(account).catch(() => undefined)
        await signOut(auth).catch(() => undefined)
      }
      setError('Could not create this account. Check the email and password, then try again.')
    } finally {
      creatingAccount.current = false
      setBusy(false)
    }
  }

  if (checking) return <div className="admin-loading" role="status">Checking access…</div>
  if (!user || !authorized) return <main className="admin-login-wrap"><form className="admin-login" onSubmit={login}>
    <Link href="/" className="brand-lockup"><span className="brand-mark"><span>✦</span></span><span className="brand-name">Carmel <b>Diwali</b></span></Link>
    <div className="eyebrow admin-login-eyebrow">COMMITTEE PORTAL</div>
    <h1>Sign in</h1>
    <p>Use your committee account to manage vendor applications.</p>
    <label htmlFor="admin-email">Email address</label>
    <input id="admin-email" type="email" autoComplete="username" required value={email} onChange={event => setEmail(event.target.value)} />
    <label htmlFor="admin-password">Password</label>
    <input id="admin-password" type="password" autoComplete="current-password" minLength={8} required value={password} onChange={event => setPassword(event.target.value)} />
    {error && <div className="form-alert" role="alert">{error}</div>}
    {notice && <div className="admin-login-notice" role="status">{notice}</div>}
    <button type="submit" className="button-primary admin-login-button" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'} <ArrowUpRight size={15} /></button>
    <button type="button" className="button-secondary admin-signup-button" disabled={busy} onClick={signUp}>{busy ? 'Please wait…' : 'Create account'}</button>
    <small>New accounts are created with admin role and disabled access. A committee administrator must enable the account before portal access is granted.</small>
  </form></main>

  return <div className="admin-frame"><aside className="admin-sidebar"><Link href="/" className="brand-lockup"><span className="brand-mark"><span>✦</span></span><span className="brand-name">Carmel <b>Diwali</b></span></Link><div className="sidebar-label">PORTAL</div><nav aria-label="Committee navigation">{links.map(({ href, label, icon: Icon }) => <Link key={href} href={href} className={`sidebar-link ${(href === '/admin' ? pathname === href : pathname === href || pathname.startsWith(`${href}/`)) ? 'active' : ''}`}><Icon size={17} />{label}</Link>)}</nav><div className="sidebar-bottom"><div className="user-chip"><span className="user-avatar">{user.email?.[0]?.toUpperCase() || 'C'}</span><span className="user-copy"><b>{user.email}</b><small>Committee admin</small></span><button aria-label="Sign out" title="Sign out" className="icon-button" onClick={() => signOut(auth)}><LogOut size={15} /></button></div><Link className="sidebar-public" href="/"><ArrowUpRight size={14} /> View public portal</Link></div></aside><main className="admin-main"><header className="admin-page-heading"><div><div className="eyebrow"><span className="eyebrow-dot" /> COMMITTEE PORTAL</div><h1>{title}</h1><p>{subtitle}</p></div>{action}</header>{children}</main></div>
}
