'use client'

import Link from 'next/link'
import useSWR from 'swr'
import { collection, getDocs, limit, orderBy, query } from 'firebase/firestore'
import { ArrowRight, ClipboardList, Download, Plus, Store, UserRoundCheck, Users } from 'lucide-react'
import { AdminShell } from '@/components/admin-shell'
import { db } from '@/lib/firebase'
import './dashboard.css'

type Vendor = { id: string; businessName?: string; vendorType?: string; status?: string; contactName?: string; createdAt?: { toDate?: () => Date }; registeredAt?: { toDate?: () => Date } }
type Activity = { id: string; type?: string; vendorId?: string; applicationId?: string; actorId?: string; createdAt?: { toDate?: () => Date } }
type DashboardData = { vendors: Vendor[]; applications: { id: string; status?: string }[]; activity: Activity[] }
const fetchDashboard = async (): Promise<DashboardData> => {
  const [vendorSnapshot, applicationSnapshot, activitySnapshot] = await Promise.all([
    getDocs(collection(db, 'vendors')),
    getDocs(collection(db, 'applications')),
    getDocs(query(collection(db, 'activityLogs'), orderBy('createdAt', 'desc'), limit(8))),
  ])
  return {
    vendors: vendorSnapshot.docs.map(item => ({ id: item.id, ...item.data() } as Vendor)),
    applications: applicationSnapshot.docs.map(item => ({ id: item.id, status: item.data().status })),
    activity: activitySnapshot.docs.map(item => ({ id: item.id, ...item.data() } as Activity))
      .sort((left, right) => (right.createdAt?.toDate?.().getTime() || 0) - (left.createdAt?.toDate?.().getTime() || 0)).slice(0, 8),
  }
}
const csvCell = (value: unknown) => {
  const text = String(value ?? '')
  const safe = /^[\s]*[=+\-@]/.test(text) ? `'${text}` : text
  return `"${safe.replaceAll('"', '""')}"`
}

