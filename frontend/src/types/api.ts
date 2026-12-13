export type DataMode = 'mock' | 'api'

export interface Material {
  id: string
  name: string
  family: string
  grade: string
  compatible_material_ids: string[]
}

export interface Dashboard {
  total_businesses: number
  active_shipments: number
  affected_businesses: number
  disrupted_shipments: number
  available_inventory_kg: number
  emergency_inventory_kg?: number
  estimated_loss_inr: number
  fund_balance_inr: number
}

export interface LocationNode {
  id: string
  business_id?: string
  name: string
  type: string
  city: string
  latitude: number
  longitude: number
}

export interface Business extends LocationNode {
  state: string
  material_id: string
  inventory_kg: number
  daily_consumption_kg: number
  downtime_cost_per_day_inr: number
}

export interface NetworkEdge {
  id: string
  source: string
  target: string
  distance_km: number
  travel_days: number
  cost_inr: number
  capacity_kg: number
  status: string
}

export interface Network {
  nodes: LocationNode[]
  edges: NetworkEdge[]
  supply_dependencies?: Array<{ supplier_node_id?: string; manufacturer_node_id?: string; source?: string; target?: string }>
}

export interface Shipment {
  id: string
  origin_id: string
  destination_id: string
  current_node_id: string
  material_id: string
  quantity_kg: number
  planned_eta_days: number
  current_eta_days: number
  status: string
  route_node_ids: string[]
  current_eta_hours?: number | null
}

export interface MarketRow {
  state: string
  material_id: string
  supply_kg: number
  demand_kg: number
  surplus_kg: number
  shortage_kg: number
  material_name?: string
  grade?: string
  horizon_days?: number
  available_inventory_kg?: number
}

export interface Inventory {
  id: string
  business_id: string
  material_id: string
  available_kg: number
  reserved_kg: number
  unit_price_inr: number
  status: string
  node_id?: string
  exportable_kg?: number
}

export interface Scenario {
  id: string
  name: string
  type: string
  description: string
  affected_edge_ids: string[]
  affected_node_ids: string[]
  default_delay_days: number
}

export interface SimulateRequest {
  scenario_id: string
  severity: number
  additional_delay_days: number
}

export interface BusinessImpact {
  business_id: string
  demand_id?: string
  material_id?: string
  inventory_runway_days: number
  expected_eta_days: number
  expected_eta_hours?: number | null
  shortage_kg: number
  downtime_days: number
  estimated_loss_inr: number
}

export interface ShipmentImpact {
  shipment_id: string
  original_eta_days: number
  disrupted_eta_days: number
  current_node_id: string
  status: string
  reason?: string
  earliest_recovery_eta_hours?: number | null
}

export interface Simulation {
  simulation_id: string
  horizon_days?: number
  affected_business_ids: string[]
  affected_shipment_ids: string[]
  blocked_edge_ids: string[]
  blocked_node_ids: string[]
  baseline_loss_inr: number
  disrupted_loss_inr: number
  business_impacts: BusinessImpact[]
  shipment_impacts: ShipmentImpact[]
  downstream_business_ids?: string[]
  failed_supplier_node_ids?: string[]
}

export interface OptimizeRequest {
  simulation_id: string
  available_fund_inr: number
  allow_inventory_bridging: boolean
  allow_rerouting: boolean
  allow_shared_transport: boolean
}

export interface Allocation {
  business_id: string
  source_business_id: string
  material_id: string
  required_material_id?: string
  inventory_id?: string
  route_edge_ids?: string[]
  quantity_kg: number
  arrival_days: number
  procurement_cost_inr: number
  transport_cost_inr: number
  funding_assistance_inr: number
  estimated_loss_avoided_inr: number
  route_node_ids?: string[]
}

export interface RouteChange {
  shipment_id: string
  original_route_node_ids: string[]
  alternative_route_node_ids: string[]
  alternative_route_edge_ids?: string[]
  original_eta_days: number
  revised_eta_days: number
  additional_cost_inr: number
  funding_assistance_inr?: number | null
}

export interface RecoveryPlan {
  simulation_id: string
  solver_status: string
  baseline_loss_inr: number
  remaining_loss_inr: number
  recovery_cost_inr: number
  total_cost_inr: number
  net_loss_avoided_inr: number
  fund_used_inr: number
  businesses_recovered: number
  allocations: Allocation[]
  route_changes: RouteChange[]
  rejected_options: unknown[]
  explanation: string | string[]
  first_come_first_served?: Pick<RecoveryPlan, 'remaining_loss_inr' | 'recovery_cost_inr' | 'total_cost_inr' | 'net_loss_avoided_inr'>
}

export interface FundAllocation {
  business_id: string
  amount_inr: number
  demand_id?: string
  strategy?: string
  source_business_id?: string
  simulation_id?: string
}

export interface Fund {
  total_contributions_inr: number
  available_balance_inr: number
  reserved_amount_inr: number
  total_allocated_inr: number
  allocations: FundAllocation[]
}

export interface WorkspaceData {
  dashboard: Dashboard
  businesses: Business[]
  materials: Material[]
  network: Network
  shipments: Shipment[]
  market: MarketRow[]
  inventory: Inventory[]
  scenarios: Scenario[]
  fund: Fund
}

export interface SupplyApi {
  health(signal?: AbortSignal): Promise<{ status: string }>
  dashboard(signal?: AbortSignal, simulationId?: string): Promise<Dashboard>
  businesses(signal?: AbortSignal): Promise<Business[]>
  materials(signal?: AbortSignal): Promise<Material[]>
  network(signal?: AbortSignal, simulationId?: string): Promise<Network>
  shipments(signal?: AbortSignal, simulationId?: string): Promise<Shipment[]>
  market(signal?: AbortSignal): Promise<MarketRow[]>
  inventory(signal?: AbortSignal): Promise<Inventory[]>
  scenarios(signal?: AbortSignal): Promise<Scenario[]>
  fund(signal?: AbortSignal, simulationId?: string): Promise<Fund>
  simulate(request: SimulateRequest): Promise<Simulation>
  optimize(request: OptimizeRequest): Promise<RecoveryPlan>
  reset(): Promise<unknown>
}
