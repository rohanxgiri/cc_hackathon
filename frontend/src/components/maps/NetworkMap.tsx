import { Layers3, Maximize } from 'lucide-react'
import { divIcon, latLngBounds } from 'leaflet'
import type { LatLngTuple } from 'leaflet'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { CircleMarker, GeoJSON, MapContainer, Marker, Pane, Polyline, Popup, TileLayer, Tooltip, ZoomControl, useMap } from 'react-leaflet'
import type { LocationNode, Network } from '../../types/api'
import { isDisrupted, nodeKind, title } from '../../utils/format'
import regions from './regions.json'
import 'leaflet/dist/leaflet.css'

interface RouteOverlay {
  id: string
  nodeIds: string[]
  tone: 'original' | 'remaining' | 'recovery' | 'disrupted' | 'inventory'
  label?: string
}

const noRoutes: RouteOverlay[] = []

export interface RegionalPin {
  id: string
  point: LatLngTuple
  label: string
  detail: string
  radius: number
  tone: 'green' | 'amber' | 'neutral'
}

interface Props {
  network: Network
  routes?: RouteOverlay[]
  blockedEdges?: string[]
  blockedNodes?: string[]
  affectedNodes?: string[]
  shipmentNodes?: string[]
  focusNode?: string
  regionalPins?: RegionalPin[]
  showTransport?: boolean
  showNodes?: boolean
  compact?: boolean
}

const operational = new Set(['Gujarat', 'Maharashtra', 'Madhya Pradesh', 'Rajasthan'])
const regionLabels: { name: string; position: LatLngTuple }[] = [
  { name: 'Rajasthan', position: [26.35, 72.55] }, { name: 'Gujarat', position: [22.80, 70.62] },
  { name: 'Madhya Pradesh', position: [24.02, 76.44] }, { name: 'Maharashtra', position: [19.04, 76.45] },
]
const nodeColors = { supplier: '#75cfaa', manufacturer: '#91aff6', warehouse: '#edbd73', hub: '#bb9afa' }
const routeColors = { original: '#8d97af', remaining: '#91b6fb', recovery: '#6ed7b6', disrupted: '#f38f9e', inventory: '#b9a7fe' }
const streetRouteColors = { original: '#546477', remaining: '#2867aa', recovery: '#097a64', disrupted: '#bd3448', inventory: '#6943aa' }
const mapIcons = Object.fromEntries(Object.entries(nodeColors).map(([kind, color]) => [kind, divIcon({
  className: 'map-marker-shell', html: `<span class="map-node map-node-${kind}" style="--marker:${color}"></span>`, iconSize: [13, 13], iconAnchor: [6, 6],
})])) as Record<keyof typeof nodeColors, ReturnType<typeof divIcon>>
const truckIcon = divIcon({ className: 'map-marker-shell', html: '<span class="map-current"></span>', iconSize: [16, 16], iconAnchor: [8, 8] })
const point = (node: LocationNode): LatLngTuple => [node.latitude, node.longitude]
const valid = (node: LocationNode) => Number.isFinite(node.latitude) && Number.isFinite(node.longitude) && Math.abs(node.latitude) <= 90 && Math.abs(node.longitude) <= 180
const regionalColors = { green: '#69cda7', amber: '#e3a962', neutral: '#9baac7' }

function ViewControls({ positions }: { positions: LatLngTuple[] }) {
  const map = useMap()
  const fit = useCallback(() => {
    map.invalidateSize()
    if (positions.length) map.fitBounds(latLngBounds(positions), { padding: [32, 31], maxZoom: 7, animate: false })
    else map.setView([22.45, 74.8], 5)
  }, [map, positions])
  useEffect(() => {
    fit()
    const resize = new ResizeObserver(() => map.invalidateSize({ pan: false }))
    resize.observe(map.getContainer())
    return () => resize.disconnect()
  }, [map, fit])
  return <button className="map-fit map-tool" type="button" title="Fit map to data" aria-label="Fit map to data" onClick={fit}><Maximize size={15} /></button>
}

