import { businesses, businessById, edges, inventory, legs, market, materials, scenarios, shipments } from '../mocks/network'
import type { Allocation, Fund, NetworkEdge, OptimizeRequest, RecoveryPlan, RouteChange, SimulateRequest, Simulation, SupplyApi } from '../types/api'

const contributions = 1850000
const reserve = 250000
const round = (value: number) => Math.round(value * 100) / 100
const total = (values: number[]) => values.reduce((sum, value) => sum + value, 0)

interface Path {
  nodes: string[]
  edges: NetworkEdge[]
  days: number
  cost: number
}

function findRoute(source: string, target: string, feasibleEdges: NetworkEdge[]): Path | undefined {
  const pending: Path[] = [{ nodes: [source], edges: [], days: 0, cost: 0 }]
  const visited = new Set<string>()
  while (pending.length) {
    pending.sort((left, right) => left.days - right.days)
    const path = pending.shift()!
    const current = path.nodes.at(-1)!
    if (visited.has(current)) continue
    if (current === target) return path
    visited.add(current)
    for (const edge of feasibleEdges) {
      const next = edge.source === current ? edge.target : edge.target === current ? edge.source : undefined
      if (next && !visited.has(next)) {
        pending.push({ nodes: [...path.nodes, next], edges: [...path.edges, edge], days: path.days + edge.travel_days, cost: path.cost + edge.cost_inr })
      }
    }
  }
}

function simulate(request: SimulateRequest, sequence: number): Simulation {
  const scenario = scenarios.find((item) => item.id === request.scenario_id)
  if (!scenario) throw new Error('Choose a scenario from the available list.')
  if (!Number.isFinite(request.severity) || request.severity < 0 || request.severity > 1 || !Number.isFinite(request.additional_delay_days) || request.additional_delay_days < 0) {
    throw new Error('Severity must be between 0 and 100%, with a non-negative additional delay.')
  }
  const scope = <T,>(items: T[]) => items.slice(0, Math.ceil(items.length * request.severity))
  const blocked_edge_ids = scope(scenario.affected_edge_ids)
  const blocked_node_ids = scope(scenario.affected_node_ids)
  const delay = scenario.default_delay_days * request.severity + request.additional_delay_days
  const shipment_impacts: Simulation['shipment_impacts'] = []
  const business_impacts: Simulation['business_impacts'] = []
  for (const shipment of shipments) {
    const remaining = shipment.route_node_ids.slice(shipment.route_node_ids.indexOf(shipment.current_node_id))
    const waitsForDispatch = blocked_node_ids.includes(shipment.origin_id) && shipment.current_node_id === shipment.origin_id
    if (!waitsForDispatch && !remaining.some((node) => blocked_node_ids.includes(node)) && !legs(remaining).some((edge) => blocked_edge_ids.includes(edge.id))) continue
    const factory = businessById.get(shipment.destination_id)!
    const expected_eta_days = round(shipment.planned_eta_days + delay)
    const inventory_runway_days = factory.inventory_kg / factory.daily_consumption_kg
    const downtime_days = Math.max(0, expected_eta_days - inventory_runway_days)
    shipment_impacts.push({ shipment_id: shipment.id, original_eta_days: shipment.planned_eta_days, disrupted_eta_days: expected_eta_days, current_node_id: shipment.current_node_id, status: 'stuck_in_transit' })
    business_impacts.push({ business_id: factory.id, inventory_runway_days: round(inventory_runway_days), expected_eta_days, shortage_kg: round(downtime_days * factory.daily_consumption_kg), downtime_days: round(downtime_days), estimated_loss_inr: round(downtime_days * factory.downtime_cost_per_day_inr) })
  }
  return {
    simulation_id: `demo-${sequence}`, affected_business_ids: business_impacts.map((impact) => impact.business_id),
    affected_shipment_ids: shipment_impacts.map((impact) => impact.shipment_id), blocked_edge_ids, blocked_node_ids,
    baseline_loss_inr: round(total(shipments.map((item) => {
      const factory = businessById.get(item.destination_id)!
      return Math.max(0, item.planned_eta_days - factory.inventory_kg / factory.daily_consumption_kg) * factory.downtime_cost_per_day_inr
    }))),
    disrupted_loss_inr: round(total(business_impacts.map((impact) => impact.estimated_loss_inr))), business_impacts, shipment_impacts,
  }
}

