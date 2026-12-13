import { ArrowDownRight, ArrowRight, Boxes, CheckCircle2, CircleAlert, Coins, GitFork, Route, SlidersHorizontal, Truck } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { MapLegend, NetworkMap } from '../components/maps/NetworkMap'
import { Badge, Button, Empty, Help, Metric, PageHeading, Panel, PanelHeader, Spinner } from '../components/ui/primitives'
import { useWorkspace } from '../context/Workspace'
import { compactInr, days, inr, kg, locationCity, locationName, materialName, nodeIndex, number, recordText, title, usablePlan } from '../utils/format'

export function Recovery() {
  const { data, simulation, pending, optimize, plan } = useWorkspace()
  const [budget, setBudget] = useState<string | null>(null)
  const [rerouting, setRerouting] = useState(true)
  const [bridging, setBridging] = useState(true)
  const [shared, setShared] = useState(true)
  if (!data) return null
  if (!simulation) return <>
    <PageHeading description="Compare coordinated recovery actions against projected disruption losses." />
    <Panel><Empty title="Run a disruption to model a recovery" description="An active scenario gives the engine affected shipments, available inventory and estimated production exposure."><Button asChild><Link to="/simulator">Open Crisis Simulator <ArrowRight size={16} /></Link></Button></Empty></Panel>
  </>

  const available = Math.round((data.fund.available_balance_inr + data.fund.total_allocated_inr) * 100) / 100
  const currentBudget = budget ?? String(available)
  const amount = Number(currentBudget)
  const validBudget = currentBudget.trim() !== '' && Number.isFinite(amount) && amount >= 0 && amount <= available
  const nodes = nodeIndex(data.network)
  const success = plan ? usablePlan(plan) : false
  const comparisonMax = plan ? Math.max(plan.baseline_loss_inr, plan.total_cost_inr, 1) : 1
  const percent = (value: number) => `${Math.min(100, Math.max(0, value / comparisonMax * 100))}%`
  const status = plan ? title(plan.solver_status) : ''
  const explanation = plan ? (Array.isArray(plan.explanation) ? plan.explanation : [plan.explanation]).filter(Boolean) : []

  return <>
    <PageHeading description="Coordinate diversions, inventory transfers and financial assistance across the network." />
    <div className="split-layout recovery-layout">
      <Panel className="recovery-comparison">
        <PanelHeader title="Recovery economics" description="Network cost from the disruption and the proposed response" action={plan && <Badge tone={success ? plan.solver_status.toLowerCase() === 'optimal' ? 'green' : 'teal' : 'red'}>{success ? <CheckCircle2 size={14} /> : <CircleAlert size={14} />}{status}</Badge>} />
        {plan && success ? <div className="panel-body comparison-body" aria-live="polite">
          <div className="savings"><span><ArrowDownRight size={17} />Net losses avoided</span><strong title={inr(plan.net_loss_avoided_inr)}>{inr(plan.net_loss_avoided_inr)}</strong><p>{plan.baseline_loss_inr > 0 ? `${number(plan.net_loss_avoided_inr / plan.baseline_loss_inr * 100)}% reduction in total network cost` : 'No projected disruption losses in this scenario'}</p></div>
          <div className="comparison-line"><div><span>Disrupted baseline</span><strong>{inr(plan.baseline_loss_inr)}</strong></div><div className="cost-track"><span className="cost-baseline" style={{ width: percent(plan.baseline_loss_inr) }} /></div></div>
          <div className="comparison-line"><div><span>Recommended recovery</span><strong>{inr(plan.total_cost_inr)}</strong></div><div className="cost-track"><span className="cost-recovery" style={{ width: percent(plan.recovery_cost_inr) }} /><span className="cost-remaining" style={{ width: percent(plan.remaining_loss_inr) }} /></div></div>
          <div className="comparison-key"><span><i className="key-recovery" />Recovery expenses <b>{inr(plan.recovery_cost_inr)}</b></span><span><i className="key-remaining" />Remaining losses <b>{inr(plan.remaining_loss_inr)}</b></span></div>
          {plan.first_come_first_served && <div className="comparison-line"><div><span>First come, first served</span><strong>{inr(plan.first_come_first_served.total_cost_inr)}</strong></div></div>}
        </div> : plan ? <Empty title={`Recovery plan unavailable · ${status}`} description="Review the solver explanation and adjust the recovery constraints to try again." /> : <div className="panel-body comparison-body">
          <div className="savings baseline-savings"><span><CircleAlert size={17} />Expected losses before recovery</span><strong>{inr(simulation.disrupted_loss_inr)}</strong><p>{number(simulation.affected_business_ids.length)} affected businesses · {number(simulation.affected_shipment_ids.length)} disrupted shipments</p></div>
          <div className="comparison-line"><div><span>Disrupted baseline</span><strong>{inr(simulation.disrupted_loss_inr)}</strong></div><div className="cost-track"><span className="cost-baseline" style={{ width: simulation.disrupted_loss_inr ? '100%' : '0%' }} /></div></div>
          <div className="comparison-line"><div><span>Recommended recovery</span><span>Awaiting plan</span></div><div className="cost-track cost-pending" /></div>
        </div>}
      </Panel>
      <Panel>
        <PanelHeader title="Recovery constraints" action={<SlidersHorizontal size={18} className="muted" />} />
        <form className="panel-body form-stack" onSubmit={(event) => { event.preventDefault(); if (validBudget) void optimize({ simulation_id: simulation.simulation_id, available_fund_inr: amount, allow_inventory_bridging: bridging, allow_rerouting: rerouting, allow_shared_transport: shared }) }}>
          <label className="field" htmlFor="budget"><span>Available financial assistance</span><div className="input-unit input-prefix"><span>₹</span><input id="budget" type="number" step="0.01" min="0" max={available} required value={currentBudget} onChange={(event) => setBudget(event.target.value)} /></div><small>Up to {inr(available)} for this plan. Regenerating replaces its allocations.</small></label>
          <div className="switch-list">
            <label><span><Route size={16} />Allow rerouting</span><input type="checkbox" role="switch" checked={rerouting} onChange={(event) => setRerouting(event.target.checked)} /></label>
            <label><span><Boxes size={16} />Allow inventory bridging</span><input type="checkbox" role="switch" checked={bridging} onChange={(event) => setBridging(event.target.checked)} /></label>
            <label><span><Truck size={16} />Allow shared transportation</span><input type="checkbox" role="switch" checked={shared} onChange={(event) => setShared(event.target.checked)} /></label>
          </div>
          <Button type="submit" className="wide-button" disabled={Boolean(pending) || !validBudget}>{pending === 'optimize' ? <Spinner /> : <GitFork size={17} />}{pending === 'optimize' ? 'Generating plan' : 'Generate Recovery Plan'}</Button>
        </form>
      </Panel>
    </div>
    {plan && success && <>
      <div className="metrics-grid compact-metrics">
        <Metric label="Businesses helped" value={number(plan.businesses_recovered)} detail={`Of ${number(simulation.affected_business_ids.length)} affected`} tone="teal" icon={<CheckCircle2 size={17} />} help="Businesses whose predicted material shortage improves under the selected plan." />
        <Metric label="Financial assistance" value={compactInr(plan.fund_used_inr)} detail={<Link className="text-link" to="/fund">View linked allocations <ArrowRight size={13} /></Link>} tone="blue" icon={<Coins size={17} />} help="Financial assistance transfers costs between participants. It is excluded from economic savings." />
        <Metric label="Inventory allocated" value={kg(plan.allocations.reduce((sum, item) => sum + item.quantity_kg, 0))} detail={`${plan.allocations.length} bridge allocations`} tone="teal" icon={<Boxes size={17} />} />
        <Metric label="Shipment diversions" value={number(plan.route_changes.length)} detail="From current freight positions" tone="blue" icon={<Route size={17} />} />
      </div>
      <Panel>
        <PanelHeader title="Recovery network" description="Teal shows shipment diversions. Purple shows emergency inventory movements." action={<Button asChild variant="secondary" size="small"><Link to="/shipments?status=disrupted">Inspect shipments <ArrowRight size={14} /></Link></Button>} />
        <NetworkMap network={data.network} blockedEdges={simulation.blocked_edge_ids} blockedNodes={simulation.blocked_node_ids} routes={[
          ...plan.route_changes.map((item) => ({ id: item.shipment_id, nodeIds: item.alternative_route_node_ids, tone: 'recovery' as const, label: `${item.shipment_id} · ${days(item.revised_eta_days)}` })),
          ...plan.allocations.map((item, index) => ({ id: `allocation-${index}`, nodeIds: item.route_node_ids?.length ? item.route_node_ids : [nodes.get(item.source_business_id)?.id ?? item.source_business_id, nodes.get(item.business_id)?.id ?? item.business_id], tone: 'inventory' as const, label: `${kg(item.quantity_kg)} · ${materialName(item.material_id, data.market)}` })),
        ]} /><MapLegend recovery />
      </Panel>
      <Panel>
        <PanelHeader title="Emergency inventory allocations" description="Bridge shipments selected to reduce production downtime." />
        {plan.allocations.length ? <div className="table-scroll"><table><thead><tr><th>Source → recipient</th><th>Material / quantity</th><th>Arrival</th><th>Procurement</th><th>Transport</th><th>Assistance</th><th className="numeric">Gross benefit <Help label="gross benefit">Estimated downtime loss avoided by this allocation before procurement and transport costs.</Help></th></tr></thead><tbody>{plan.allocations.map((item, index) => <tr key={`${item.source_business_id}-${item.business_id}-${index}`}><td><strong>{locationName(nodes, item.source_business_id)}</strong><small>→ {locationName(nodes, item.business_id)}</small></td><td><strong>{kg(item.quantity_kg)}</strong><small>{materialName(item.material_id, data.market)}{item.required_material_id && item.required_material_id !== item.material_id ? ` · substitutes for ${materialName(item.required_material_id, data.market)}` : ''}</small></td><td>{days(item.arrival_days)}</td><td>{inr(item.procurement_cost_inr)}</td><td>{inr(item.transport_cost_inr)}</td><td>{inr(item.funding_assistance_inr)}</td><td className="numeric table-strong">{inr(item.estimated_loss_avoided_inr)}</td></tr>)}</tbody></table></div> : <Empty title="No inventory bridging selected" description="The plan contains no eligible inventory transfers under these constraints." />}
      </Panel>
      <Panel>
        <PanelHeader title="Shipment diversions" description="Revised arrivals and added transport costs." />
        {plan.route_changes.length ? <div className="table-scroll"><table><thead><tr><th>Shipment</th><th>Alternative route</th><th>Planned ETA</th><th>Revised ETA</th><th className="numeric">Added expense</th><th className="numeric">Assistance</th></tr></thead><tbody>{plan.route_changes.map((item) => <tr key={item.shipment_id}><td><Link className="text-link" to={`/shipments?shipment=${encodeURIComponent(item.shipment_id)}`}>{item.shipment_id}</Link></td><td>{item.alternative_route_node_ids.map((id) => locationCity(nodes, id)).join(' → ')}</td><td>{days(data.shipments.find((shipment) => shipment.id === item.shipment_id)?.planned_eta_days ?? item.original_eta_days)}</td><td className="table-strong">{days(item.revised_eta_days)}</td><td className="numeric">{inr(item.additional_cost_inr)}</td><td className="numeric">{item.funding_assistance_inr == null ? '—' : inr(item.funding_assistance_inr)}</td></tr>)}</tbody></table></div> : <Empty title="No diversions selected" description="The plan contains no economical and feasible freight diversion under these constraints." />}
      </Panel>
    </>}
    {plan && (explanation.length > 0 || plan.rejected_options.length > 0) && <Panel>
      <PanelHeader title="Solver explanation" action={<Badge tone={success ? 'teal' : 'red'}>{status}</Badge>} />
      <div className="panel-body explanation">{explanation.map((line, index) => <p key={index}>{line}</p>)}{plan.rejected_options.length > 0 && <details><summary>Rejected options ({plan.rejected_options.length})</summary><ul>{plan.rejected_options.map((item, index) => <li key={index}>{recordText(item)}</li>)}</ul></details>}</div>
    </Panel>}
  </>
}
