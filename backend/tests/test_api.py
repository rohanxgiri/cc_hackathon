from concurrent.futures import ThreadPoolExecutor

import pytest
from sqlalchemy import func, select

from app import models

BASE = "/api/v1"


def _post(client, path, body, expected=200):
    result = client.post(BASE + path, json=body)
    assert result.status_code == expected, result.text
    return result.json()


def _flood(client):
    return _post(client, "/simulate", {
        "scenario_id": "flood-mumbai-pune", "severity": 1, "additional_delay_days": 0,
    }, 201)


def test_frontend_workspace_contract_and_openapi(client):
    endpoints = {
        "/health": {"status": str},
        "/dashboard": {"total_businesses": int, "active_shipments": int, "affected_businesses": int,
                       "disrupted_shipments": int, "available_inventory_kg": int, "emergency_inventory_kg": int,
                       "estimated_loss_inr": (int, float),
                       "fund_balance_inr": (int, float)},
        "/businesses": {"id": str, "name": str, "type": str, "city": str, "state": str, "material_id": str,
                        "inventory_kg": int, "daily_consumption_kg": int, "latitude": (int, float),
                        "longitude": (int, float), "downtime_cost_per_day_inr": (int, float)},
        "/network": {"nodes": list, "edges": list},
        "/shipments": {"id": str, "origin_id": str, "destination_id": str, "current_node_id": str, "material_id": str,
                       "quantity_kg": int, "planned_eta_days": (int, float), "current_eta_days": (int, float),
                       "status": str, "route_node_ids": list},
        "/market": {"state": str, "material_id": str, "supply_kg": int, "demand_kg": int, "surplus_kg": int,
                    "shortage_kg": int},
        "/inventory": {"id": str, "business_id": str, "material_id": str, "available_kg": int, "reserved_kg": int,
                       "unit_price_inr": (int, float), "status": str},
        "/scenarios": {"id": str, "name": str, "type": str, "description": str, "affected_edge_ids": list,
                       "affected_node_ids": list, "default_delay_days": (int, float)},
        "/fund": {"total_contributions_inr": (int, float), "available_balance_inr": (int, float),
                  "reserved_amount_inr": (int, float), "total_allocated_inr": (int, float), "allocations": list},
    }
    openapi = client.get("/openapi.json").json()
    for path, fields in endpoints.items():
        response = client.get(BASE + path)
        assert response.status_code == 200
        body = response.json()
        row = body[0] if isinstance(body, list) else body
        assert all(isinstance(row[key], kind) for key, kind in fields.items())
        assert BASE + path in openapi["paths"]
    dashboard = client.get(BASE + "/dashboard").json()
    lots = client.get(BASE + "/inventory").json()
    assert dashboard["emergency_inventory_kg"] == sum(lot["exportable_kg"] for lot in lots)
    assert dashboard["emergency_inventory_kg"] < dashboard["available_inventory_kg"]


def test_simulation_and_recovery_contract_and_reset(client):
    initial = client.get(BASE + "/network").json()
    simulation = _flood(client)
    simulation_id = simulation["simulation_id"]
    assert set(simulation) >= {
        "affected_business_ids", "affected_shipment_ids", "blocked_edge_ids", "blocked_node_ids",
        "baseline_loss_inr", "disrupted_loss_inr", "business_impacts", "shipment_impacts",
    }
    assert set(simulation["business_impacts"][0]) >= {
        "business_id", "inventory_runway_days", "expected_eta_days", "shortage_kg", "downtime_days", "estimated_loss_inr",
    }
    assert set(simulation["shipment_impacts"][0]) >= {
        "shipment_id", "original_eta_days", "disrupted_eta_days", "current_node_id", "status",
    }
    assert client.get(BASE + f"/simulations/{simulation_id}").json() == simulation
    assert client.get(BASE + f"/simulations/{simulation_id}/recovery").status_code == 404
    body = {"simulation_id": simulation_id, "available_fund_inr": 6_000,
            "allow_inventory_bridging": True, "allow_rerouting": True, "allow_shared_transport": True}
    result = _post(client, "/recovery/optimize", body)
    assert set(result) >= {
        "simulation_id", "solver_status", "baseline_loss_inr", "remaining_loss_inr", "recovery_cost_inr",
        "total_cost_inr", "net_loss_avoided_inr", "fund_used_inr", "businesses_recovered", "allocations",
        "route_changes", "rejected_options", "explanation",
    }
    assert client.get(BASE + f"/simulations/{simulation_id}/recovery").json() == result
    scoped_fund = client.get(BASE + "/fund", params={"simulation_id": simulation_id}).json()
    assert scoped_fund["total_allocated_inr"] == result["fund_used_inr"]
    assert client.get(BASE + "/fund").json()["total_allocated_inr"] == 0
    scoped_network = client.get(BASE + "/network", params={"simulation_id": simulation_id}).json()
    assert {edge["id"] for edge in scoped_network["edges"] if edge["status"] == "blocked"} == set(simulation["blocked_edge_ids"])
    assert client.get(BASE + "/network").json() == initial
    assert _post(client, "/reset", None)["deleted_simulations"] == 1
    assert client.get(BASE + f"/simulations/{simulation_id}").status_code == 404
    with client.app.state.session_factory() as session:
        for model in (models.BusinessImpact, models.RecoveryPlan, models.InventoryAllocation,
                      models.TransportationAllocation, models.FundAllocation):
            assert session.scalar(select(func.count()).select_from(model)) == 0
    assert client.get(BASE + "/network").json() == initial