function optimize(request: OptimizeRequest, simulation: Simulation): RecoveryPlan {
  if (!Number.isFinite(request.available_fund_inr) || request.available_fund_inr < 0) throw new Error('Enter a non-negative budget for financial assistance.')
  const available = Math.min(contributions - reserve, request.available_fund_inr)
  const allocations: Allocation[] = []
  const route_changes: RouteChange[] = []
  const rejected_options: string[] = []
  const stock = new Map(inventory.map((item) => [item.id, item.available_kg]))
  const openEdges = edges.filter((edge) => !simulation.blocked_edge_ids.includes(edge.id) && !simulation.blocked_node_ids.some((id) => id === edge.source || id === edge.target))
  const capacity = new Map(openEdges.map((edge) => [edge.id, edge.capacity_kg]))
  const consumeCapacity = (path: Path, kg: number) => path.edges.forEach((edge) => capacity.set(edge.id, (capacity.get(edge.id) ?? 0) - kg))
  const shipmentsByBusiness = new Map(shipments.map((item) => [item.destination_id, item]))
  let aidUsed = 0
  let remainingLoss = 0
  let businesses_recovered = 0

  for (const impact of [...simulation.business_impacts].sort((a, b) => b.estimated_loss_inr - a.estimated_loss_inr)) {
    const factory = businessById.get(impact.business_id)!
    const shipment = shipmentsByBusiness.get(factory.id)!
    const runway = factory.inventory_kg / factory.daily_consumption_kg
    let arrival = impact.expected_eta_days
    let shortageDays = Math.max(0, arrival - runway)
    if (request.allow_rerouting) {
      const alternative = findRoute(shipment.current_node_id, factory.id, openEdges.filter((edge) => (capacity.get(edge.id) ?? 0) >= shipment.quantity_kg))
      if (alternative) {
        const revisedArrival = alternative.days + .35
        const revisedShortage = Math.max(0, revisedArrival - runway)
        const additionalCost = 2500 + alternative.cost
        const isEconomic = (shortageDays - revisedShortage) * factory.downtime_cost_per_day_inr > additionalCost
        // A small late reroute can leave usable room for a bridge shipment.
        if (revisedArrival < arrival && isEconomic) {
          consumeCapacity(alternative, shipment.quantity_kg)
          route_changes.push({ shipment_id: shipment.id, original_route_node_ids: [...shipment.route_node_ids], alternative_route_node_ids: alternative.nodes, original_eta_days: arrival, revised_eta_days: round(revisedArrival), additional_cost_inr: additionalCost })
          arrival = revisedArrival
          shortageDays = revisedShortage
        } else if (shortageDays > 0) rejected_options.push(`${shipment.id}: the fastest available diversion would not offset its added transport cost.`)
      } else if (shortageDays > 0) rejected_options.push(`${shipment.id}: no open diversion can carry the full load from its current position.`)
    }

    if (request.allow_inventory_bridging && shortageDays > 0) {
      const candidates = inventory.flatMap((lot) => {
        if (lot.material_id !== factory.material_id || simulation.blocked_node_ids.includes(lot.business_id)) return []
        const path = findRoute(lot.business_id, factory.id, openEdges.filter((edge) => (capacity.get(edge.id) ?? 0) >= 1))
        if (!path) return []
        const bridgeArrival = path.days + .20
        const usefulDays = arrival - Math.max(runway, bridgeArrival)
        if (usefulDays <= 0) return []
        const quantity = Math.min(Math.ceil(usefulDays * factory.daily_consumption_kg), stock.get(lot.id) ?? 0, ...path.edges.map((edge) => capacity.get(edge.id) ?? 0))
        if (quantity <= 0) return []
        const savedDays = Math.min(usefulDays, quantity / factory.daily_consumption_kg)
        const savings = savedDays * factory.downtime_cost_per_day_inr
        const transport = Math.round(request.allow_shared_transport ? 550 + path.cost * Math.max(.15, quantity / 5000) : path.cost + 1400)
        const procurement = quantity * lot.unit_price_inr
        return [{ lot, path, bridgeArrival, quantity, savedDays, savings, transport, procurement, net: savings - transport - procurement }]
      }).sort((left, right) => right.net - left.net)
      const best = candidates[0]
      if (best?.net > 0) {
        consumeCapacity(best.path, best.quantity)
        stock.set(best.lot.id, (stock.get(best.lot.id) ?? 0) - best.quantity)
        const funding = Math.min(available - aidUsed, 65000, Math.round((best.transport + best.procurement) * .60))
        aidUsed += funding
        allocations.push({ business_id: factory.id, source_business_id: best.lot.business_id, material_id: factory.material_id, quantity_kg: best.quantity, arrival_days: round(best.bridgeArrival), route_node_ids: best.path.nodes, procurement_cost_inr: best.procurement, transport_cost_inr: best.transport, funding_assistance_inr: funding, estimated_loss_avoided_inr: round(best.savings) })
        shortageDays = Math.max(0, shortageDays - best.savedDays)
      } else rejected_options.push(`${factory.name}: no compatible bridge can arrive in time and avoid enough losses to cover its cost.`)
    }

    if (impact.estimated_loss_inr > 0 && shortageDays < .0001) businesses_recovered += 1
    remainingLoss += shortageDays * factory.downtime_cost_per_day_inr
  }

  const recoveryCost = total([...route_changes.map((route) => route.additional_cost_inr), ...allocations.map((item) => item.procurement_cost_inr + item.transport_cost_inr)])
  const totalCost = round(remainingLoss + recoveryCost)
  return {
    simulation_id: simulation.simulation_id, solver_status: 'feasible', baseline_loss_inr: simulation.disrupted_loss_inr,
    remaining_loss_inr: round(remainingLoss), recovery_cost_inr: round(recoveryCost), total_cost_inr: totalCost,
    net_loss_avoided_inr: round(simulation.disrupted_loss_inr - totalCost), fund_used_inr: round(aidUsed), businesses_recovered,
    allocations, route_changes, rejected_options,
    explanation: [
      'The demo planner prioritises the most exposed businesses and reserves each road leg and inventory lot as it selects actions. This is a feasible plan produced by a heuristic.',
      'The planner evaluates bridges after the revised shipment ETA, so the same production loss is counted only once. Fund payouts offset participant expenses and are excluded from network-wide savings.',
    ],
  }
}

