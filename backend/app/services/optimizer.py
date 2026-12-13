from collections import Counter, defaultdict
from dataclasses import dataclass, replace
from itertools import combinations, islice, product

from ortools.sat.python import cp_model

from ..repositories import SupplyData
from .disruption import Crisis, shipment_arrivals
from .exposure import HOURS_PER_DAY, Exposure, calculate_exposure, days, rupees
from .inventory_bridge import Bridge, bridge_options, useful_inventory_kg
from .matching import exportable_kg
from .network import Path
from .resilience_fund import funding_gap, payout_cap, reserves
from .routing import ShipmentState, recovery_routes


@dataclass(frozen=True)
class RecoverySettings:
    available_fund_paise: int | None = None
    allow_inventory_bridging: bool = True
    allow_rerouting: bool = True
    allow_shared_transport: bool = True


@dataclass(frozen=True)
class Diversion:
    state: ShipmentState
    path: Path
    arrival_hour: int

    @property
    def transport_paise(self) -> int:
        return self.state.shipment.quantity_kg * self.path.cost_paise_per_kg


@dataclass(frozen=True)
class Option:
    demand_id: str
    business_id: str
    exposure: Exposure
    bridges: tuple[Bridge, ...] = ()
    diversions: tuple[Diversion, ...] = ()

    @property
    def strategy(self) -> str:
        if self.bridges and self.diversions:
            return "reroute_and_bridge"
        if self.bridges:
            return "inventory_bridge"
        if self.diversions:
            return "reroute"
        return "wait_for_original"

    @property
    def cost_paise(self) -> int:
        return sum(bridge.procurement_paise + bridge.transport_paise for bridge in self.bridges) + sum(
            diversion.transport_paise for diversion in self.diversions
        )

    @property
    def economic_cost(self) -> int:
        return self.exposure.loss_paise + self.cost_paise

    def resources(self) -> tuple[Counter, Counter, Counter]:
        inventory = Counter()
        transport = Counter()
        movements = Counter()
        for bridge in self.bridges:
            inventory[bridge.lot.id] += bridge.quantity_kg
            for edge_id in bridge.path.edge_ids:
                transport[edge_id] += bridge.quantity_kg
                movements[edge_id] += 1
        for diversion in self.diversions:
            for edge_id in diversion.path.edge_ids:
                transport[edge_id] += diversion.state.shipment.quantity_kg
                movements[edge_id] += 1
        return inventory, transport, movements


