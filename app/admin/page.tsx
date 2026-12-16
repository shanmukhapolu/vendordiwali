'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import { collection, getDocs } from 'firebase/firestore'
import { ArrowRight, ClipboardList, Plus, Store, UserRoundCheck, Users } from 'lucide-react'
import { AdminShell } from '@/components/admin-shell'
import { db } from '@/lib/firebase'

type Vendor = { id:string; businessName?:string; vendorType?:string; status?:string; contactName?:string; createdAt?:{toDate?:()=>Date} }

export default function AdminPage() {
  const [vendors,setVendors]=useState<Vendor[]>([])
  const [applications,setApplications]=useState(0)
  const [error,setError]=useState('')
  const [loading,setLoading]=useState(true)
  useEffect(()=>{ let live=true; Promise.all([getDocs(collection(db,'vendors')),getDocs(collection(db,'applications'))]).then(([vendorSnap,appSnap])=>{if(live){setVendors(vendorSnap.docs.map(d=>({id:d.id,...d.data()} as Vendor)));setApplications(appSnap.docs.filter(d=>d.data().status==='pending').length)}}).catch(()=>{if(live)setError('Could not load committee data. Confirm that Firestore is set up and the account has the admin claim.')}).finally(()=>{if(live)setLoading(false)}); return ()=>{live=false} },[])
  const registered=vendors.filter(v=>v.status==='registered').length
  const invited=vendors.filter(v=>v.status==='invited').length
  return <AdminShell title="Dashboard" subtitle="A clear view of vendor registration and committee activity."><div className="admin-stat-grid"><Stat icon={Store} label="Total vendors" value={loading?'—':String(vendors.length)}/><Stat icon={ArrowRight} label="Invited" value={loading?'—':String(invited)}/><Stat icon={UserRoundCheck} label="Registered" value={loading?'—':String(registered)}/><Stat icon={ClipboardList} label="Pending applications" value={loading?'—':String(applications)} accent/></div>{error&&<div className="admin-alert" role="alert">{error}</div>}<div className="admin-dashboard-grid"><section className="admin-panel"><div className="panel-heading"><div><h2>Registration overview</h2><p>Live counts from your Firebase project</p></div><Link href="/admin/vendors" className="panel-link">Vendor directory <ArrowRight size={14}/></Link></div>{loading?<div className="admin-empty">Loading current records…</div>:vendors.length===0?<div className="admin-empty"><div className="empty-mark"><Store size={19}/></div><h3>No vendors yet</h3><p>Vendor records will appear here after they are created through the secured invitation workflow.</p></div>:<div className="overview-list"><div><span>Registered</span><strong>{registered}</strong></div><div><span>Invited</span><strong>{invited}</strong></div><div><span>Awaiting review</span><strong>{applications}</strong></div></div>}</section><section className="admin-panel"><div className="panel-heading"><div><h2>Committee shortcuts</h2><p>Jump into your day-to-day work</p></div></div><div className="quick-actions"><Link href="/admin/vendors"><span className="quick-icon"><Store size={17}/></span><span><b>View vendors</b><small>Browse registration status and details</small></span><ArrowRight size={15}/></Link><Link href="/admin/approvals"><span className="quick-icon peach"><Users size={17}/></span><span><b>Review applications</b><small>{applications} pending review</small></span><ArrowRight size={15}/></Link><Link href="/admin/settings"><span className="quick-icon"><Plus size={17}/></span><span><b>Configure event details</b><small>Manage festival and registration settings</small></span><ArrowRight size={15}/></Link></div></section></div></AdminShell>
}
function Stat({icon:Icon,label,value,accent=false}:{icon:typeof Store;label:string;value:string;accent?:boolean}){return <div className="admin-stat"><div className="stat-label"><span className={accent?'stat-icon orange':'stat-icon'}><Icon size={16}/></span>{label}</div><strong>{value}</strong><small>Current Firestore records</small></div>}
