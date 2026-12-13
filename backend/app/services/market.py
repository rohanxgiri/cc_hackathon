from collections import defaultdict

import networkx as nx

from ..repositories import SupplyData
from .exposure import HOURS_PER_DAY, rupees
from .matching import available_kg, exportable_kg
from .network import TransportNetwork
from .routing import shipment_state


def market_distribution(data: SupplyData, horizon_days: int) -> list[dict]:
    stock = defaultdict(int)
    supply = defaultdict(int)
    demand = defaultdict(int)

    def state_at(node_id):
        return data.locations[data.nodes[node_id].location_id].state

    for lot in data.inventory.values():
        stock[state_at(lot.node_id), lot.material_id] += available_kg(lot)
    for requirement in data.demands.values():
        demand[state_at(requirement.node_id), requirement.material_id] += requirement.daily_consumption_kg * horizon_days
    network = TransportNetwork(data)
    for shipment in data.shipments.values():
        status = shipment_state(network, shipment, frozenset(), frozenset(), frozenset(), None, 0)
        if status.eta is not None and status.eta < horizon_days * HOURS_PER_DAY:
            node_id = data.demands[shipment.demand_id].node_id
            supply[state_at(node_id), shipment.material_id] += shipment.quantity_kg

    keys = sorted(set(stock) | set(supply) | set(demand))
    offered_for = defaultdict(list)
    for required_id, offered_id in sorted(data.compatibility):
        offered_for[required_id].append(offered_id)
    rows = []
    for state in sorted({state for state, _ in keys}):
        material_ids = [grade for region, grade in keys if region == state]
        graph = nx.DiGraph()
        graph.add_nodes_from(("source", "sink"))
        for material_id in material_ids:
            key = (state, material_id)
            graph.add_edge("source", ("supply", material_id), capacity=stock[key] + supply[key], weight=0)
            graph.add_edge(("demand", material_id), "sink", capacity=demand[key], weight=0)
        for required_id in material_ids:
            for offered_id in [required_id, *offered_for[required_id]]:
                if offered_id in material_ids:
                    graph.add_edge(
                        ("supply", offered_id), ("demand", required_id),
                        capacity=demand[state, required_id], weight=int(required_id != offered_id),
                    )
        flow = nx.max_flow_min_cost(graph, "source", "sink")
        for material_id in material_ids:
            key = (state, material_id)
            delivered = flow[("demand", material_id)]["sink"]
            outflows = flow[("supply", material_id)]
            material = data.materials[material_id]
            rows.append({
                "state": state,
                "material_id": material_id,
                "material_name": material.name,
                "grade": material.grade,
                "horizon_days": horizon_days,
                "supply_kg": supply[key],
                "available_inventory_kg": stock[key],
                "demand_kg": demand[key],
                "surplus_kg": stock[key] + supply[key] - sum(outflows.values()),
                "shortage_kg": demand[key] - delivered,
                "compatible_supply_used_kg": delivered - outflows.get(("demand", material_id), 0),
            })
    return rows


def inventory_rows(data: SupplyData, horizon_days: int) -> list[dict]:
    rows = []
    for lot in data.inventory.values():
        node = data.nodes[lot.node_id]
        available = available_kg(lot)
        exportable = exportable_kg(data, lot, horizon_days)
        rows.append({
            "id": lot.id,
            "business_id": node.business_id,
            "node_id": lot.node_id,
            "state": data.locations[node.location_id].state,
            "material_id": lot.material_id,
            "on_hand_kg": lot.on_hand_kg,
            "available_kg": available,
            "reserved_kg": lot.reserved_kg,
            "protected_kg": available - exportable,
            "exportable_kg": exportable,
            "unit_price_inr": rupees(lot.procurement_paise_per_kg),
            "status": "available" if exportable else "protected" if available else "reserved",
        })
    return rows
