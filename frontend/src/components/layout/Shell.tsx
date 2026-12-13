import { Activity, ArrowUpRight, Box, CircleHelp, Database, FlaskConical, GitFork, Globe2, HandCoins, LayoutDashboard, Menu, Network, RotateCcw, Truck, X } from 'lucide-react'
import { Suspense, useState } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { useWorkspace } from '../../context/Workspace'
import type { DataMode } from '../../types/api'
import { number } from '../../utils/format'
import { Badge, Button, Empty, ErrorNotice, Loading, Spinner } from '../ui/primitives'

const sections = [
  { label: 'MONITOR', routes: [
    { to: '/', label: 'Command Centre', icon: LayoutDashboard },
    { to: '/market', label: 'Market Intelligence', icon: Globe2 },
    { to: '/network', label: 'Supply Network', icon: Network },
    { to: '/shipments', label: 'Active Shipments', icon: Truck },
  ] },
  { label: 'RESPOND', routes: [
    { to: '/simulator', label: 'Crisis Simulator', icon: FlaskConical },
    { to: '/recovery', label: 'Recovery Engine', icon: GitFork },
    { to: '/exchange', label: 'Resource Exchange', icon: Box },
    { to: '/fund', label: 'Resilience Fund', icon: HandCoins },
  ] },
]

export function Shell() {
  const { mode, setMode, data, isLoading, loadError, refresh, simulation, scenarioName, pending, resetVersion, actionError, reset } = useWorkspace()
  const [menuOpen, setMenuOpen] = useState(false)
  const location = useLocation()
  const page = sections.flatMap((section) => section.routes).find((item) => item.to === location.pathname)
  const active = Boolean(simulation || data?.dashboard.disrupted_shipments)
  const simulationLabel = active ? (scenarioName ? `${scenarioName} active` : 'Disruption active') : data ? 'Baseline' : 'Awaiting data'
  const counts: Record<string, { value: number; label: string; alert?: boolean }> = data ? {
    '/network': { value: data.network.nodes.length, label: 'network sites' },
    '/shipments': data.dashboard.disrupted_shipments
      ? { value: data.dashboard.disrupted_shipments, label: 'disrupted shipments', alert: true }
      : { value: data.shipments.length, label: 'shipment records' },
    ...(data.dashboard.affected_businesses ? { '/recovery': { value: data.dashboard.affected_businesses, label: 'affected businesses', alert: true } } : {}),
  } : {}
  return <div className="workspace-shell">
    <a className="skip-link" href="#main-content">Skip to content</a>
    {menuOpen && <button className="sidebar-scrim" aria-label="Close navigation" onClick={() => setMenuOpen(false)} />}
    <aside id="workspace-sidebar" className={`sidebar ${menuOpen ? 'sidebar-open' : ''}`} onKeyDown={(event) => { if (event.key === 'Escape') setMenuOpen(false) }}>
      <Link className="brand" to="/" onClick={() => setMenuOpen(false)}>
        <span className="brand-mark"><Activity size={17} strokeWidth={2.1} /></span>
        <span><strong>RESILIENCE <b>360</b></strong><small>Supply Chain Operations</small></span>
      </Link>
      <button className="mobile-close" aria-label="Close navigation" onClick={() => setMenuOpen(false)}><X size={20} /></button>
      <nav aria-label="Primary navigation">
        {sections.map((section, index) => <div className="nav-group" key={section.label} role="group" aria-label={section.label}>
          {index > 0 && <div className="nav-label" aria-hidden="true">{section.label}</div>}
          {section.routes.map(({ to, label, icon: Icon }) => {
            const count = counts[to]
            const description = count ? `${number(count.value)} ${count.label}` : undefined
            return <NavLink end={to === '/'} key={to} to={to} aria-description={description} onClick={() => setMenuOpen(false)} className={({ isActive }) => `nav-item ${isActive ? 'nav-active' : ''}`}>
              <Icon size={14} strokeWidth={1.8} /><span>{label}</span>{count && <span title={description} aria-hidden="true" className={count.alert ? 'nav-count nav-count-alert' : 'nav-count'}>{number(count.value)}</span>}
            </NavLink>
          })}
        </div>)}
      </nav>
      <div className="sidebar-footer"><div className="sidebar-footer-icon"><Globe2 size={17} /></div><div><strong>India network</strong><small>Synthetic operations</small></div></div>
    </aside>
    <div className="workspace-main">
      <header className="topbar">
        <div className="workspace-context">
          <button className="mobile-toggle" aria-label="Open navigation" aria-controls="workspace-sidebar" aria-expanded={menuOpen} onClick={() => setMenuOpen(!menuOpen)}><Menu size={21} /></button>
          <div className="breadcrumbs" role="navigation" aria-label="Breadcrumb">
            {location.pathname !== '/' && <Link to="/" className="sr-only focus:not-sr-only">Operations</Link>}
            <h1 className="workspace-title" aria-current="page">{page?.label ?? 'Workspace'}</h1>
          </div>
          <Badge tone={active ? 'red' : data ? 'green' : 'neutral'} className="top-status"><i className="status-dot" />{simulationLabel}</Badge>
        </div>
        <div className="topbar-tools">
          <label className="source-picker"><Database size={14} /><select aria-label="Data source" value={mode} disabled={Boolean(pending)} onChange={(event) => setMode(event.target.value as DataMode)}><option value="mock">Demo</option><option value="api">{loadError ? 'API offline' : data ? 'API connected' : 'API'}</option></select></label>
          <Button variant="secondary" size="small" className="reset-button" onClick={() => void reset()} disabled={Boolean(pending) || isLoading || !data}>{pending === 'reset' ? <Spinner /> : <RotateCcw size={14} />}<span>Reset simulation</span></Button>
        </div>
      </header>
      <main id="main-content" className="main-content">
        {loadError && <ErrorNotice error={loadError}><div className="notice-actions"><Button size="small" variant="secondary" onClick={() => void refresh()}>Retry</Button>{mode === 'api' && <Button size="small" onClick={() => setMode('mock')}>Activate demo <ArrowUpRight size={14} /></Button>}</div></ErrorNotice>}
        {pending === 'reset' && <div className="notice" role="status"><Spinner /> Restoring the baseline network</div>}
        {actionError && <ErrorNotice error={actionError} />}
        {data ? <Suspense fallback={<Loading label="Loading screen" />}><Outlet key={resetVersion} /></Suspense> : isLoading ? <Loading /> : <Empty title="Workspace data is unavailable" description="Retry the connection or choose a data source in the top bar."><CircleHelp size={22} /></Empty>}
      </main>
    </div>
  </div>
}
