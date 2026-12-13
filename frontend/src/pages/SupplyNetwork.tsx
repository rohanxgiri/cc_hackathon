import { Background, Controls, Handle, Position, ReactFlow } from '@xyflow/react'
import type { Edge, Node, NodeProps } from '@xyflow/react'
import { Boxes, Building2, Factory, GitFork, MapPin, Warehouse } from 'lucide-react'
import { useState } from 'react'
import { Badge, Empty, PageHeading, Panel, PanelHeader } from '../components/ui/primitives'
import { useWorkspace } from '../context/Workspace'
import { inr, isDisrupted, kg, materialName, nodeKind, title } from '../utils/format'
import '@xyflow/react/dist/style.css'

const kinds = ['supplier', 'warehouse', 'hub', 'manufacturer'] as const
const kindLabels = { supplier: 'Supplier', warehouse: 'Warehouse', hub: 'Distribution hub', manufacturer: 'Manufacturer' }
const icons = { supplier: Boxes, warehouse: Warehouse, hub: Building2, manufacturer: Factory }
type GraphNode = Node<{ name: string; city: string; kind: typeof kinds[number]; blocked: boolean; affected: boolean }, 'participant'>

function Participant({ data, selected }: NodeProps<GraphNode>) {
  const Icon = icons[data.kind]
  return <div className={`flow-node flow-${data.kind} ${data.blocked ? 'flow-blocked' : data.affected ? 'flow-affected' : ''} ${selected ? 'flow-selected' : ''}`}>
    <Handle type="target" position={Position.Left} /><span className="flow-node-icon"><Icon size={16} /></span><div><strong>{data.name}</strong><small>{data.city}{data.blocked ? ' · Blocked' : data.affected ? ' · Affected' : ''}</small></div><Handle type="source" position={Position.Right} />
  </div>
}

const nodeTypes = { participant: Participant }

