from collections import defaultdict
from dataclasses import dataclass
from math import ceil

from ..repositories import SupplyData
from .exposure import HOURS_PER_DAY, calculate_exposure, days, initial_stock, rupees
from .matching import compatible
from .network import TransportNetwork, downstream_businesses
from .routing import ShipmentState, recovery_routes, shipment_state


@dataclass(frozen=True)
class Crisis:
    network: TransportNetwork
    horizon_hour: int
    blocked_edges: frozenset[str]
    blocked_nodes: frozenset[str]
    failed_nodes: frozenset[str]
    recovery_delay_hours: int
    opening_stock: dict[str, int]
    shipments: dict[str, list[ShipmentState]]
    affected_demands: tuple[str, ...]
    result: dict


def shipment_arrivals(data: SupplyData, states: list[ShipmentState], overrides=None) -> list[tuple[int, int]]:
    overrides = overrides or {}
    arrivals = []
    for state in states:
        shipment = state.shipment
        eta = overrides.get(shipment.id, state.eta)
        demand = data.demands[shipment.demand_id]
        if eta is not None and compatible(data, demand.material_id, shipment.material_id):
            arrivals.append((eta, shipment.quantity_kg))
    return arrivals


def run_crisis(data: SupplyData, disruption: dict, horizon_days: int) -> Crisis:
    network = TransportNetwork(data)
    horizon = horizon_days * HOURS_PER_DAY
    severity = disruption.get("severity", 1)
    extra = disruption.get("extra_hours", 0) if severity else 0
    edges = disruption.get("edge_ids", [])
    nodes = [disruption["node_id"]] if "node_id" in disruption else []
    blocked_nodes = frozenset(nodes[:ceil(len(nodes) * severity)])
    incident_edges = {
        edge.id for edge in data.edges.values()
        if edge.operational and (edge.source_id in blocked_nodes or edge.target_id in blocked_nodes)
    }
    blocked_edges = frozenset(incident_edges.union(edges[:ceil(len(edges) * severity)]))
    failed_nodes = (
        frozenset([data.suppliers[disruption["supplier_id"]].node_id])
        if severity and "supplier_id" in disruption else frozenset()
    )
    delayed_id = disruption.get("shipment_id") if severity else None
    delay = ceil(disruption.get("delay_hours", 0) * severity) + extra if delayed_id else 0
    recovery_delay = 0 if delayed_id else extra
    opening = initial_stock(data)

    shipment_impacts = []
    states = defaultdict(list)
    risks = {(node_id, None) for node_id in blocked_nodes | failed_nodes}
    for shipment in data.shipments.values():
        state = shipment_state(network, shipment, blocked_edges, blocked_nodes, failed_nodes, delayed_id, delay)
        states[shipment.demand_id].append(state)
        if not state.reason:
            continue
        demand = data.demands[shipment.demand_id]
        risks.add((demand.node_id, demand.material_id))
        options = recovery_routes(data, network, state, blocked_edges, blocked_nodes, horizon - recovery_delay)
        best_recovery = min((eta + recovery_delay for _, eta in options), default=None)
        status = (
            "delayed" if state.eta is not None else
            "dispatch_cancelled" if state.reason == "supplier_failure" else
            "stuck_in_transit" if shipment.status == "in_transit" else "route_blocked"
        )
        shipment_impacts.append({
            "shipment_id": shipment.id,
            "original_eta_days": days(state.original_eta if state.original_eta is not None else horizon),
            "disrupted_eta_days": days(state.eta if state.eta is not None else horizon),
            "disrupted_eta_hours": state.eta,
            "earliest_recovery_eta_hours": best_recovery,
            "current_node_id": shipment.current_node_id,
            "status": status,
            "reason": state.reason,
        })

    downstream = downstream_businesses(data, risks)
    affected_businesses = set(downstream)
    business_impacts = []
    baseline_loss = 0
    disrupted_loss = 0
    affected_demands = []
    for demand_id, demand in data.demands.items():
        demand_shipments = states[demand_id]
        normal_etas = {state.shipment.id: state.original_eta for state in demand_shipments}
        baseline = calculate_exposure(demand, opening[demand_id], shipment_arrivals(data, demand_shipments, normal_etas), horizon)
        arrivals = shipment_arrivals(data, demand_shipments)
        impact = calculate_exposure(demand, opening[demand_id], arrivals, horizon)
        baseline_loss += baseline.loss_paise
        disrupted_loss += impact.loss_paise
        business_id = data.nodes[demand.node_id].business_id
        if not (
            any(state.reason for state in demand_shipments)
            or business_id in downstream
            or impact.shortage_units
        ):
            continue
        affected_businesses.add(business_id)
        affected_demands.append(demand_id)
        expected_eta = min((eta for eta, _ in arrivals), default=None)
        business_impacts.append({
            "business_id": business_id,
            "demand_id": demand_id,
            "material_id": demand.material_id,
            "opening_inventory_kg": opening[demand_id],
            "inventory_runway_days": days(opening[demand_id] * HOURS_PER_DAY / demand.daily_consumption_kg),
            "expected_eta_days": days(expected_eta if expected_eta is not None else horizon),
            "expected_eta_hours": expected_eta,
            "shortage_kg": round(impact.shortage_units / HOURS_PER_DAY, 4),
            "downtime_days": days(impact.downtime_hours),
            "estimated_loss_inr": rupees(impact.loss_paise),
            "estimated_loss_paise": impact.loss_paise,
            "incremental_loss_inr": rupees(impact.loss_paise - baseline.loss_paise),
        })
    return Crisis(
        network, horizon, blocked_edges, blocked_nodes, failed_nodes, recovery_delay, opening,
        dict(states), tuple(affected_demands),
        {
            "horizon_days": horizon_days,
            "affected_business_ids": sorted(affected_businesses),
            "downstream_business_ids": sorted(downstream),
            "affected_shipment_ids": [impact["shipment_id"] for impact in shipment_impacts],
            "blocked_edge_ids": sorted(blocked_edges),
            "blocked_node_ids": sorted(blocked_nodes),
            "failed_supplier_node_ids": sorted(failed_nodes),
            "baseline_loss_inr": rupees(baseline_loss),
            "disrupted_loss_inr": rupees(disrupted_loss),
            "disrupted_loss_paise": disrupted_loss,
            "business_impacts": business_impacts,
            "shipment_impacts": shipment_impacts,
        },
    )