export function createMockApi(): SupplyApi {
  let active: Simulation | undefined
  let plan: RecoveryPlan | undefined
  let sequence = 0

  const fund = (): Fund => ({
    total_contributions_inr: contributions, available_balance_inr: round(contributions - reserve - (plan?.fund_used_inr ?? 0)),
    reserved_amount_inr: reserve, total_allocated_inr: plan?.fund_used_inr ?? 0,
    allocations: (plan?.allocations ?? []).filter((item) => item.funding_assistance_inr > 0).map((item) => ({ business_id: item.business_id, source_business_id: item.source_business_id, amount_inr: item.funding_assistance_inr, simulation_id: active?.simulation_id })),
  })
  const currentInventory = () => inventory.map((item) => {
    const allocated = total((plan?.allocations ?? []).filter((action) => action.source_business_id === item.business_id && action.material_id === item.material_id).map((action) => action.quantity_kg))
    const available_kg = active?.blocked_node_ids.includes(item.business_id) ? 0 : item.available_kg - allocated
    return { ...item, available_kg, reserved_kg: item.reserved_kg + allocated, status: available_kg > 0 ? 'available' : 'unavailable' }
  })
  return {
    health: async () => ({ status: 'ok' }),
    dashboard: async () => ({
      total_businesses: businesses.length, active_shipments: shipments.length,
      affected_businesses: active?.affected_business_ids.length ?? 0, disrupted_shipments: active?.affected_shipment_ids.length ?? 0,
      available_inventory_kg: total(currentInventory().map((item) => item.available_kg)),
      estimated_loss_inr: active?.disrupted_loss_inr ?? 0, fund_balance_inr: fund().available_balance_inr,
    }),
    businesses: async () => businesses,
    materials: async () => Object.entries(materials).map(([id, item]) => ({ id, name: item.name, family: id, grade: item.specification, compatible_material_ids: [] })),
    network: async () => ({ nodes: businesses.map(({ id, name, type, city, latitude, longitude }) => ({ id, name, type, city, latitude, longitude })), edges: edges.map((edge) => active?.blocked_edge_ids.includes(edge.id) ? { ...edge, status: 'blocked' } : edge) }),
    shipments: async () => shipments.map((shipment) => {
      const impact = active?.shipment_impacts.find((item) => item.shipment_id === shipment.id)
      return impact ? { ...shipment, status: impact.status, current_eta_days: impact.disrupted_eta_days, current_node_id: impact.current_node_id } : shipment
    }),
    market: async () => market.map((row) => {
      const supply_kg = total(currentInventory().filter((item) => item.material_id === row.material_id && businessById.get(item.business_id)?.state === row.state).map((item) => item.available_kg))
      return { ...row, supply_kg, surplus_kg: Math.max(0, supply_kg - row.demand_kg), shortage_kg: Math.max(0, row.demand_kg - supply_kg) }
    }),
    inventory: async () => currentInventory(),
    scenarios: async () => scenarios,
    fund: async () => fund(),
    simulate: async (request) => {
      const result = simulate(request, ++sequence)
      active = result
      plan = undefined
      return result
    },
    optimize: async (request) => {
      if (!active || active.simulation_id !== request.simulation_id) throw new Error('The simulation has expired. Run a new scenario before generating a plan.')
      plan = optimize(request, active)
      return plan
    },
    reset: async () => { active = undefined; plan = undefined; return { status: 'ok' } },
  }
}