def _generate_options(data: SupplyData, crisis: Crisis, settings: RecoverySettings, reserve: int):
    groups = []
    rejected = []
    for demand_id in crisis.affected_demands:
        demand = data.demands[demand_id]
        business_id = data.nodes[demand.node_id].business_id
        business = data.businesses[business_id]
        opening = crisis.opening_stock[demand_id]
        shipments = crisis.shipments[demand_id]
        original = shipment_arrivals(data, shipments)
        baseline = Option(demand_id, business_id, calculate_exposure(demand, opening, original, crisis.horizon_hour))
        options = [baseline]
        notices = set()
        counts = Counter()

        def offer(option):
            if option.economic_cost >= baseline.economic_cost:
                counts["Recovery cost exceeds or equals the production loss it avoids."] += 1
            elif option.cost_paise > business.self_funding_paise + min(reserve, payout_cap(data, business_id)):
                counts["Self-funding and eligible reserves cannot cover this recovery action."] += 1
            elif any(kg > data.edges[edge_id].capacity_kg for edge_id, kg in option.resources()[1].items()):
                counts["Combined loads exceed an edge’s recovery capacity."] += 1
            elif not settings.allow_shared_transport and any(count > 1 for count in option.resources()[2].values()):
                counts["This option requires shared transportation, which is disabled."] += 1
            else:
                options.append(option)

        if baseline.exposure.shortage_units == 0:
            groups.append(options)
            continue

        route_choices = []
        if settings.allow_rerouting:
            for state in shipments:
                if not state.reason:
                    continue
                routes = recovery_routes(
                    data, crisis.network, state, crisis.blocked_edges, crisis.blocked_nodes,
                    crisis.horizon_hour - crisis.recovery_delay_hours,
                )
                if not routes:
                    notices.add((state.shipment.id, "No useful open diversion can carry the shipment from its current node."))
                    continue
                route_choices.append([
                    None,
                    *(Diversion(state, path, eta + crisis.recovery_delay_hours) for path, eta in routes),
                ])

        for choices in islice(product(*route_choices), 64):
            diversions = tuple(choice for choice in choices if choice is not None)
            arrivals = shipment_arrivals(data, shipments, {item.state.shipment.id: item.arrival_hour for item in diversions})
            reroute_exposure = calculate_exposure(demand, opening, arrivals, crisis.horizon_hour)
            if diversions:
                offer(Option(demand_id, business_id, reroute_exposure, diversions=diversions))
            if not settings.allow_inventory_bridging or not reroute_exposure.shortage_units:
                continue
            bridges, bridge_rejections = bridge_options(
                data, crisis, demand, arrivals, business.self_funding_paise + min(reserve, payout_cap(data, business_id)),
            )
            for entry in bridge_rejections:
                notices.add((entry["resource_id"], entry["reason"]))
            if not bridges:
                notices.add((demand_id, "No compatible surplus can reach this demand within its recovery window."))

            def bridge_option(legs):
                stock_arrivals = [(leg.arrival_hour, leg.quantity_kg) for leg in legs]
                exposure = calculate_exposure(demand, opening, arrivals + stock_arrivals, crisis.horizon_hour)
                return Option(demand_id, business_id, exposure, legs, diversions)

            single_options = [bridge_option((bridge,)) for bridge in bridges]
            for option in single_options:
                offer(option)
            # Pair the best route/quantity choices from each distinct lot.
            by_lot = defaultdict(list)
            for option in sorted(single_options, key=lambda item: item.economic_cost):
                by_lot[option.bridges[0].lot.id].append(option.bridges[0])
            pairs = combinations([bridge for lot in by_lot.values() for bridge in lot[:3]], 2)
            for first, second in pairs:
                if first.lot.id == second.lot.id:
                    continue
                first, second = sorted((first, second), key=lambda item: item.arrival_hour)
                need = useful_inventory_kg(
                    demand, opening, arrivals + [(first.arrival_hour, first.quantity_kg)],
                    second.arrival_hour, crisis.horizon_hour,
                )
                if need:
                    offer(bridge_option((first, replace(second, quantity_kg=min(need, second.quantity_kg)))))

        groups.append(options)
        rejected.extend(
            {"demand_id": demand_id, "resource_id": resource_id, "reason": reason}
            for resource_id, reason in sorted(notices)
        )
        rejected.extend(
            {"demand_id": demand_id, "reason": reason, "option_count": count}
            for reason, count in sorted(counts.items())
        )
    return groups, rejected


