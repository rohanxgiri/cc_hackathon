from collections import defaultdict

from ..repositories import SupplyData
from .exposure import rupees

LIQUIDITY_HOLDBACK_PAISE = 100_000


def reserves(data: SupplyData) -> tuple[int, int]:
    total = sum(item.amount_paise for item in data.contributions.values())
    return total, max(0, total - LIQUIDITY_HOLDBACK_PAISE)


def payout_cap(data: SupplyData, business_id: str) -> int:
    business = data.businesses[business_id]
    return business.payout_cap_paise if business.fund_member else 0


def funding_gap(data: SupplyData, business_costs: dict[str, int]) -> dict[str, int]:
    return {
        business_id: max(0, cost - data.businesses[business_id].self_funding_paise)
        for business_id, cost in business_costs.items()
    }


def describe_fund(data: SupplyData, allocations: list[dict]) -> dict:
    total, available = reserves(data)
    used = sum(allocation["amount_paise"] for allocation in allocations)
    by_member = defaultdict(int)
    for item in data.contributions.values():
        by_member[item.business_id] += item.amount_paise
    return {
        "total_contributions_inr": rupees(total),
        "available_balance_inr": rupees(available - used),
        "reserved_amount_inr": rupees(total - available),
        "total_allocated_inr": rupees(used),
        "allocations": allocations,
        "members": [
            {
                "business_id": business.id,
                "contribution_inr": rupees(by_member[business.id]),
                "eligible": business.fund_member,
                "payout_cap_inr": rupees(payout_cap(data, business.id)),
            }
            for business in data.businesses.values()
        ],
    }
