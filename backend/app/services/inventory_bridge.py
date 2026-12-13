from dataclasses import dataclass
from math import ceil

from ..models import Inventory, ProductionDemand
from ..repositories import SupplyData
from .disruption import Crisis
from .exposure import HOURS_PER_DAY, calculate_exposure
from .matching import compatible, exportable_kg
from .network import Path

HANDLING_HOURS = 4


@dataclass(frozen=True)
class Bridge:
    lot: Inventory
    path: Path
    arrival_hour: int
    quantity_kg: int

    @property
    def procurement_paise(self) -> int:
        return self.quantity_kg * self.lot.procurement_paise_per_kg

    @property
    def transport_paise(self) -> int:
        return self.quantity_kg * self.path.cost_paise_per_kg


def useful_inventory_kg(
    demand: ProductionDemand, opening_kg: int, arrivals: list[tuple[int, int]], arrival_hour: int,
    horizon_hour: int,
) -> int:
    baseline = calculate_exposure(demand, opening_kg, arrivals, horizon_hour)
    full_horizon_kg = ceil(demand.daily_consumption_kg * horizon_hour / HOURS_PER_DAY)
    with_inventory = calculate_exposure(
        demand, opening_kg, [*arrivals, (arrival_hour, full_horizon_kg)], horizon_hour,
    )
    return ceil((baseline.shortage_units - with_inventory.shortage_units) / HOURS_PER_DAY)


def bridge_options(
    data: SupplyData, crisis: Crisis, demand: ProductionDemand, arrivals: list[tuple[int, int]],
    funding_limit: int,
) -> tuple[list[Bridge], list[dict]]:
    candidates = []
    rejected = []
    receiver = data.nodes[demand.node_id].business_id
    opening = crisis.opening_stock[demand.id]
    for lot in data.inventory.values():
        if data.nodes[lot.node_id].business_id == receiver:
            continue
        stock = exportable_kg(data, lot, crisis.horizon_hour // HOURS_PER_DAY)
        if not stock:
            continue
        if not compatible(data, demand.material_id, lot.material_id):
            rejected.append({"resource_id": lot.id, "reason": "Incompatible material or grade."})
            continue
        if lot.node_id in crisis.failed_nodes or lot.node_id in crisis.blocked_nodes:
            rejected.append({"resource_id": lot.id, "reason": "The stocking site cannot dispatch."})
            continue
        paths = crisis.network.alternatives(
            lot.node_id, demand.node_id, blocked_edges=crisis.blocked_edges, blocked_nodes=crisis.blocked_nodes,
        )
        if not paths:
            rejected.append({"resource_id": lot.id, "reason": "No open route can deliver emergency inventory."})
            continue
        lot_candidates = []
        for path in paths:
            eta = HANDLING_HOURS + crisis.recovery_delay_hours + path.travel_hours
            if eta >= crisis.horizon_hour:
                continue
            useful_kg = useful_inventory_kg(demand, opening, arrivals, eta, crisis.horizon_hour)
            cap = min(stock, useful_kg, path.capacity_kg if path.capacity_kg is not None else stock)
            if cap <= 0:
                continue
            unit_cost = lot.procurement_paise_per_kg + path.cost_paise_per_kg
            affordable = funding_limit // unit_cost if unit_cost else cap
            quantities = {cap, ceil(cap / 2), ceil(cap / 4), ceil(cap * 3 / 4), min(cap, affordable)}
            for quantity in sorted(quantities - {0}, reverse=True):
                lot_candidates.append(Bridge(lot, path, eta, quantity))
        if not lot_candidates:
            rejected.append({"resource_id": lot.id, "reason": "Delivery misses the useful recovery window."})
        candidates.extend(lot_candidates)
    return candidates, rejected
