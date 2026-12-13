import { ArrowRight, Clock3, MapPin, Route, Search, Truck } from 'lucide-react'
import { useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { NetworkMap } from '../components/maps/NetworkMap'
import { Badge, Button, Empty, PageHeading, Panel, PanelHeader } from '../components/ui/primitives'
import { useWorkspace } from '../context/Workspace'
import { days, inr, isDisrupted, kg, locationCity, locationName, materialName, nodeIndex, number, remainingRoute, shipmentEta, title, usablePlan } from '../utils/format'

export function Shipments() {
  const { data, mode, simulation, plan } = useWorkspace()
  const [params, setParams] = useSearchParams()
  const [search, setSearch] = useState('')
  const detail = useRef<HTMLDivElement>(null)
  if (!data) return null
  const { network, shipments } = data
  const nodes = nodeIndex(network)
  const status = params.get('status') ?? 'all'
  const focusedId = params.get('shipment')
  const disrupted = (id: string, state: string) => Boolean(simulation?.affected_shipment_ids.includes(id)) || isDisrupted(state)
  const visible = shipments.filter((shipment) => (status === 'all' || (status === 'disrupted') === disrupted(shipment.id, shipment.status)) && [shipment.id, locationName(nodes, shipment.origin_id), locationName(nodes, shipment.destination_id), locationCity(nodes, shipment.origin_id), locationCity(nodes, shipment.destination_id), materialName(shipment.material_id, data.market)].join(' ').toLowerCase().includes(search.trim().toLowerCase()))
  const shipment = visible.find((item) => item.id === focusedId) ?? visible[0]
  const impact = simulation?.shipment_impacts.find((item) => item.shipment_id === shipment?.id)
  const alternative = shipment && plan && usablePlan(plan) ? plan.route_changes.find((item) => item.shipment_id === shipment.id) : undefined
  const remaining = shipment ? remainingRoute(shipment) : []
  const blockedNodes = new Set(simulation?.blocked_node_ids)
  const blocked = network.edges.filter((edge) => (isDisrupted(edge.status) || blockedNodes.has(edge.source) || blockedNodes.has(edge.target)) && remaining.some((target, index) => {
    const source = remaining[index - 1]
    return (edge.source === source && edge.target === target) || (mode === 'mock' && edge.target === source && edge.source === target)
  }))

  function selectShipment(id: string) {
    setParams(status === 'all' ? { shipment: id } : { shipment: id, status })
    const panel = detail.current
    if (panel && panel.getBoundingClientRect().top > window.innerHeight - 130) panel.scrollIntoView({ block: 'start' })
  }

  return <>
    <PageHeading description="Inspect inbound freight, disruption holds and proposed mid-transit diversions." />
    <Panel className="shipment-ledger" aria-labelledby="shipment-manifest-heading">
      <h2 id="shipment-manifest-heading" className="sr-only">Shipment manifest</h2>
      <div className="filters"><label className="search-field"><Search size={15} /><input aria-label="Search shipments" placeholder="Search shipment, business or city" value={search} onChange={(event) => setSearch(event.target.value)} /></label><label className="inline-field">Status<select aria-label="Status" value={status} onChange={(event) => setParams(event.target.value === 'all' ? {} : { status: event.target.value })}><option value="all">All shipments</option><option value="disrupted">Disrupted</option><option value="on_track">On track</option></select></label></div>
      {!visible.length ? <Empty title="No matching shipments" description="Try changing the search or status filter." /> : <div className="table-scroll"><table>
        <thead><tr><th>Shipment ID</th><th>Origin</th><th>Destination</th><th>Current location</th><th>Material</th><th className="numeric">Quantity</th><th>Current ETA</th><th>Status</th></tr></thead>
        <tbody>{visible.map((item) => <tr key={item.id} className={shipment?.id === item.id ? 'selected-row' : undefined}>
          <td><button type="button" className="text-link shipment-row-link" aria-pressed={shipment?.id === item.id} aria-controls="shipment-detail" onClick={() => selectShipment(item.id)}><Truck size={14} />{item.id}</button></td>
          <td><strong>{locationCity(nodes, item.origin_id)}</strong><small>{locationName(nodes, item.origin_id)}</small></td>
          <td><strong>{locationCity(nodes, item.destination_id)}</strong><small>{locationName(nodes, item.destination_id)}</small></td>
          <td>{locationCity(nodes, item.current_node_id)}</td><td>{materialName(item.material_id, data.market)}</td><td className="numeric">{kg(item.quantity_kg)}</td><td>{shipmentEta(item)}</td>
          <td><Badge tone={disrupted(item.id, item.status) ? 'red' : item.status === 'planned' ? 'neutral' : 'teal'}><i className="status-dot" />{title(item.status)}</Badge></td>
        </tr>)}</tbody>
      </table></div>}
      <div className="table-footer" aria-live="polite"><strong>{number(visible.length)} of {number(shipments.length)}</strong> shipments shown</div>
    </Panel>
    {shipment && <div id="shipment-detail" ref={detail} className="shipment-selection"><Panel>
      <PanelHeader title={`${shipment.id} · ${locationCity(nodes, shipment.origin_id)} to ${locationCity(nodes, shipment.destination_id)}`} description={`${materialName(shipment.material_id, data.market)} · ${kg(shipment.quantity_kg)} · ${locationName(nodes, shipment.destination_id)}`} action={<Badge tone={disrupted(shipment.id, shipment.status) ? 'red' : 'teal'}><Truck size={14} />{title(shipment.status)}</Badge>} />
      <div className="shipment-detail">
        <div>
          <NetworkMap network={network} focusNode={shipment.current_node_id} showTransport={false} blockedNodes={simulation?.blocked_node_ids} routes={[
            { id: 'original', nodeIds: shipment.route_node_ids, tone: 'original', label: 'Original route' },
            { id: 'remaining', nodeIds: remaining, tone: 'remaining', label: 'Remaining original route' },
            ...blocked.map((edge) => ({ id: edge.id, nodeIds: [edge.source, edge.target], tone: 'disrupted' as const, label: 'Blocked connection' })),
            ...(alternative ? [{ id: 'alternative', nodeIds: alternative.alternative_route_node_ids, tone: 'recovery' as const, label: 'Proposed diversion' }] : []),
          ]} compact />
          <div className="map-legend"><span><i className="legend-line line-original" />Original route</span><span><i className="legend-line line-remaining" />Remaining route</span><span><i className="legend-ring" />Current position</span>{blocked.length > 0 && <span><i className="legend-line line-disrupted" />Blocked connection</span>}{alternative && <span><i className="legend-line line-recovery" />Proposed diversion</span>}</div>
        </div>
        <div className="shipment-facts">
          <div className="fact"><MapPin size={18} /><div><small>Current position</small><strong>{locationName(nodes, shipment.current_node_id)}</strong><p>{locationCity(nodes, shipment.current_node_id)}</p></div></div>
          <div className="fact"><Clock3 size={18} /><div><small>Arrival from simulation start</small><strong>{shipmentEta(shipment)}</strong><p>Originally {days(shipment.planned_eta_days)}</p>{impact?.earliest_recovery_eta_hours != null && <p>Earliest candidate diversion: {days(impact.earliest_recovery_eta_hours / 24)}</p>}</div></div>
          <div className="fact"><Route size={18} /><div><small>Remaining original route</small><strong>{[...new Set(remaining.map((id) => locationCity(nodes, id)))].join(' → ') || 'Route unavailable'}</strong>{blocked.length > 0 && <p className="danger-text">Blocked: {blocked.map((edge) => `${locationCity(nodes, edge.source)}–${locationCity(nodes, edge.target)}`).join(', ')}</p>}</div></div>
          {alternative ? <div className="simple-callout"><strong>Proposed arrival in {days(alternative.revised_eta_days)}</strong><p>{[...new Set(alternative.alternative_route_node_ids.map((id) => locationCity(nodes, id)))].join(' → ')}</p><p>Additional expense {inr(alternative.additional_cost_inr)}</p></div> : disrupted(shipment.id, shipment.status) && <div className="simple-callout"><p>No diversion proposed for this shipment.</p>{simulation && <Button variant="ghost" size="small" asChild><Link to="/recovery">Open Recovery Engine <ArrowRight size={14} /></Link></Button>}</div>}
        </div>
      </div>
    </Panel></div>}
  </>
}
