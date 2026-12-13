from ..repositories import SupplyData
from .exposure import days, initial_stock, rupees
from .matching import available_kg, exportable_kg
from .network import TransportNetwork
from .resilience_fund import describe_fund
from .routing import shipment_state


def _node(data: SupplyData, node) -> dict:
    location = data.locations[node.location_id]
    return {
        "id": node.id,
        "name": node.name,
        "type": {"factory": "manufacturer", "hub": "distribution_hub"}.get(node.kind, node.kind),
        "business_id": node.business_id,
        "city": location.city,
        "state": location.state,
        "latitude": location.latitude,
        "longitude": location.longitude,
    }


def network_view(data: SupplyData, simulation: dict) -> dict:
    blocked_edges = set(simulation.get("blocked_edge_ids", []))
    blocked_nodes = set(simulation.get("blocked_node_ids", []))
    return {
        "nodes": [_node(data, node) for node in data.nodes.values()],
        "edges": [
            {
                "id": edge.id,
                "source": edge.source_id,
                "target": edge.target_id,
                "distance_km": edge.distance_km,
                "travel_days": days(edge.travel_hours),
                "travel_hours": edge.travel_hours,
                "cost_inr": rupees(edge.cost_paise_per_kg),
                "cost_paise_per_kg": edge.cost_paise_per_kg,
                "capacity_kg": edge.capacity_kg,
                "status": (
                    "blocked" if edge.id in blocked_edges or
                    edge.source_id in blocked_nodes or edge.target_id in blocked_nodes else
                    "open" if edge.operational else "closed"
                ),
            }
            for edge in data.edges.values()
        ],
        "supply_dependencies": [
            {"id": link.id, "source": link.provider_node_id, "target": link.consumer_node_id,
             "material_id": link.material_id, "type": link.kind}
            for link in data.dependencies.values()
        ],
    }


def businesses_view(data: SupplyData) -> list[dict]:
    opening = initial_stock(data)
    rows = []
    for business in data.businesses.values():
        node = next((site for site in data.nodes.values() if site.business_id == business.id), None)
        if node is None:
            continue
        demand = next((item for item in data.demands.values() if item.node_id == node.id), None)
        stock = [lot for lot in data.inventory.values() if lot.node_id == node.id]
        rows.append({
            **_node(data, node),
            "id": business.id,
            "name": business.name,
            "material_id": demand.material_id if demand else stock[0].material_id if stock else "",
            "inventory_kg": opening[demand.id] if demand else sum(available_kg(lot) for lot in stock),
            "daily_consumption_kg": demand.daily_consumption_kg if demand else 0,
            "downtime_cost_per_day_inr": rupees(demand.downtime_paise_per_day) if demand else 0,
        })
    return rows


def shipments_view(data: SupplyData, simulation: dict) -> list[dict]:
    network = TransportNetwork(data)
    impacts = {impact["shipment_id"]: impact for impact in simulation.get("shipment_impacts", [])}
    horizon_days = simulation.get("horizon_days", 7)
    shipments = []
    for shipment in data.shipments.values():
        normal = shipment_state(network, shipment, frozenset(), frozenset(), frozenset(), None, 0)
        impact = impacts.get(shipment.id)
        eta = impact["disrupted_eta_hours"] if impact else normal.eta
        shipments.append({
            "id": shipment.id,
            "origin_id": shipment.origin_node_id,
            "destination_id": data.demands[shipment.demand_id].node_id,
            "current_node_id": shipment.current_node_id,
            "material_id": shipment.material_id,
            "quantity_kg": shipment.quantity_kg,
            "planned_eta_days": days(normal.eta) if normal.eta is not None else horizon_days,
            "current_eta_days": days(eta) if eta is not None else horizon_days,
            "current_eta_hours": eta,
            "status": impact["status"] if impact else shipment.status,
            "route_node_ids": shipment.route_node_ids,
        })
    return shipments


def scenarios_view(data: SupplyData) -> list[dict]:
    return [
        {
            "id": scenario.id,
            "name": scenario.name,
            "type": scenario.kind,
            "description": scenario.description,
            "affected_edge_ids": scenario.parameters.get("edge_ids", []),
            "affected_node_ids": [scenario.parameters["node_id"]] if "node_id" in scenario.parameters else [],
            "default_delay_days": days(scenario.parameters.get("delay_hours", 0)),
            "parameters": scenario.parameters,
        }
        for scenario in data.scenarios.values()
    ]


def dashboard_view(data: SupplyData, simulation: dict, recovery: dict) -> dict:
    unavailable_nodes = set(simulation.get("blocked_node_ids", ())) | set(simulation.get("failed_supplier_node_ids", ()))
    horizon_days = simulation.get("horizon_days", 7)
    return {
        "total_businesses": len(data.businesses),
        "active_shipments": sum(shipment.status == "in_transit" for shipment in data.shipments.values()),
        "affected_businesses": len(simulation.get("affected_business_ids", [])),
        "disrupted_shipments": len(simulation.get("affected_shipment_ids", [])),
        "available_inventory_kg": sum(available_kg(lot) for lot in data.inventory.values()),
        "emergency_inventory_kg": sum(
            exportable_kg(data, lot, horizon_days)
            for lot in data.inventory.values() if lot.node_id not in unavailable_nodes
        ),
        "estimated_loss_inr": recovery.get("remaining_loss_inr", simulation.get("disrupted_loss_inr", 0)),
        "fund_balance_inr": describe_fund(data, recovery.get("fund_allocations", []))["available_balance_inr"],
    }