export function NetworkMap({ network, routes = noRoutes, blockedEdges = [], blockedNodes = [], affectedNodes = [], shipmentNodes = [], focusNode, regionalPins, showTransport = true, showNodes = true, compact }: Props) {
  const [tiles, setTiles] = useState(false)
  const [tileFailure, setTileFailure] = useState(false)
  const offline = !tiles || tileFailure
  const locations = useMemo(() => network.nodes.filter(valid), [network.nodes])
  const nodes = useMemo(() => new Map(locations.map((node) => [node.id, node])), [locations])
  const positions = useMemo(() => {
    if (focusNode && nodes.has(focusNode)) {
      const selected = routes[0]?.nodeIds.flatMap((id) => { const node = nodes.get(id); return node ? [point(node)] : [] }) ?? []
      return selected.length ? selected : [point(nodes.get(focusNode)!)]
    }
    return locations.length ? locations.map(point) : regionalPins?.map((pin) => pin.point) ?? []
  }, [locations, regionalPins, focusNode, nodes, routes])
  const cityAnchors = useMemo(() => Array.from(new Map(locations.map((node) => [node.city, node])).values()), [locations])
  const isBlocked = (id: string) => blockedNodes.includes(id)
  const routePoints = (ids: string[]) => ids.flatMap((id) => { const node = nodes.get(id); return node ? [point(node)] : [] })
  const current = new Set(shipmentNodes)

  const routesPalette = offline ? routeColors : streetRouteColors

  return <div className={`map-frame${compact ? ' map-compact' : ''}${offline ? '' : ' map-street'}`}>
    <MapContainer className="ops-map" center={[22.45, 74.8]} zoom={6} zoomSnap={.25} minZoom={3} maxZoom={13} zoomControl={false} scrollWheelZoom={false} attributionControl={false} aria-label="Interactive supply network map">
      {tiles && !tileFailure && <TileLayer url="https://tile.openstreetmap.org/{z}/{x}/{y}.png" eventHandlers={{ tileerror: () => setTileFailure(true) }} />}
      <Pane name="offline-basemap" style={{ zIndex: 250 }}>
        {offline && <GeoJSON data={regions as GeoJSON.FeatureCollection} style={(feature) => ({ color: '#4b515e', weight: .85, opacity: .9, fillColor: operational.has(feature?.properties.name) ? '#2c303a' : '#252831', fillOpacity: 1, interactive: false })} />}
      </Pane>
      {offline && !compact && regionLabels.map(({ name, position }) => <Marker key={name} position={position} keyboard={false} interactive={false} icon={divIcon({ className: 'region-map-label', html: name, iconSize: [125, 14], iconAnchor: [62, 7] })} />)}
      {showTransport && network.edges.map((edge) => {
        const from = nodes.get(edge.source), to = nodes.get(edge.target)
        if (!from || !to) return null
        const disrupted = blockedEdges.includes(edge.id) || isBlocked(edge.source) || isBlocked(edge.target) || isDisrupted(edge.status)
        if (from.city === to.city && !disrupted) return null
        return <Polyline key={edge.id} positions={[point(from), point(to)]} pathOptions={{ color: disrupted ? routesPalette.disrupted : routesPalette.original, weight: disrupted ? 2.7 : 1.3, opacity: disrupted ? .95 : .7, dashArray: disrupted ? '5 5' : undefined }}><Tooltip>{from.city} – {to.city}{disrupted ? ' · Disrupted' : ''}</Tooltip></Polyline>
      })}
      {routes.map((route) => <Polyline key={route.id} positions={routePoints(route.nodeIds)} pathOptions={{ color: routesPalette[route.tone], weight: route.tone === 'original' ? 2 : 3.7, opacity: .94, dashArray: ['original', 'disrupted', 'inventory'].includes(route.tone) ? '6 5' : undefined }}>
        {route.label && <Tooltip sticky>{route.label}</Tooltip>}
      </Polyline>)}
      {regionalPins?.map((pin) => <CircleMarker key={pin.id} center={pin.point} radius={pin.radius} pathOptions={{ color: regionalColors[pin.tone], weight: 2, fillColor: regionalColors[pin.tone], fillOpacity: .55 }}><Tooltip direction="top">{pin.label}</Tooltip><Popup><strong>{pin.label}</strong><br />{pin.detail}</Popup></CircleMarker>)}
      {showNodes && locations.map((node) => {
        const marker = nodeKind(node.type)
        const affected = affectedNodes.includes(node.id) || Boolean(node.business_id && affectedNodes.includes(node.business_id))
        const highlighted = isBlocked(node.id) || affected || node.id === focusNode
        return <Marker key={node.id} position={point(node)} icon={mapIcons[marker]} title={`${node.name}, ${node.city}`} alt={`${node.name}, ${node.city}`} zIndexOffset={highlighted ? 90 : 0}>
          <Popup><strong>{node.name}</strong><br />{title(node.type)} · {node.city}{isBlocked(node.id) ? ' · Blocked' : affected ? ' · Affected' : ''}</Popup>
        </Marker>
      })}
      {showNodes && cityAnchors.map((node) => <Marker key={node.city} position={point(node)} icon={divIcon({ className: 'map-marker-shell' })} keyboard={false} interactive={false} zIndexOffset={-300}><Tooltip className="city-map-label" direction="right" permanent offset={[9, -7]}>{node.city}</Tooltip></Marker>)}
      {[...new Set([...current, ...affectedNodes, ...blockedNodes, ...(focusNode ? [focusNode] : [])])].map((id) => {
        const node = nodes.get(id) ?? locations.find((candidate) => candidate.business_id === id)
        if (!node) return null
        const danger = isBlocked(id) || affectedNodes.includes(id)
        return <CircleMarker key={`${id}-ring`} center={point(node)} radius={id === focusNode ? 10 : 8} pathOptions={{ color: danger ? routesPalette.disrupted : routesPalette.remaining, weight: 2, fill: false, interactive: false }} />
      })}
      {focusNode && nodes.has(focusNode) && <Marker position={point(nodes.get(focusNode)!)} icon={truckIcon} title="Current shipment location" alt="Current shipment location" zIndexOffset={500}><Popup>Current position · {nodes.get(focusNode)!.name}</Popup></Marker>}
      <ViewControls positions={positions} /><ZoomControl position="bottomright" />
    </MapContainer>
    <button className="map-layer map-tool" type="button" aria-pressed={tiles && !tileFailure} title={tiles && !tileFailure ? 'Use offline basemap' : 'Try OpenStreetMap tiles'} onClick={() => { setTiles(!(tiles && !tileFailure)); setTileFailure(false) }}><Layers3 size={15} /><span>{tiles && !tileFailure ? 'Street map' : 'Offline map'}</span></button>
    {tileFailure && <span className="map-message" role="status">Street tiles unavailable. Offline map in use.</span>}
    <div className="map-credit">{tiles && !tileFailure ? <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap</a> : <a href="https://www.naturalearthdata.com/about/terms-of-use/" target="_blank" rel="noreferrer">Natural Earth</a>} · Schematic routes</div>
  </div>
}

export function MapLegend({ recovery, shipments, nodes = true }: { recovery?: boolean; shipments?: boolean; nodes?: boolean }) {
  return <div className="map-legend" aria-label="Map legend">
    {nodes && <>{Object.entries(nodeColors).map(([kind, color]) => <span key={kind}><i className={`legend-node map-node-${kind}`} style={{ backgroundColor: color }} />{kind === 'hub' ? 'Distribution hub' : title(kind)}</span>)}</>}
    {shipments && <span><i className="legend-ring" />Shipment position</span>}
    <span><i className="legend-line line-disrupted" />Disrupted connection</span>
    {recovery && <><span><i className="legend-line line-recovery" />Alternative route</span><span><i className="legend-line line-inventory" />Inventory transfer</span></>}
  </div>
}
