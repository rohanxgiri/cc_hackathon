import { ArrowDownRight, ArrowRight, Boxes, Building2, CircleAlert, Coins, FlaskConical, GitFork, PackageOpen, ShieldCheck, TriangleAlert, Truck } from 'lucide-react'
import { Link } from 'react-router-dom'
import { MapLegend, NetworkMap } from '../components/maps/NetworkMap'
import { Badge, Button, Empty, Metric, PageHeading, Panel, PanelHeader } from '../components/ui/primitives'
import { useWorkspace } from '../context/Workspace'
import { compactInr, inr, isDisrupted, kg, locationCity, nodeIndex, number, shipmentEta, title, usablePlan } from '../utils/format'

export function CommandCentre() {
  const { data, mode, simulation, scenarioName, plan } = useWorkspace()
  if (!data) return null
  const { dashboard, network, shipments } = data
  const affected = dashboard.affected_businesses
  const disrupted = dashboard.disrupted_shipments
  const isCrisis = Boolean(affected || disrupted || simulation?.blocked_edge_ids.length || simulation?.blocked_node_ids.length)
  const cities = new Set(network.nodes.map((node) => node.city)).size
  const states = new Set(data.businesses.map((business) => business.state)).size
  const nodes = nodeIndex(network)
  const affectedShipments = shipments.filter((item) => simulation?.affected_shipment_ids.includes(item.id) || isDisrupted(item.status))
  const recentShipments = isCrisis ? affectedShipments : shipments
  const lossLabel = !isCrisis ? 'No disruption modelled' : mode === 'api' && plan && usablePlan(plan) ? 'Remaining production loss under the plan' : 'Disrupted baseline'

  return <>
    <PageHeading description="Monitor your supply network and coordinate recovery when disruptions occur." action={<Button asChild><Link to="/simulator"><FlaskConical size={14} /> Crisis simulator <ArrowRight size={14} /></Link></Button>} />
    <div className="metrics-grid command-metrics" role="region" aria-label="Network at a glance">
      <Metric label="Participating businesses" value={number(dashboard.total_businesses)} detail={`Across ${number(states)} ${states === 1 ? 'state' : 'states'}`} icon={<Building2 size={18} />} tone="blue" />
      <Metric label="Active shipments" value={number(dashboard.active_shipments)} detail={`${number(cities)} cities connected`} icon={<Truck size={18} />} tone="teal" />
      <Metric label="Disrupted shipments" value={number(disrupted)} detail={`${number(affected)} businesses affected`} icon={<TriangleAlert size={18} />} tone={disrupted ? 'red' : 'amber'} />
      <Metric label="Estimated production loss" value={<span title={inr(dashboard.estimated_loss_inr)}>{compactInr(dashboard.estimated_loss_inr)}</span>} detail={lossLabel} icon={<ArrowDownRight size={18} />} tone={isCrisis ? 'red' : 'neutral'} help="Expected production downtime losses. Recovery expenses are displayed in the Recovery Engine." />
    </div>
    <div className="command-grid">
      <Panel className="network-overview">
        <PanelHeader title="Supply network overview" description="Participating businesses and freight corridors across India" action={<Button asChild variant="secondary" size="small"><Link to="/network">View network <ArrowRight size={14} /></Link></Button>} />
        <NetworkMap network={network} blockedEdges={simulation?.blocked_edge_ids} blockedNodes={simulation?.blocked_node_ids} affectedNodes={simulation?.affected_business_ids} shipmentNodes={shipments.map((shipment) => shipment.current_node_id)} />
        <MapLegend shipments />
      </Panel>
      <div className="command-right">
        <Panel className={`crisis-card ${isCrisis ? 'crisis-active' : ''}`}>
          <div className="crisis-top"><span className="crisis-icon">{isCrisis ? <CircleAlert size={21} /> : <ShieldCheck size={21} />}</span><Badge tone={isCrisis ? 'red' : 'green'}><i className="status-dot" />{isCrisis ? 'Disruption active' : 'Operational'}</Badge></div>
          <h2>{isCrisis ? scenarioName ?? 'Active disruption' : 'Network operating normally'}</h2>
          <p>{isCrisis ? `${number(disrupted)} shipments disrupted across ${number(affected)} businesses. Evaluate diversions and emergency inventory together.` : 'Run a scenario to see how a disruption affects shipments, materials and production.'}</p>
          {isCrisis && simulation ? <Button asChild><Link to="/recovery"><GitFork size={16} />{plan ? 'View recovery plan' : 'Start recovery planning'}<ArrowRight size={14} /></Link></Button> : <Button asChild variant="secondary"><Link to="/simulator">Open crisis simulator <ArrowRight size={15} /></Link></Button>}
        </Panel>
        <Panel className="resource-card">
          <PanelHeader title="Recovery resources" description="Available within the network" />
          <Link to="/exchange" className="resource-row"><span className="resource-icon"><Boxes size={18} /></span><span><small>Emergency inventory</small><strong>{kg(dashboard.emergency_inventory_kg ?? dashboard.available_inventory_kg)}</strong></span><ArrowRight size={15} /></Link>
          <Link to="/fund" className="resource-row"><span className="resource-icon fund-icon"><Coins size={18} /></span><span><small>Available fund reserves</small><strong>{inr(dashboard.fund_balance_inr)}</strong></span><ArrowRight size={15} /></Link>
        </Panel>
      </div>
    </div>
    <Panel>
      <PanelHeader title={isCrisis ? 'Disrupted shipment activity' : 'Shipment activity'} description={isCrisis ? 'Inbound shipments affected by the current disruption' : 'Current inbound movements in the participating network'} action={<Button asChild variant="secondary" size="small"><Link to="/shipments">All shipments <ArrowRight size={14} /></Link></Button>} />
      {recentShipments.length ? <><div className="table-scroll"><table><thead><tr><th>Shipment</th><th>Origin</th><th>Destination</th><th>Current ETA</th><th>Status</th></tr></thead><tbody>
        {recentShipments.slice(0, 5).map((shipment) => <tr key={shipment.id}>
          <td><Link className="text-link shipment-row-link" to={`/shipments?shipment=${encodeURIComponent(shipment.id)}`}><PackageOpen size={15} />{shipment.id}</Link></td><td>{locationCity(nodes, shipment.origin_id)}</td><td>{locationCity(nodes, shipment.destination_id)}</td><td>{shipmentEta(shipment)}</td><td><Badge tone={isCrisis ? 'red' : shipment.status === 'planned' ? 'neutral' : 'teal'}><i className="status-dot" />{title(shipment.status)}</Badge></td>
        </tr>)}
      </tbody></table></div><div className="table-footer"><strong>{number(Math.min(5, recentShipments.length))} of {number(recentShipments.length)}</strong> shipments shown</div></> : <Empty title={isCrisis ? 'No shipments disrupted' : 'No active shipments'} />}
    </Panel>
  </>
}