export default function AdminPage() {
  const { data, error, isLoading } = useSWR('committee-dashboard', fetchDashboard)
  const vendors = data?.vendors || []
  const registered = vendors.filter(vendor => vendor.status === 'registered').length
  const invited = vendors.filter(vendor => vendor.status === 'invited').length
  const pending = data?.applications.filter(application => application.status === 'pending').length || 0
  const food = vendors.filter(vendor => vendor.vendorType === 'food').length
  const product = vendors.filter(vendor => vendor.vendorType === 'product').length
  const dailyRegistrations = Array.from({ length: 7 }, (_, index) => {
    const start = new Date()
    start.setHours(0, 0, 0, 0)
    start.setDate(start.getDate() - (6 - index))
    const end = new Date(start)
    end.setDate(end.getDate() + 1)
    const count = vendors.filter(vendor => {
      const date = vendor.registeredAt?.toDate?.()
      return vendor.status === 'registered' && date && date >= start && date < end
    }).length
    return { label: start.toLocaleDateString(undefined, { weekday: 'short' }), count }
  })
  const chartMax = Math.max(1, ...dailyRegistrations.map(day => day.count))
  const foodPercent = vendors.length ? (food / vendors.length) * 100 : 0
  const productPercent = vendors.length ? (product / vendors.length) * 100 : 0

  function exportVendors() {
    if (!data?.vendors.length) return
    const headers = ['Business name', 'Contact person', 'Vendor type', 'Status', 'Created', 'Registered']
    const rows = vendors.map(vendor => [vendor.businessName, vendor.contactName, vendor.vendorType, vendor.status, vendor.createdAt?.toDate?.().toISOString(), vendor.registeredAt?.toDate?.().toISOString()])
    const url = URL.createObjectURL(new Blob([[headers, ...rows].map(row => row.map(csvCell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' }))
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'carmel-diwali-vendors.csv'
    anchor.click()
    URL.revokeObjectURL(url)
  }

  const action = <Link href="/admin/vendors?invite=1" className="button-primary admin-action"><Plus size={15} /> Invite a vendor</Link>
  return <AdminShell title="Dashboard" subtitle="A clear view of vendor registrations and committee activity." action={action}>
    <div className="dashboard-layout">
      <div className="dashboard-main-column">
        <div className="admin-stat-grid">
          <Stat icon={Store} label="Total vendors" value={isLoading ? '—' : String(vendors.length)} />
          <Stat icon={ArrowRight} label="Invited" value={isLoading ? '—' : String(invited)} />
          <Stat icon={UserRoundCheck} label="Registered" value={isLoading ? '—' : String(registered)} />
          <Stat icon={ClipboardList} label="Pending applications" value={isLoading ? '—' : String(pending)} accent />
        </div>
        <section className="admin-panel dashboard-shortcuts dashboard-shortcuts-top"><div className="panel-heading"><div><h2>Quick actions</h2><p>Common committee tasks</p></div></div><div className="quick-actions">
            <Link href="/admin/vendors?invite=1"><span><b>Invite a vendor</b><small>Create a private registration invitation</small></span><ArrowRight size={16} /></Link>
            <Link href="/admin/approvals"><span><b>Review applications</b><small>{pending} awaiting committee review</small></span><ArrowRight size={16} /></Link>
            <Link href="/admin/vendors"><span><b>View all vendors</b><small>Search and manage vendor records</small></span><ArrowRight size={16} /></Link>
            <Link href="/admin/settings"><span><b>Event settings</b><small>Update event details and registration rules</small></span><ArrowRight size={16} /></Link>
          </div></section>

        {error && <div className="admin-alert" role="alert">Could not load committee records. Confirm Firestore setup and that your account has administrator access.</div>}
        <div className="dashboard-charts">
          <section className="admin-panel dashboard-registration-panel">
            <div className="panel-heading"><div><h2>Registration activity</h2><p>Completed vendor registrations over the last seven days</p></div><span className="chart-period">LAST 7 DAYS</span></div>
            {isLoading ? <div className="admin-empty">Loading registration activity…</div> : registered === 0 || dailyRegistrations.every(day => day.count === 0) ? <div className="chart-empty">No registrations recorded this week yet.</div> : <div className="chart-bars" role="img" aria-label={`Daily registrations over the last seven days: ${dailyRegistrations.map(day=>`${day.label} ${day.count}`).join(', ')}`}>{dailyRegistrations.map(day => <div className="chart-day" key={day.label}><div className="chart-bar-track"><span className="chart-bar" style={{ height: `${Math.max(day.count ? 8 : 3, (day.count / chartMax) * 100)}%` }} title={`${day.count} registrations`} /></div><b>{day.count}</b><small>{day.label}</small></div>)}</div>}
          </section>
          <section className="admin-panel dashboard-mix-panel">
            <div className="panel-heading"><div><h2>Vendor mix</h2><p>Food and product vendors</p></div></div>
            <div className="category-chart">
              <div className="category-chart-total"><strong>{isLoading ? '—' : vendors.length}</strong><span>total vendors</span></div>
              <div className="category-track" aria-label={`${food} food vendors and ${product} product vendors`}><span className="food-segment" style={{ width: `${foodPercent}%` }} title={`${food} food vendors`} /><span className="product-segment" style={{ width: `${productPercent}%` }} title={`${product} product vendors`} /></div>
              <div className="category-legend"><div><span><i className="legend-dot" /> Food vendors</span><b>{food}</b></div><div><span><i className="legend-dot orange" /> Product vendors</span><b>{product}</b></div></div>
            </div>
          </section>
        </div>
        <div className="dashboard-bottom-grid">
          <section className="admin-panel">
            <div className="panel-heading"><div><h2>Registration overview</h2><p>Current vendor records from Firestore</p></div><button type="button" className="panel-link dashboard-export" onClick={exportVendors} disabled={!vendors.length}><Download size={15} /> Export CSV</button></div>
            {isLoading ? <div className="admin-empty">Loading current records…</div> : vendors.length === 0 ? <div className="admin-empty"><h3>No vendors yet</h3><p>Vendor records will appear here when created by the committee or from an approved application.</p></div> : <dl className="overview-list"><div><dt>Food vendors</dt><dd>{food}</dd></div><div><dt>Product vendors</dt><dd>{product}</dd></div><div><dt>Invited, not yet registered</dt><dd>{invited}</dd></div><div><dt>Registrations submitted</dt><dd>{registered}</dd></div><div><dt>Applications awaiting review</dt><dd>{pending}</dd></div></dl>}
          </section>
          
        </div>
      </div>
      <aside className="admin-panel dashboard-activity-rail">
        <div className="activity-rail-heading"><div><h2>Recent activity</h2><p>Latest committee and vendor updates</p></div><span className="activity-live-dot" /></div>
        {isLoading ? <div className="admin-empty">Loading activity…</div> : !data?.activity.length ? <div className="admin-empty"><p>Activity will appear here when a vendor or committee action is recorded.</p></div> : <div className="dashboard-activity">{data.activity.map(event => <div className="dashboard-activity-row" key={event.id}><span className="activity-timeline-dot" /><div className="activity-event-copy"><b>{String(event.type || 'Activity').replaceAll('_', ' ')}</b><small>{event.createdAt?.toDate?.().toLocaleString() || 'Date unavailable'}</small>{event.vendorId ? <Link href={`/admin/vendors/${event.vendorId}`}>View vendor <ArrowRight size={12} /></Link> : event.applicationId ? <Link href="/admin/approvals">View application <ArrowRight size={12} /></Link> : null}</div></div>)}</div>}
      </aside>
    </div>
  </AdminShell>
}

function Stat({ icon: Icon, label, value, accent = false }: { icon: typeof Store; label: string; value: string; accent?: boolean }) {
  return <div className="admin-stat"><div className="stat-label"><span className={accent ? 'stat-icon orange' : 'stat-icon'}><Icon size={16} /></span>{label}</div><strong>{value}</strong><small>Current Firestore records</small></div>
}
