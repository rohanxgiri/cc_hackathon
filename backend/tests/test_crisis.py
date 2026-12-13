from fractions import Fraction

from app.services.disruption import run_crisis
from app.services.exposure import calculate_exposure
from app.services.inventory_bridge import bridge_options, useful_inventory_kg
from app.services.routing import recovery_routes


def _crisis(data, scenario_id):
    return run_crisis(data, data.scenarios[scenario_id].parameters, 7)


def test_flood_blocks_transport_and_detects_affected_shipments(supply):
    crisis = _crisis(supply, "flood-mumbai-pune")
    assert crisis.blocked_edges == {"e-mumbai-pune", "e-pune-mumbai"}
    assert crisis.result["affected_shipment_ids"] == ["sh-chakan-001", "sh-pune-001"]
    assert crisis.result["affected_business_ids"] == ["n-chakan", "n-pune"]
    impacts = {item["shipment_id"]: item for item in crisis.result["shipment_impacts"]}
    assert impacts["sh-pune-001"]["status"] == "stuck_in_transit"
    assert impacts["sh-pune-001"]["disrupted_eta_hours"] is None
    assert impacts["sh-pune-001"]["earliest_recovery_eta_hours"] == 58
    assert crisis.result["disrupted_loss_inr"] == 107_500


def test_diversion_starts_at_current_node_and_avoids_blocked_edges(supply):
    crisis = _crisis(supply, "flood-mumbai-pune")
    state = crisis.shipments["d-01-pune-steel"][0]
    routes = recovery_routes(supply, crisis.network, state, crisis.blocked_edges, crisis.blocked_nodes, crisis.horizon_hour)
    assert routes[0][0].node_ids == ("n-mumbai", "n-nashik", "n-chakan", "n-pune")
    assert set(routes[0][0].edge_ids).isdisjoint(crisis.blocked_edges)
    assert routes[0][0].capacity_kg == 620


def test_warehouse_closure_disconnects_node_without_dependency_shortcut(supply):
    crisis = _crisis(supply, "closure-mumbai-warehouse")
    assert crisis.network.reachable("n-mumbai", crisis.blocked_edges, crisis.blocked_nodes) == []
    assert "e-mumbai-pune" in crisis.blocked_edges
    impacts = {item["shipment_id"]: item for item in crisis.result["shipment_impacts"]}
    assert impacts["sh-pune-001"]["reason"] == "current_node_closed"
    assert impacts["sh-pune-001"]["earliest_recovery_eta_hours"] is None
    assert impacts["sh-chakan-001"]["earliest_recovery_eta_hours"] is None
    assert crisis.result["downstream_business_ids"] == ["n-chakan", "n-pune"]


def test_supplier_failure_cancels_future_dispatch_only(supply):
    crisis = _crisis(supply, "failure-surat-supplier")
    assert crisis.failed_nodes == {"n-surat"}
    assert "n-mumbai" in crisis.network.reachable("n-surat", crisis.blocked_edges, crisis.blocked_nodes)
    assert crisis.result["affected_shipment_ids"] == ["sh-chakan-001", "sh-vadodara-001"]
    assert crisis.shipments["d-01-pune-steel"][0].eta == 20


def test_breakdown_delays_original_and_allows_freight_transfer(supply):
    crisis = _crisis(supply, "breakdown-pune-truck")
    [impacted] = crisis.result["shipment_impacts"]
    assert impacted["original_eta_days"] == 0.8333
    assert impacted["disrupted_eta_hours"] == 92
    assert impacted["earliest_recovery_eta_hours"] == 26


def test_no_disruption_leaves_original_routes_and_no_demo_exposure(supply):
    crisis = _crisis(supply, "no-disruption")
    assert crisis.result["business_impacts"] == []
    assert crisis.result["affected_shipment_ids"] == []
    assert crisis.result["disrupted_loss_inr"] == 0


def test_shortage_and_bridge_cover_inventory_gap(supply):
    demand = supply.demands["d-01-pune-steel"]
    original_delivery = [(168, 700)]
    baseline = calculate_exposure(demand, 200, original_delivery, 192)
    assert baseline.shortage_units == 500 * 24
    assert baseline.downtime_hours == 120
    assert baseline.loss_paise == 2_750_000
    assert useful_inventory_kg(demand, 200, original_delivery, 36, 168) == 500
    recovered = calculate_exposure(demand, 200, [(36, 500), *original_delivery], 192)
    assert recovered.shortage_units == 0


def test_late_bridge_cannot_undo_elapsed_downtime(supply):
    demand = supply.demands["d-01-pune-steel"]
    assert useful_inventory_kg(demand, 200, [], 72, 168) == 400
    late = calculate_exposure(demand, 200, [(72, 500)], 168)
    assert late.shortage_units == 2400
    assert late.downtime_hours == Fraction(24)
    assert late.loss_paise == 550_000


def test_emergency_uses_compatible_grade_and_rejects_stainless(supply):
    crisis = _crisis(supply, "flood-mumbai-pune")
    demand = supply.demands["d-01-pune-steel"]
    offers, rejected = bridge_options(supply, crisis, demand, [], 1_000_000)
    assert any(item.lot.id == "inv-nashik-a572" for item in offers)
    assert any(item["resource_id"] == "inv-kolhapur-304" and "Incompatible" in item["reason"] for item in rejected)
    assert all(item.lot.material_id in {"steel-a36", "steel-a572"} for item in offers)
