import assert from 'node:assert/strict'
import { test } from 'node:test'
import { legs } from '../src/mocks/network'
import { createMockApi } from '../src/services/mockApi'

const flood = { scenario_id: 'flood', severity: .75, additional_delay_days: 2 }

test('flood updates connected views and reset restores the original workspace', async () => {
  const api = createMockApi()
  const baseline = await api.dashboard()
  assert.equal(baseline.total_businesses, 35)
  assert.equal(baseline.active_shipments, 20)
  assert.equal(baseline.disrupted_shipments, 0)
  const simulation = await api.simulate(flood)
  const dashboard = await api.dashboard()
  assert.equal(dashboard.disrupted_shipments, simulation.affected_shipment_ids.length)
  assert.ok(dashboard.disrupted_shipments > 0)
  assert.deepEqual((await api.shipments()).filter((item) => /stuck/.test(item.status)).map((item) => item.id), simulation.affected_shipment_ids)
  assert.equal(dashboard.estimated_loss_inr, simulation.disrupted_loss_inr)
  assert.deepEqual((await api.network()).edges.filter((item) => item.status === 'blocked').map((item) => item.id).sort(), [...simulation.blocked_edge_ids].sort())
  await api.reset()
  assert.deepEqual(await api.dashboard(), baseline)
  assert.equal((await api.fund()).allocations.length, 0)
})

test('demo recovery uses compatible inventory, available capacity and a single loss baseline', async () => {
  const api = createMockApi()
  const simulation = await api.simulate(flood)
  const inventory = await api.inventory()
  const businesses = new Map((await api.businesses()).map((item) => [item.id, item]))
  const shipments = new Map((await api.shipments()).map((item) => [item.id, item]))
  const usedStock = new Map<string, number>()
  const usedCapacity = new Map<string, number>()
  const plan = await api.optimize({ simulation_id: simulation.simulation_id, available_fund_inr: 20000, allow_inventory_bridging: true, allow_rerouting: true, allow_shared_transport: true })
  assert.equal(plan.solver_status, 'feasible')
  assert.ok(plan.route_changes.length > 0)
  assert.ok(plan.allocations.length > 0)
  assert.ok(plan.net_loss_avoided_inr > 0)
  assert.equal(plan.fund_used_inr, 20000)
  assert.equal(plan.net_loss_avoided_inr, plan.baseline_loss_inr - plan.total_cost_inr)
  assert.ok(Math.abs(plan.total_cost_inr - plan.remaining_loss_inr - plan.recovery_cost_inr) <= .01)
  assert.equal((await api.fund()).total_allocated_inr, plan.fund_used_inr)

  const reservePath = (nodes: string[], quantity: number) => {
    assert.equal(legs(nodes).length, nodes.length - 1)
    for (const edge of legs(nodes)) {
      assert.ok(!simulation.blocked_edge_ids.includes(edge.id))
      const reserved = (usedCapacity.get(edge.id) ?? 0) + quantity
      assert.ok(reserved <= edge.capacity_kg)
      usedCapacity.set(edge.id, reserved)
    }
  }
  for (const route of plan.route_changes) {
    const shipment = shipments.get(route.shipment_id)!
    assert.equal(route.alternative_route_node_ids[0], shipment.current_node_id)
    assert.equal(route.alternative_route_node_ids.at(-1), shipment.destination_id)
    assert.ok(route.revised_eta_days < route.original_eta_days)
    reservePath(route.alternative_route_node_ids, shipment.quantity_kg)
  }
  for (const allocation of plan.allocations) {
    const lot = inventory.find((item) => item.business_id === allocation.source_business_id && item.material_id === allocation.material_id)!
    const reserved = (usedStock.get(lot.id) ?? 0) + allocation.quantity_kg
    assert.ok(reserved <= lot.available_kg)
    assert.equal(allocation.material_id, businesses.get(allocation.business_id)?.material_id)
    assert.ok(allocation.arrival_days < simulation.business_impacts.find((item) => item.business_id === allocation.business_id)!.expected_eta_days)
    usedStock.set(lot.id, reserved)
    reservePath(allocation.route_node_ids!, allocation.quantity_kg)
  }
})

test('zero severity leaves baseline intact and stale simulation IDs are rejected', async () => {
  const api = createMockApi()
  const simulation = await api.simulate({ ...flood, severity: 0 })
  assert.deepEqual(simulation.affected_shipment_ids, [])
  const controls = { available_fund_inr: 0, allow_inventory_bridging: false, allow_rerouting: false, allow_shared_transport: false }
  const plan = await api.optimize({ simulation_id: simulation.simulation_id, ...controls })
  assert.equal(plan.total_cost_inr, 0)
  await api.reset()
  await assert.rejects(api.optimize({ simulation_id: simulation.simulation_id, ...controls }), /expired/)
})
