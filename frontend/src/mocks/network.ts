import type { Business, Inventory, MarketRow, NetworkEdge, Scenario, Shipment } from '../types/api'

export const materials = {
  steel: { name: 'Mild steel', specification: 'IS 2062 E250 · hot-rolled industrial steel', price: 62 },
  polymer: { name: 'HDPE resin', specification: 'Injection grade · PE100 high-density polyethylene', price: 96 },
  aluminium: { name: 'Aluminium billet', specification: '6063 alloy · extrusion grade', price: 214 },
}

export const cities = [
  { id: 'amd', city: 'Ahmedabad', state: 'Gujarat', latitude: 23.0225, longitude: 72.5714 },
  { id: 'vad', city: 'Vadodara', state: 'Gujarat', latitude: 22.3072, longitude: 73.1812 },
  { id: 'sur', city: 'Surat', state: 'Gujarat', latitude: 21.1702, longitude: 72.8311 },
  { id: 'mum', city: 'Mumbai', state: 'Maharashtra', latitude: 19.076, longitude: 72.8777 },
  { id: 'pun', city: 'Pune', state: 'Maharashtra', latitude: 18.5204, longitude: 73.8567 },
  { id: 'nas', city: 'Nashik', state: 'Maharashtra', latitude: 19.9975, longitude: 73.7898 },
  { id: 'ind', city: 'Indore', state: 'Madhya Pradesh', latitude: 22.7196, longitude: 75.8577 },
  { id: 'bho', city: 'Bhopal', state: 'Madhya Pradesh', latitude: 23.2599, longitude: 77.4126 },
  { id: 'uda', city: 'Udaipur', state: 'Rajasthan', latitude: 24.5854, longitude: 73.7125 },
  { id: 'jai', city: 'Jaipur', state: 'Rajasthan', latitude: 26.9124, longitude: 75.7873 },
]

type MaterialId = keyof typeof materials
const supplierMaterials: MaterialId[] = ['polymer', 'steel', 'steel', 'aluminium', 'polymer', 'steel', 'aluminium', 'polymer', 'steel', 'aluminium']
const supplierNames = ['Veyra Polymers', 'Dharvik Steelworks', 'Suryava Metals', 'Nivora Alloys', 'Torvan Resins', 'Kavira Steel', 'Malvek Alloys', 'Aarvik Polymers', 'Aravex Metals', 'Maruvan Alloys']
const factoryNames = ['Nerava Packaging', 'Astrava Components', 'Rivanta Pumps', 'Indrava Fabrication', 'Vistara Formworks', 'Keshvik Castings', 'Konava Electricals', 'Sagarva Stampings', 'Tavish Auto Systems', 'Merava Motion', 'Northvale Equipment', 'Vanara Tooling', 'Malvanta Manufacturing', 'Avika Process Systems', 'Betra Packaging', 'Vindrel Machinery', 'Avarik Engineering', 'Mewarva Extrusions', 'Kesara Enclosures', 'Ratnav Containers']
const hubCities = new Map([[0, 'Sabarmati Distribution'], [2, 'Tapi Consolidation Hub'], [5, 'Godavari Transit Depot'], [6, 'Malwa Distribution'], [9, 'Aravali Transit Depot']])

interface PlannedRoute {
  origin: number
  via: number[]
}

// Two inbound shipments per city. Each path starts at a material-compatible supplier.
const plannedRoutes: PlannedRoute[] = [
  { origin: 8, via: [] }, { origin: 2, via: [1] },
  { origin: 0, via: [] }, { origin: 6, via: [] },
  { origin: 1, via: [] }, { origin: 5, via: [] },
  { origin: 5, via: [] }, { origin: 2, via: [5] },
  { origin: 0, via: [1, 2, 5] }, { origin: 3, via: [5] },
  { origin: 2, via: [] }, { origin: 3, via: [] },
  { origin: 1, via: [] }, { origin: 3, via: [5] },
  { origin: 1, via: [6] }, { origin: 9, via: [6] },
  { origin: 6, via: [] }, { origin: 9, via: [] },
  { origin: 8, via: [] }, { origin: 7, via: [] },
]

const suppliers: Business[] = cities.map((city, index) => ({
  ...city, id: `sup-${city.id}`, name: supplierNames[index], type: 'supplier', material_id: supplierMaterials[index],
  inventory_kg: 7900 + index * 950, daily_consumption_kg: 0, downtime_cost_per_day_inr: 0,
}))

const hubs: Business[] = Array.from(hubCities, ([index, name], hubIndex) => ({
  ...cities[index], id: `hub-${cities[index].id}`, name, type: hubIndex % 3 === 0 ? 'distribution_hub' : 'warehouse',
  latitude: cities[index].latitude - .055, longitude: cities[index].longitude + .085,
  material_id: (['steel', 'polymer', 'aluminium', 'steel', 'polymer'] as const)[hubIndex],
  inventory_kg: 4900 + hubIndex * 1100, daily_consumption_kg: 0, downtime_cost_per_day_inr: 0,
}))

const factories: Business[] = factoryNames.map((name, index) => {
  const city = cities[Math.floor(index / 2)]
  const side = index % 2 ? 1 : -1
  const daily = 520 + (index % 5) * 140
  return {
    ...city, id: `mfg-${city.id}-${index % 2 + 1}`, name, type: 'manufacturer',
    latitude: city.latitude + side * .10, longitude: city.longitude + side * .14,
    material_id: supplierMaterials[plannedRoutes[index].origin], inventory_kg: daily * (2.2 + (index % 4) * .35),
    daily_consumption_kg: daily, downtime_cost_per_day_inr: 165000 + (index % 6) * 35000,
  }
})

