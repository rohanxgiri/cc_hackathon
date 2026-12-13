from collections import defaultdict

from sqlalchemy import text

from app.database import session_factory
from app.repositories import load_supply_data
from app.seed import seed_database
from app.services.market import inventory_rows, market_distribution
from app.services.matching import compatible, exportable_kg
from app.services.network import TransportNetwork
from app.services.routing import remaining_nodes


def test_seed_is_idempotent_and_routes_are_consistent(engine):
    with session_factory(engine)() as session:
        before = load_supply_data(session)
    seed_database(engine)
    with session_factory(engine)() as session:
        data = load_supply_data(session)
        assert session.execute(text("PRAGMA foreign_key_check")).all() == []
    assert set(data.businesses) == set(before.businesses) == set(data.nodes)
    assert set(data.shipments) == set(before.shipments)
    assert len(data.locations) == 9
    network = TransportNetwork(data)
    for shipment in data.shipments.values():
        assert shipment.route_node_ids[0] == shipment.origin_node_id
        assert shipment.route_node_ids[-1] == data.demands[shipment.demand_id].node_id
        assert network.describe(network.operating_graph(), remaining_nodes(shipment)) is not None


def test_market_aggregates_inbound_stock_and_horizon_demand(supply):
    rows = {(item["state"], item["material_id"]): item for item in market_distribution(supply, 7)}
    maharashtra = rows["Maharashtra", "steel-a36"]
    assert maharashtra["supply_kg"] == 1180
    assert maharashtra["available_inventory_kg"] == 640
    assert maharashtra["demand_kg"] == 1260
    assert maharashtra["shortage_kg"] == 0
    assert maharashtra["surplus_kg"] == 560
    assert rows["Gujarat", "al-6061"]["demand_kg"] == 455
    shorter = market_distribution(supply, 1)
    assert sum(row["demand_kg"] for row in shorter) == 285
    assert sum(row["supply_kg"] for row in shorter) == 620


def test_market_counts_directional_substitution_once(supply):
    rows = market_distribution(supply, 12)
    maharashtra = {item["material_id"]: item for item in rows if item["state"] == "Maharashtra"}
    mild = maharashtra["steel-a36"]
    assert mild["compatible_supply_used_kg"] == 340
    assert mild["shortage_kg"] == 0
    assert maharashtra["steel-a572"]["surplus_kg"] == 340
    assert maharashtra["steel-304"]["compatible_supply_used_kg"] == 0
    assert not compatible(supply, "steel-a572", "steel-a36")
    by_state = defaultdict(int)
    for item in rows:
        by_state[item["state"]] += (
            item["supply_kg"] + item["available_inventory_kg"] + item["shortage_kg"]
            - item["demand_kg"] - item["surplus_kg"]
        )
    assert set(by_state.values()) == {0}


def test_inventory_protects_reserved_and_own_consumption(supply):
    rows = {row["id"]: row for row in inventory_rows(supply, 7)}
    nashik = rows["inv-nashik-a572"]
    assert nashik["available_kg"] == 680
    assert nashik["reserved_kg"] == 40
    assert nashik["exportable_kg"] == 480
    indore = supply.inventory["inv-indore-a572"]
    assert exportable_kg(supply, indore, 7) == 60
    assert exportable_kg(supply, indore, 10) == 0