def test_repeated_and_concurrent_recovery_keeps_one_set_of_allocations(client):
    simulation_id = _flood(client)["simulation_id"]
    with ThreadPoolExecutor(2) as workers:
        results = list(workers.map(
            lambda available: _post(client, "/recovery/optimize",
                                    {"simulation_id": simulation_id, "available_fund_inr": available}),
            [0, 6_000],
        ))
    saved = client.get(BASE + f"/simulations/{simulation_id}/recovery").json()
    assert saved in results
    with client.app.state.session_factory() as session:
        for model, count in (
            (models.RecoveryPlan, len(saved["plans"])),
            (models.InventoryAllocation, len(saved["allocations"])),
            (models.TransportationAllocation, sum(len(plan["transportation_kg"]) for plan in saved["plans"])),
            (models.FundAllocation, len(saved["fund_allocations"])),
        ):
            assert session.scalar(select(func.count()).select_from(model)) == count


def test_fund_stress_keeps_funds_simulated_and_per_run(client):
    simulation_id = _flood(client)["simulation_id"]
    cases = _post(client, "/fund/stress-test", {"simulation_id": simulation_id, "reserve_percentages": [0, 100]})
    empty, full = cases
    assert empty["fund_used_inr"] == 0
    assert empty["total_cost_inr"] > full["total_cost_inr"]
    assert empty["funding_gap_to_full_reserve_plan_inr"] == full["fund_used_inr"]
    assert full["funding_gap_to_full_reserve_plan_inr"] == 0
    assert client.get(BASE + f"/simulations/{simulation_id}/recovery").status_code == 404


def test_funded_diversions_are_reconciled_with_the_fund_ledger(client):
    simulation = _flood(client)
    simulation_id = simulation["simulation_id"]
    plan = _post(client, "/recovery/optimize", {
        "simulation_id": simulation_id, "available_fund_inr": 6000, "allow_inventory_bridging": False,
    })
    assert plan["allocations"] == []
    assert plan["fund_used_inr"] > 0
    assert sum(route["funding_assistance_inr"] for route in plan["route_changes"]) == pytest.approx(plan["fund_used_inr"])
    assert all(0 <= route["funding_assistance_inr"] <= route["additional_cost_inr"] for route in plan["route_changes"])
    assert plan["net_loss_avoided_inr"] == pytest.approx(simulation["disrupted_loss_inr"] - plan["total_cost_inr"])
    assert client.get(BASE + f"/simulations/{simulation_id}/recovery").json() == plan
    fund = client.get(BASE + "/fund", params={"simulation_id": simulation_id}).json()
    assert sum(item["amount_inr"] for item in fund["allocations"]) == pytest.approx(plan["fund_used_inr"])


def test_simulated_contributions_are_idempotent_and_require_membership(client):
    body = {"contribution_id": "contribution-test", "business_id": "n-nashik", "amount_inr": "125.50"}
    baseline = client.get(BASE + "/fund").json()
    expected = {"contribution_id": "contribution-test", "business_id": "n-nashik", "amount_inr": 125.50}
    assert _post(client, "/fund/contributions", body) == expected
    assert _post(client, "/fund/contributions", body) == expected
    _post(client, "/fund/contributions", {**body, "amount_inr": "145.00"}, 409)
    _post(client, "/fund/contributions", {**body, "business_id": "n-indore"}, 422)
    updated = client.get(BASE + "/fund").json()
    assert updated["available_balance_inr"] == baseline["available_balance_inr"] + 125.50


@pytest.mark.parametrize("scenario_id", [
    "breakdown-pune-truck", "closure-mumbai-warehouse", "failure-surat-supplier",
    "flood-mumbai-pune", "no-disruption",
])
def test_preset_runs_with_default_controls(client, scenario_id):
    simulation = _post(client, "/simulate", {"scenario_id": scenario_id}, 201)
    result = _post(client, "/recovery/optimize", {"simulation_id": simulation["simulation_id"]})
    assert result["solver_status"] == "OPTIMAL"


def test_cors_and_validation(client):
    response = client.options(BASE + "/simulate", headers={
        "Origin": "http://localhost:5173", "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "Content-Type",
    })
    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == "http://localhost:5173"
    preview = client.options(BASE + "/simulate", headers={
        "Origin": "http://127.0.0.1:4173", "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "Content-Type",
    })
    assert preview.status_code == 200
    assert preview.headers["access-control-allow-origin"] == "http://127.0.0.1:4173"
    _post(client, "/simulate", {"scenario_id": "missing"}, 404)
    _post(client, "/simulate", {"scenario_id": "no-disruption", "severity": 5}, 422)
    _post(client, "/simulate", {"disruption": {"type": "flood", "edge_ids": ["missing"]}}, 422)
    _post(client, "/simulate", {"disruption": {"type": "warehouse_closure", "node_id": "n-pune"}}, 422)
    _post(client, "/simulate", {"disruption": {"type": "none"}, "horizon_days": 31}, 422)
    _post(client, "/recovery/optimize", {"simulation_id": "missing", "available_fund_inr": -1}, 422)
    assert client.get(BASE + "/market", params={"horizon_days": 0}).status_code == 422
    assert client.get(BASE + "/network/reachability", params={"source_id": "missing"}).status_code == 404