export const businesses = [...suppliers, ...factories, ...hubs]
export const businessById = new Map(businesses.map((business) => [business.id, business]))
const anchor = (index: number) => hubCities.has(index) ? `hub-${cities[index].id}` : suppliers[index].id
const edgeId = (from: string, to: string) => `road-${[from, to].sort().join('--')}`
const makeEdge = (from: string, to: string, km: number): NetworkEdge => ({
  id: edgeId(from, to), source: from, target: to, distance_km: km,
  travel_days: Math.round((.12 + km / 550) * 100) / 100, cost_inr: 450 + km * 18,
  capacity_kg: km < 30 ? 20000 : 18000 + (km % 5) * 2000, status: 'open',
})

const corridors = [
  [0, 1, 113], [0, 8, 261], [0, 5, 470], [1, 2, 153], [1, 6, 348], [1, 5, 413],
  [2, 5, 243], [2, 3, 285], [3, 5, 168], [3, 4, 150], [4, 5, 213], [4, 6, 593],
  [5, 6, 414], [6, 7, 194], [6, 8, 391], [6, 9, 568], [7, 9, 598], [8, 9, 396],
]
export const edges = [
  ...corridors.map(([from, to, km]) => makeEdge(anchor(from), anchor(to), km)),
  ...suppliers.flatMap((supplier, index) => supplier.id === anchor(index) ? [] : [makeEdge(supplier.id, anchor(index), 14)]),
  ...factories.map((factory, index) => makeEdge(anchor(Math.floor(index / 2)), factory.id, 18 + index % 6)),
]
const edgeById = new Map(edges.map((edge) => [edge.id, edge]))

export function legs(route: string[]): NetworkEdge[] {
  return route.slice(1).flatMap((target, index) => edgeById.get(edgeId(route[index], target)) ?? [])
}

export const shipments: Shipment[] = factories.map((factory, index) => {
  const { origin, via } = plannedRoutes[index]
  const route = Array.from(new Set([suppliers[origin].id, anchor(origin), ...via.map(anchor), anchor(Math.floor(index / 2)), factory.id]))
  const hasReachedHub = index !== 17 && hubCities.has(origin)
  const currentIdx = hasReachedHub ? 1 : 0
  const eta = Math.max(.4, legs(route.slice(currentIdx)).reduce((days, edge) => days + edge.travel_days, 0))
  return {
    id: `SHP-${String(index + 1).padStart(3, '0')}`, origin_id: route[0], destination_id: factory.id,
    current_node_id: route[currentIdx], material_id: factory.material_id, quantity_kg: 4500 + index % 7 * 450,
    planned_eta_days: eta, current_eta_days: eta, status: 'in_transit', route_node_ids: route,
  }
})

export const inventory: Inventory[] = [...suppliers, ...hubs].map((business, index) => ({
  id: `inv-${business.id}`, business_id: business.id, material_id: business.material_id,
  available_kg: business.inventory_kg, reserved_kg: index % 4 * 260,
  unit_price_inr: materials[business.material_id as MaterialId].price + index % 5 * 2, status: 'available',
}))

export const planningDays = 7
export const market: MarketRow[] = [...new Set(cities.map((city) => city.state))].flatMap((state) =>
  Object.keys(materials).map((material_id) => {
    const supply_kg = inventory.filter((lot) => lot.material_id === material_id && businessById.get(lot.business_id)?.state === state)
      .reduce((total, lot) => total + lot.available_kg, 0)
    const demand_kg = factories.filter((factory) => factory.state === state && factory.material_id === material_id)
      .reduce((total, factory) => total + factory.daily_consumption_kg * planningDays, 0)
    return { state, material_id, supply_kg, demand_kg, surplus_kg: Math.max(0, supply_kg - demand_kg), shortage_kg: Math.max(0, demand_kg - supply_kg) }
  }))

export const scenarios: Scenario[] = [
  { id: 'flood', name: 'Flood', type: 'flood', description: 'Heavy flooding closes corridors between Gujarat, Maharashtra and Madhya Pradesh, delaying inbound raw materials.', affected_edge_ids: [[2, 5], [3, 5], [1, 6], [2, 3]].map(([from, to]) => edgeId(anchor(from), anchor(to))), affected_node_ids: [], default_delay_days: 3.5 },
  { id: 'vehicle_breakdown', name: 'Vehicle breakdown', type: 'vehicle_breakdown', description: 'A breakdown stops freight along the Mumbai–Pune and Pune–Nashik connections.', affected_edge_ids: [edgeId(anchor(3), anchor(4)), edgeId(anchor(4), anchor(5))], affected_node_ids: [], default_delay_days: 2 },
  { id: 'warehouse_closure', name: 'Warehouse closure', type: 'warehouse_closure', description: 'The Nashik transit depot suspends operations and freight on its approach must wait or divert.', affected_edge_ids: [], affected_node_ids: [anchor(5)], default_delay_days: 4 },
  { id: 'supplier_failure', name: 'Supplier failure', type: 'supplier_failure', description: 'Maruvan Alloys and its Jaipur dispatch point halt operations, interrupting aluminium deliveries.', affected_edge_ids: [], affected_node_ids: [suppliers[9].id, anchor(9)], default_delay_days: 5 },
  { id: 'road_closure', name: 'Road closure', type: 'road_closure', description: 'Scheduled bridge repairs close the primary Ahmedabad–Vadodara freight corridor.', affected_edge_ids: [edgeId(anchor(0), anchor(1))], affected_node_ids: [], default_delay_days: 3 },
]
