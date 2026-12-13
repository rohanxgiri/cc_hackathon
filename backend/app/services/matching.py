from ..models import Inventory
from ..repositories import SupplyData


def compatible(data: SupplyData, required_id: str, offered_id: str) -> bool:
    return required_id == offered_id or (required_id, offered_id) in data.compatibility


def available_kg(lot: Inventory) -> int:
    return lot.on_hand_kg - lot.reserved_kg


def protected_kg(data: SupplyData, lot: Inventory, horizon_days: int) -> int:
    business_id = data.nodes[lot.node_id].business_id
    own_needs = sum(
        demand.daily_consumption_kg * horizon_days
        for demand in data.demands.values()
        if data.nodes[demand.node_id].business_id == business_id
        and compatible(data, demand.material_id, lot.material_id)
    )
    return max(lot.protected_kg, own_needs)


def exportable_kg(data: SupplyData, lot: Inventory, horizon_days: int) -> int:
    if not lot.participates:
        return 0
    suppliers = [supplier for supplier in data.suppliers.values() if supplier.node_id == lot.node_id]
    if suppliers and not suppliers[0].participates:
        return 0
    return max(0, available_kg(lot) - protected_kg(data, lot, horizon_days))
