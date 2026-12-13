from dataclasses import dataclass

from ..models import Shipment
from ..repositories import SupplyData
from .network import Path, TransportNetwork

TRANSFER_HOURS = 6


@dataclass(frozen=True)
class ShipmentState:
    shipment: Shipment
    original_eta: int | None
    eta: int | None
    reason: str | None
    remaining_node_ids: tuple[str, ...]


def remaining_nodes(shipment: Shipment) -> tuple[str, ...]:
    return tuple(shipment.route_node_ids[shipment.route_node_ids.index(shipment.current_node_id):])


def shipment_state(
    network: TransportNetwork, shipment: Shipment, blocked_edges, blocked_nodes,
    failed_nodes, delayed_shipment: str | None, delay_hours: int,
) -> ShipmentState:
    remaining = remaining_nodes(shipment)
    normal = network.describe(network.operating_graph(), remaining)
    original_eta = shipment.departure_hour + normal.travel_hours if normal else None
    if shipment.origin_node_id in failed_nodes and shipment.status == "planned":
        return ShipmentState(shipment, original_eta, None, "supplier_failure", remaining)
    if not network.describe(network.operating_graph(blocked_edges, blocked_nodes), remaining):
        blocked = shipment.current_node_id in blocked_nodes
        reason = "current_node_closed" if blocked else "route_blocked"
        return ShipmentState(shipment, original_eta, None, reason, remaining)
    delay = delay_hours if shipment.id == delayed_shipment else 0
    reason = "vehicle_breakdown" if delay else None
    return ShipmentState(shipment, original_eta, original_eta + delay, reason, remaining)


def recovery_routes(
    data: SupplyData, network: TransportNetwork, state: ShipmentState,
    blocked_edges, blocked_nodes, deadline_hour: int,
) -> list[tuple[Path, int]]:
    if state.reason in (None, "supplier_failure", "current_node_closed"):
        return []
    shipment = state.shipment
    destination = data.demands[shipment.demand_id].node_id
    dispatch = shipment.departure_hour + (TRANSFER_HOURS if state.reason == "vehicle_breakdown" else 0)
    routes = network.alternatives(
        shipment.current_node_id, destination, blocked_edges=blocked_edges,
        blocked_nodes=blocked_nodes, min_kg=shipment.quantity_kg,
    )
    return [
        (path, dispatch + path.travel_hours)
        for path in routes
        if dispatch + path.travel_hours < deadline_hour
        and (state.eta is None or dispatch + path.travel_hours < state.eta)
    ]
