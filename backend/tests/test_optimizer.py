from fractions import Fraction

from app.services.disruption import run_crisis
from app.services.exposure import Exposure
from app.services.inventory_bridge import Bridge
from app.services.network import Path
from app.services.optimizer import (
    Option, RecoverySettings, _first_come_first_served, _limits, _solve, optimize,
)
from app.services.resilience_fund import reserves


def _flood(supply):
    return run_crisis(supply, supply.scenarios["flood-mumbai-pune"].parameters, 7)


def _option(supply, zone, loss, quantity=0, lot_id="inv-nashik-a572"):
    factory = "n-pune" if zone == "pune" else "n-chakan"
    demand_id = "d-01-pune-steel" if zone == "pune" else "d-02-chakan-steel"
    path = Path(("n-nashik", "n-chakan"), ("e-nashik-chakan",), 30, 185, 90, 620)
    bridge = Bridge(supply.inventory[lot_id], path, 34, quantity)
    return Option(demand_id, factory, Exposure(0, Fraction(0), loss), (bridge,) if quantity else ())


def test_solver_manually_verified_optimum_and_inventory_not_double_allocated(supply):
    # Both factories can buy this lot. Nashik has exactly 480 kg free.
    # Taking 200 kg for Pune and 300 kg for Chakan is infeasible.
    # Taking 180 and 300 costs 180*770 + 300*770 + 130000 = 499600 paise.
    # Chakan alone costs 731000 and Pune alone costs at least 1054000.
    groups = [
        [_option(supply, "pune", 500_000), _option(supply, "pune", 100_000, 200),
         _option(supply, "pune", 130_000, 180)],
        [_option(supply, "chakan", 800_000), _option(supply, "chakan", 0, 300)],
    ]
    limits = _limits(supply, _flood(supply), True)
    selected, status = _solve(supply, groups, limits, 500_000)
    assert status == "OPTIMAL"
    assert [item.bridges[0].quantity_kg for item in selected] == [180, 300]
    assert sum(item.economic_cost for item in selected) == 499_600
    greedy = _first_come_first_served(supply, groups, limits, 500_000)
    assert sum(item.economic_cost for item in greedy) == 1_054_000


def test_shared_edge_capacity_across_distinct_inventory_lots(supply):
    groups = [
        [_option(supply, "pune", 650_000), _option(supply, "pune", 0, 480)],
        [_option(supply, "chakan", 900_000),
         _option(supply, "chakan", 0, 180, "inv-kolhapur-a36"),
         _option(supply, "chakan", 40_000, 140, "inv-kolhapur-a36")],
    ]
    shared, status = _solve(supply, groups, _limits(supply, _flood(supply), True), 500_000)
    assert status == "OPTIMAL"
    assert [item.bridges[0].quantity_kg for item in shared] == [480, 140]
    separate, _ = _solve(supply, groups, _limits(supply, _flood(supply), False), 500_000)
    assert sum(bool(item.bridges) for item in separate) == 1


def test_assistance_requires_eligibility_payout_capacity_and_reserves(supply):
    wait = _option(supply, "chakan", 800_000)
    action = _option(supply, "chakan", 0, 200)
    group = [[wait, action]]
    limits = _limits(supply, _flood(supply), True)
    for budget, expected in [(0, wait), (53_999, wait), (54_000, action)]:
        selected, status = _solve(supply, group, limits, budget)
        assert status == "OPTIMAL"
        assert selected == [expected]
    business = supply.businesses["n-chakan"]
    business.payout_cap_paise = 53_999
    assert _solve(supply, group, limits, 1_000_000)[0] == [wait]
    business.payout_cap_paise = 1_000_000
    business.fund_member = False
    assert _solve(supply, group, limits, 1_000_000)[0] == [wait]


def test_demo_optimization_improves_first_come_and_reconciles_losses(supply):
    crisis = _flood(supply)
    result = optimize(supply, crisis, RecoverySettings())
    assert result["solver_status"] == "OPTIMAL"
    assert result["baseline_loss_inr"] == crisis.result["disrupted_loss_inr"]
    assert result["total_cost_inr"] == round(result["remaining_loss_inr"] + result["recovery_cost_inr"], 2)
    assert result["net_loss_avoided_inr"] == round(result["baseline_loss_inr"] - result["total_cost_inr"], 2)
    assert result["total_cost_inr"] < result["first_come_first_served"]["total_cost_inr"]
    assert 0 < result["fund_used_inr"] <= reserves(supply)[1] / 100
    assert all(set(route["alternative_route_edge_ids"]).isdisjoint(crisis.blocked_edges) for route in result["route_changes"])
    assert all(set(allocation["route_edge_ids"]).isdisjoint(crisis.blocked_edges) for allocation in result["allocations"])
    no_aid = optimize(supply, crisis, RecoverySettings(available_fund_paise=0))
    assert no_aid["fund_allocations"] == []
    assert no_aid["total_cost_inr"] > result["total_cost_inr"]


def test_no_recovery_options_and_no_disruption_are_feasible(supply):
    result = optimize(supply, _flood(supply), RecoverySettings(
        allow_inventory_bridging=False, allow_rerouting=False, allow_shared_transport=False,
    ))
    assert result["solver_status"] == "OPTIMAL"
    assert result["remaining_loss_inr"] == result["baseline_loss_inr"]
    assert result["recovery_cost_inr"] == result["net_loss_avoided_inr"] == 0
    none = optimize(supply, run_crisis(supply, {"type": "none"}, 7), RecoverySettings())
    assert none["solver_status"] == "OPTIMAL"
    assert none["total_cost_inr"] == 0
    assert not none["plans"]
