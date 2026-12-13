import { ArrowRight, Building2, Clock3, CloudRain, FlaskConical, PackageX, Route, ShieldAlert, Truck, Warehouse, XCircle } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { MapLegend, NetworkMap } from '../components/maps/NetworkMap'
import { Badge, Button, Empty, Help, Metric, PageHeading, Panel, PanelHeader, Spinner } from '../components/ui/primitives'
import { useWorkspace } from '../context/Workspace'
import { days, inr, kg, locationName, nodeIndex, number } from '../utils/format'

const icons = { flood: CloudRain, vehicle_breakdown: Truck, warehouse_closure: Warehouse, supplier_failure: PackageX, road_closure: Route }

export function Simulator() {
  const { data, mode, baselineNetwork, simulation, scenarioName, simulate, pending } = useWorkspace()
  const [scenarioId, setScenarioId] = useState('')
  const [severity, setSeverity] = useState(mode === 'api' ? 100 : 75)
  const [delay, setDelay] = useState(mode === 'api' ? '0' : '2')
  if (!data) return null
  const { scenarios, network } = data
  const selected = scenarios.find((item) => item.id === scenarioId) ?? scenarios.find((item) => item.type === 'flood') ?? scenarios[0]
  const validDelay = delay.trim() !== '' && Number.isFinite(Number(delay)) && Number(delay) >= 0 && Number(delay) <= 30
  const nodes = nodeIndex(network)
  const totalShortage = simulation?.business_impacts.reduce((sum, item) => sum + item.shortage_kg, 0) ?? 0
  const totalDays = simulation?.business_impacts.reduce((sum, item) => sum + item.downtime_days, 0) ?? 0
  const clearNetwork = baselineNetwork ?? network

  return <>
    <PageHeading description="Test where a supply shock lands and measure how it affects shipments and production." />
    {!selected ? <Panel><Empty title="No scenarios available" description="The data source has not provided any disruption scenarios." /></Panel> : <div className="split-layout simulator-layout">
      <Panel>
        <PanelHeader title="Configure disruption" description="Choose a scenario and set the intensity of the shock." />
        <form className="panel-body form-stack" onSubmit={(event) => { event.preventDefault(); if (validDelay) void simulate({ scenario_id: selected.id, severity: severity / 100, additional_delay_days: Number(delay) }) }}>
          <fieldset><legend>Scenario</legend><div className="scenario-grid">
            {scenarios.map((item) => { const Icon = icons[item.type as keyof typeof icons] ?? ShieldAlert; return <button type="button" key={item.id} className={`scenario-option ${selected.id === item.id ? 'option-selected' : ''}`} aria-pressed={selected.id === item.id} onClick={() => setScenarioId(item.id)}><Icon size={19} /><span>{item.name}</span></button> })}
          </div></fieldset>
          <label className="field range-field"><span>Disruption severity <strong>{severity}%</strong></span><input type="range" min="0" max="100" step="5" value={severity} onChange={(event) => setSeverity(event.target.valueAsNumber)} /><small><span>0% · minimal</span><span>100% · maximum</span></small></label>
          <label className="field" htmlFor="delay"><span>Additional delay</span><div className="input-unit"><input id="delay" type="number" min="0" max="30" step="any" value={delay} onChange={(event) => setDelay(event.target.value)} required /><span>days</span></div><small>For a flood, this adds time to mobilise recovery.</small></label>
          <Button type="submit" className="wide-button" disabled={Boolean(pending) || !validDelay}>{pending === 'simulate' ? <Spinner /> : <FlaskConical size={17} />}{pending === 'simulate' ? 'Simulating disruption' : 'Simulate Disruption'}<ArrowRight size={16} /></Button>
        </form>
      </Panel>
      <Panel className="scenario-preview">
        <PanelHeader title="Scenario preview" description={selected.description} action={<Badge tone="amber"><ShieldAlert size={13} />{selected.name}</Badge>} />
        <NetworkMap network={clearNetwork} blockedEdges={selected.affected_edge_ids} blockedNodes={selected.affected_node_ids} compact />
        <div className="preview-meta"><span><Route size={15} />{selected.affected_edge_ids.length} potential connections</span><span><Building2 size={15} />{selected.affected_node_ids.length} potential sites</span><span><Clock3 size={15} />{days(selected.default_delay_days)} base delay</span></div>
      </Panel>
    </div>}
    {simulation && <div className="result-stack" aria-live="polite">
      <PageHeading title={scenarioName ? `${scenarioName} impact` : 'Simulation impact'} description="Exposure is measured from the simulation start, before any recovery action." action={<Button asChild><Link to="/recovery">Open Recovery Engine <ArrowRight size={16} /></Link></Button>} />
      <div className="metrics-grid compact-metrics">
        <Metric label="Affected businesses" value={number(simulation.affected_business_ids.length)} detail={`${simulation.affected_shipment_ids.length} shipments affected`} icon={<Building2 size={17} />} tone="red" />
        <Metric label="Blocked connections" value={number(simulation.blocked_edge_ids.length)} detail={`${simulation.blocked_node_ids.length} sites blocked`} icon={<XCircle size={17} />} tone="red" />
        <Metric label="Production downtime" value={days(totalDays)} detail={`${kg(totalShortage)} total shortage`} icon={<Clock3 size={17} />} tone="amber" help="Sum of full-production-equivalent downtime across affected businesses." />
        <Metric label="Estimated financial loss" value={inr(simulation.disrupted_loss_inr)} detail={`Original baseline ${inr(simulation.baseline_loss_inr)}`} icon={<ShieldAlert size={17} />} tone="red" />
      </div>
      <div className="two-columns">
        <Panel><PanelHeader title="Before disruption" description="Open freight corridors" /><NetworkMap network={clearNetwork} compact /></Panel>
        <Panel><PanelHeader title="After disruption" description="Blocked transport links, sites and affected businesses" /><NetworkMap network={network} blockedEdges={simulation.blocked_edge_ids} blockedNodes={simulation.blocked_node_ids} affectedNodes={simulation.affected_business_ids} shipmentNodes={simulation.shipment_impacts.map((item) => item.current_node_id)} compact /><MapLegend shipments /></Panel>
      </div>
      <Panel>
        <PanelHeader title="Business exposure" description="Inventory runway, material shortages and downtime at each affected business." action={<Button asChild variant="secondary" size="small"><Link to="/shipments?status=disrupted">Inspect shipments <ArrowRight size={14} /></Link></Button>} />
        {!simulation.business_impacts.length ? <Empty title="No business exposure" description="No active shipments intersected the disruption under these inputs." /> : <div className="table-scroll"><table><thead><tr><th>Business</th><th>Runway <Help label="inventory runway">Time before stock runs out at current daily consumption.</Help></th><th>Disrupted ETA</th><th>Shortage</th><th>Downtime</th><th className="numeric">Estimated loss</th></tr></thead><tbody>{simulation.business_impacts.map((item) => <tr key={item.demand_id ?? item.business_id}><td className="table-strong">{locationName(nodes, item.business_id)}</td><td>{days(item.inventory_runway_days)}</td><td>{item.expected_eta_hours === null ? 'No scheduled arrival' : days(item.expected_eta_days)}</td><td>{kg(item.shortage_kg)}</td><td>{days(item.downtime_days)}</td><td className="numeric table-strong">{inr(item.estimated_loss_inr)}</td></tr>)}</tbody></table></div>}
      </Panel>
    </div>}
  </>
}