def _limits(data, crisis, allow_shared_transport):
    inventory = {lot.id: exportable_kg(data, lot, crisis.horizon_hour // HOURS_PER_DAY) for lot in data.inventory.values()}
    transport = {edge.id: edge.capacity_kg for edge in data.edges.values()}
    movements = {} if allow_shared_transport else dict.fromkeys(data.edges, 1)
    return inventory, transport, movements


def _solve(data, groups, limits, reserve):
    model = cp_model.CpModel()
    objective = []
    by_business = defaultdict(list)
    resource_terms = [defaultdict(list) for _ in limits]
    variables = []
    for group_index, group in enumerate(groups):
        choices = []
        for option_index, option in enumerate(group):
            selected = model.new_bool_var(f"plan_{group_index}_{option_index}")
            choices.append(selected)
            model.add_hint(selected, int(option_index == 0))
            objective.append(option.economic_cost * selected)
            by_business[option.business_id].append(option.cost_paise * selected)
            for terms, usage in zip(resource_terms, option.resources(), strict=True):
                for resource_id, quantity in usage.items():
                    terms[resource_id].append(quantity * selected)
        model.add_exactly_one(choices)
        variables.append(choices)
    for capacity, terms in zip(limits, resource_terms, strict=True):
        for resource_id, max_quantity in capacity.items():
            if resource_id in terms:
                model.add(sum(terms[resource_id]) <= max_quantity)

    assistance = []
    for business_id, costs in by_business.items():
        aid = model.new_int_var(0, min(payout_cap(data, business_id), reserve), f"aid_{business_id}")
        model.add(sum(costs) <= data.businesses[business_id].self_funding_paise + aid)
        assistance.append(aid)
    model.add(sum(assistance) <= reserve)
    model.minimize(sum(objective))
    solver = cp_model.CpSolver()
    solver.parameters.max_time_in_seconds = 5
    solver.parameters.num_search_workers = 1
    solver.parameters.random_seed = 0
    status = solver.solve(model)
    if status not in (cp_model.OPTIMAL, cp_model.FEASIBLE):
        return [group[0] for group in groups], solver.status_name(status)
    return [
        next(option for option, selected in zip(group, choices, strict=True) if solver.boolean_value(selected))
        for group, choices in zip(groups, variables, strict=True)
    ], solver.status_name(status)


def _feasibility(data, options, limits, reserve) -> str | None:
    inventory = Counter()
    transport = Counter()
    movements = Counter()
    costs = Counter()
    for option in options:
        stock, cargo, trips = option.resources()
        inventory.update(stock)
        transport.update(cargo)
        movements.update(trips)
        costs[option.business_id] += option.cost_paise
    if any(value > limits[0][key] for key, value in inventory.items()):
        return "The selected plans already use the available supplier inventory."
    if any(value > limits[1][key] for key, value in transport.items()):
        return "The selected plans leave insufficient shared transportation capacity."
    if limits[2] and any(value > limits[2][key] for key, value in movements.items()):
        return "The selected plans already use this edge and shared transportation is disabled."
    gaps = funding_gap(data, costs)
    if any(gap > payout_cap(data, business_id) for business_id, gap in gaps.items()):
        return "The combined cost exceeds the business’s eligible payout cap."
    if sum(gaps.values()) > reserve:
        return "The simulated fund lacks sufficient reserves for this combination."
    return None


def _first_come_first_served(data, groups, limits, reserve):
    selected = []
    for group in groups:
        selected.append(next(
            option for option in sorted(group, key=lambda item: item.economic_cost)
            if _feasibility(data, [*selected, option], limits, reserve) is None
        ))
    return selected


def _summary(options, original_loss):
    remaining = sum(option.exposure.loss_paise for option in options)
    cost = sum(option.cost_paise for option in options)
    return {
        "remaining_loss_inr": rupees(remaining),
        "recovery_cost_inr": rupees(cost),
        "total_cost_inr": rupees(remaining + cost),
        "net_loss_avoided_inr": rupees(original_loss - remaining - cost),
    }


def optimize(data: SupplyData, crisis: Crisis, settings: RecoverySettings) -> dict:
    _, available = reserves(data)
    reserve = available if settings.available_fund_paise is None else min(available, settings.available_fund_paise)
    groups, rejected = _generate_options(data, crisis, settings, reserve)
    limits = _limits(data, crisis, settings.allow_shared_transport)
    selected, solver_status = _solve(data, groups, limits, reserve)
    first_come = _first_come_first_served(data, groups, limits, reserve)

    allocations = []
    route_changes = []
    fund_allocations = []
    plans = []
    explanation = []
    recovered = set()
    self_funding = {business.id: business.self_funding_paise for business in data.businesses.values()}
    for index, (group, option) in enumerate(zip(groups, selected, strict=True)):
        baseline = group[0]
        description = {
            "demand_id": option.demand_id,
            "business_id": option.business_id,
            "strategy": option.strategy,
            "remaining_loss_paise": option.exposure.loss_paise,
            "remaining_shortage_kg": round(option.exposure.shortage_units / HOURS_PER_DAY, 4),
            "remaining_downtime_days": days(option.exposure.downtime_hours),
            "recovery_cost_paise": option.cost_paise,
        }
        gap = max(0, option.cost_paise - self_funding[option.business_id])
        self_funding[option.business_id] = max(0, self_funding[option.business_id] - option.cost_paise)
        if gap:
            fund_allocations.append({**description, "amount_paise": gap, "amount_inr": rupees(gap)})
        remaining_aid = gap
        demand = data.demands[option.demand_id]
        states = crisis.shipments[option.demand_id]
        arrivals = shipment_arrivals(data, states, {move.state.shipment.id: move.arrival_hour for move in option.diversions})
        opening = crisis.opening_stock[option.demand_id]
        before_bridge = calculate_exposure(demand, opening, arrivals, crisis.horizon_hour)
        for bridge in sorted(option.bridges, key=lambda item: item.arrival_hour):
            funded = min(remaining_aid, bridge.procurement_paise + bridge.transport_paise)
            remaining_aid -= funded
            arrivals.append((bridge.arrival_hour, bridge.quantity_kg))
            after_bridge = calculate_exposure(demand, opening, arrivals, crisis.horizon_hour)
            allocations.append({
                "demand_id": option.demand_id,
                "business_id": option.business_id,
                "source_business_id": data.nodes[bridge.lot.node_id].business_id,
                "inventory_id": bridge.lot.id,
                "material_id": bridge.lot.material_id,
                "required_material_id": demand.material_id,
                "quantity_kg": bridge.quantity_kg,
                "arrival_days": days(bridge.arrival_hour),
                "route_node_ids": bridge.path.node_ids,
                "route_edge_ids": bridge.path.edge_ids,
                "procurement_cost_inr": rupees(bridge.procurement_paise),
                "transport_cost_inr": rupees(bridge.transport_paise),
                "funding_assistance_inr": rupees(funded),
                "estimated_loss_avoided_inr": rupees(before_bridge.loss_paise - after_bridge.loss_paise),
            })
            before_bridge = after_bridge
        for diversion in option.diversions:
            shipment = diversion.state.shipment
            funded = min(remaining_aid, diversion.transport_paise)
            remaining_aid -= funded
            route_changes.append({
                "demand_id": option.demand_id,
                "shipment_id": shipment.id,
                "original_route_node_ids": shipment.route_node_ids,
                "alternative_route_node_ids": diversion.path.node_ids,
                "alternative_route_edge_ids": diversion.path.edge_ids,
                "original_eta_days": days(diversion.state.original_eta if diversion.state.original_eta is not None else crisis.horizon_hour),
                "revised_eta_days": days(diversion.arrival_hour),
                "additional_cost_inr": rupees(diversion.transport_paise),
                "funding_assistance_inr": rupees(funded),
            })
        stock, transport, _ = option.resources()
        plans.append({**description, "inventory_kg": dict(stock), "transportation_kg": dict(transport)})
        if option.exposure.shortage_units < baseline.exposure.shortage_units:
            recovered.add(option.business_id)
            explanation.append(
                f"{data.businesses[option.business_id].name} uses {option.strategy.replace('_', ' ')} "
                f"and avoids INR {rupees(baseline.exposure.loss_paise - option.exposure.loss_paise):,.2f} in production loss."
            )
        alternatives = sorted((item for item in group[1:] if item is not option), key=lambda item: item.economic_cost)
        for alternative in alternatives[:3]:
            reason = _feasibility(data, [*selected[:index], alternative, *selected[index + 1:]], limits, reserve)
            rejected.append({
                "demand_id": option.demand_id,
                "strategy": alternative.strategy,
                "reason": reason or (
                    "Another feasible combination gives an equal or better network result."
                    if solver_status == "OPTIMAL" else "The solver selected a different feasible combination."
                ),
            })
    if not explanation:
        explanation.append("The selected plan keeps the original schedule or waits for blocked deliveries.")
    if solver_status not in {"OPTIMAL", "FEASIBLE"}:
        explanation.append("The solver returned no usable plan. These results show the no-intervention baseline.")
    original_loss = crisis.result["disrupted_loss_paise"]
    return {
        "solver_status": solver_status,
        "baseline_loss_inr": rupees(original_loss),
        "original_expected_loss_inr": rupees(original_loss),
        **_summary(selected, original_loss),
        "fund_available_inr": rupees(reserve),
        "fund_used_inr": rupees(sum(item["amount_paise"] for item in fund_allocations)),
        "businesses_recovered": len(recovered),
        "allocations": allocations,
        "route_changes": route_changes,
        "fund_allocations": fund_allocations,
        "plans": plans,
        "rejected_options": rejected,
        "explanation": explanation,
        "first_come_first_served": {
            **_summary(first_come, original_loss),
            "strategies": {option.demand_id: option.strategy for option in first_come},
        },
    }


def stress_test(data: SupplyData, crisis: Crisis, levels: list[int]) -> list[dict]:
    _, available = reserves(data)
    full = optimize(data, crisis, RecoverySettings(available_fund_paise=available))
    full_used = sum(item["amount_paise"] for item in full["fund_allocations"])
    results = {}
    for level in dict.fromkeys(levels):
        budget = available * level // 100
        outcome = full if budget == available else optimize(data, crisis, RecoverySettings(available_fund_paise=budget))
        results[level] = {
            "reserve_percent": level,
            "funding_gap_to_full_reserve_plan_inr": rupees(max(0, full_used - budget)),
            **outcome,
        }
    return [results[level] for level in levels]