export function SupplyNetwork() {
  const { data, simulation } = useWorkspace()
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [showTransport, setShowTransport] = useState(true)
  const [showDependencies, setShowDependencies] = useState(true)
  if (!data) return null
  const { network, businesses, shipments } = data
  const affectedIds = new Set([...(simulation?.affected_business_ids ?? []), ...(simulation?.downstream_business_ids ?? [])])
  const isAffected = (nodeId: string, businessId?: string) => affectedIds.has(nodeId) || Boolean(businessId && affectedIds.has(businessId))
  const isBlocked = (nodeId: string) => Boolean(simulation?.blocked_node_ids.includes(nodeId))
  let left = 0
  const nodes: GraphNode[] = kinds.flatMap((kind) => {
    const group = network.nodes.filter((node) => nodeKind(node.type) === kind)
    const start = left
    const columns = Math.max(1, Math.ceil(group.length / 9))
    if (group.length) left += columns * 198 + 37
    return group.map((node, index) => ({ id: node.id, type: 'participant', position: { x: start + Math.floor(index / 9) * 198, y: index % 9 * 68 }, selected: node.id === selectedId, data: { name: node.name, city: node.city, kind, blocked: isBlocked(node.id), affected: isAffected(node.id, node.business_id) }, ariaLabel: `${node.name}, ${kindLabels[kind]}, ${node.city}` }))
  })
  const dependencyPairs = new Map<string, { source: string; target: string }>()
  for (const shipment of shipments) dependencyPairs.set(`${shipment.origin_id}:${shipment.destination_id}`, { source: shipment.origin_id, target: shipment.destination_id })
  for (const dependency of network.supply_dependencies ?? []) {
    const source = dependency.supplier_node_id ?? dependency.source
    const target = dependency.manufacturer_node_id ?? dependency.target
    if (source && target) dependencyPairs.set(`${source}:${target}`, { source, target })
  }
  const affectedNodes = new Set(nodes.filter((node) => node.data.affected).map((node) => node.id))
  const graphEdges: Edge[] = [
    ...(showTransport ? network.edges.map((edge) => {
      const blocked = simulation?.blocked_edge_ids.includes(edge.id) || isDisrupted(edge.status) || isBlocked(edge.source) || isBlocked(edge.target)
      return { id: edge.id, source: edge.source, target: edge.target, style: { stroke: blocked ? 'var(--red)' : 'var(--faint)', strokeWidth: blocked ? 2.2 : 1.05 }, ariaLabel: blocked ? 'Disrupted transportation connection' : 'Transportation connection' }
    }) : []),
    ...(showDependencies ? [...dependencyPairs].map(([id, pair]) => ({ id: `dependency-${id}`, ...pair, style: { stroke: affectedNodes.has(pair.target) ? 'var(--amber)' : 'var(--teal)', strokeDasharray: '5 5', strokeWidth: affectedNodes.has(pair.target) ? 2 : 1.45 }, ariaLabel: affectedNodes.has(pair.target) ? 'Affected supply dependency' : 'Supply dependency' })) : []),
  ]
  const selected = network.nodes.find((node) => node.id === selectedId)
  const selectedBusiness = businesses.find((business) => business.id === selected?.id || business.id === selected?.business_id)
  const count = network.edges.filter((edge) => edge.source === selectedId || edge.target === selectedId).length

  return <>
    <PageHeading description="Trace freight connections and supplier dependencies across participating businesses." action={<Badge tone="blue"><GitFork size={14} />{network.nodes.length} sites · {network.edges.length} links</Badge>} />
    <div className="split-layout network-layout">
      <Panel>
        <PanelHeader title="Dependency graph" description="Select a site to inspect its material and transportation links." />
        <div className="filters graph-filters"><label><input type="checkbox" checked={showTransport} onChange={(event) => setShowTransport(event.target.checked)} /> Transport connections</label><label><input type="checkbox" checked={showDependencies} onChange={(event) => setShowDependencies(event.target.checked)} /> Supply dependencies</label></div>
        {nodes.length ? <div className="flow-frame"><ReactFlow nodes={nodes} edges={graphEdges} nodeTypes={nodeTypes} nodesDraggable={false} nodesConnectable={false} elementsSelectable onNodeClick={(_, node) => setSelectedId(node.id)} onSelectionChange={({ nodes: selectedNodes }) => { if (selectedNodes[0]) setSelectedId(selectedNodes[0].id) }} fitView fitViewOptions={{ padding: .12, maxZoom: 1 }} minZoom={.15} maxZoom={2} proOptions={{ hideAttribution: true }}>
          <Background color="var(--line-strong)" gap={17} size={1.3} /><Controls showInteractive={false} position="bottom-right" />
        </ReactFlow></div> : <Empty title="No network sites to display" />}
        <div className="map-legend"><span><i className="legend-line line-original" />Transport connection</span><span><i className="legend-line line-recovery dotted" />Supply dependency</span><span><i className="legend-line line-disrupted" />Blocked link</span><span><i className="legend-node affected-key" />Affected business</span></div>
      </Panel>
      <Panel className="network-details"><PanelHeader title="Site details" action={<MapPin size={18} className="muted" />} />
        {selected ? <div className="panel-body network-facts"><Badge tone={isBlocked(selected.id) ? 'red' : isAffected(selected.id, selected.business_id) ? 'amber' : 'teal'}>{title(selected.type)}</Badge><h3>{selected.name}</h3><p>{selected.city}{selectedBusiness?.state ? `, ${selectedBusiness.state}` : ''}</p><dl><div><dt>Freight connections</dt><dd>{count}</dd></div>{selectedBusiness && <><div><dt>Material</dt><dd>{materialName(selectedBusiness.material_id, data.market)}</dd></div><div><dt>Current stock</dt><dd>{kg(selectedBusiness.inventory_kg)}</dd></div><div><dt>Daily consumption</dt><dd>{kg(selectedBusiness.daily_consumption_kg)}</dd></div><div><dt>Downtime cost / day</dt><dd>{inr(selectedBusiness.downtime_cost_per_day_inr)}</dd></div></>}</dl></div> : <Empty title="Select a site" description="Inspect the business, its current stock and the links that serve it." />}
      </Panel>
    </div>
  </>
}
