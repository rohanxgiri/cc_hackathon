from collections import defaultdict
from dataclasses import dataclass
from fractions import Fraction

from ..models import ProductionDemand
from ..repositories import SupplyData
from .matching import available_kg, compatible

HOURS_PER_DAY = 24


@dataclass(frozen=True)
class Exposure:
    shortage_units: int
    downtime_hours: Fraction
    loss_paise: int


def initial_stock(data: SupplyData) -> dict[str, int]:
    stock = defaultdict(int)
    for lot in data.inventory.values():
        stock[lot.node_id, lot.material_id] += available_kg(lot)
    demand_by_site_grade = {(item.node_id, item.material_id): item.id for item in data.demands.values()}
    result = {demand_id: 0 for demand_id in data.demands}
    for (node_id, material_id), quantity in sorted(stock.items()):
        demand_id = demand_by_site_grade.get((node_id, material_id))
        if demand_id is None:
            demand_id = next(
                (demand.id for demand in data.demands.values()
                 if demand.node_id == node_id and compatible(data, demand.material_id, material_id)),
                None,
            )
        if demand_id is not None:
            result[demand_id] += quantity
    return result


def calculate_exposure(
    demand: ProductionDemand, opening_kg: int, arrivals: list[tuple[int, int]], horizon_hour: int,
) -> Exposure:
    # Each unit is 1/24 kg. This preserves fractional consumption between arrivals.
    inventory_units = opening_kg * HOURS_PER_DAY
    shortage_units = 0
    previous_hour = 0
    for hour, quantity in sorted([item for item in arrivals if item[0] < horizon_hour] + [(horizon_hour, 0)]):
        usage_units = (hour - previous_hour) * demand.daily_consumption_kg
        shortage_units += max(0, usage_units - inventory_units)
        inventory_units = max(0, inventory_units - usage_units) + quantity * HOURS_PER_DAY
        previous_hour = hour
    downtime_hours = Fraction(shortage_units, demand.daily_consumption_kg)
    loss_paise = round(downtime_hours * demand.downtime_paise_per_day / HOURS_PER_DAY)
    return Exposure(shortage_units, downtime_hours, loss_paise)


def days(hours) -> float:
    return round(float(hours) / HOURS_PER_DAY, 4)


def rupees(paise: int) -> float:
    return paise / 100
