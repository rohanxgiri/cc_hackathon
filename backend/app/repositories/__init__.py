from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert as postgres_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.orm import Session

from .. import models


def _by_id(session: Session, model):
    return {row.id: row for row in session.scalars(select(model).order_by(model.id))}


@dataclass(frozen=True)
class SupplyData:
    locations: dict[str, models.Location]
    businesses: dict[str, models.Business]
    materials: dict[str, models.Material]
    compatibility: frozenset[tuple[str, str]]
    nodes: dict[str, models.NetworkNode]
    edges: dict[str, models.NetworkEdge]
    warehouses: dict[str, models.Warehouse]
    suppliers: dict[str, models.Supplier]
    dependencies: dict[str, models.SupplyDependency]
    demands: dict[str, models.ProductionDemand]
    inventory: dict[str, models.Inventory]
    shipments: dict[str, models.Shipment]
    scenarios: dict[str, models.DisruptionScenario]
    contributions: dict[str, models.FundContribution]


def load_supply_data(session: Session) -> SupplyData:
    return SupplyData(
        locations=_by_id(session, models.Location),
        businesses=_by_id(session, models.Business),
        materials=_by_id(session, models.Material),
        compatibility=frozenset(
            session.execute(select(models.MaterialCompatibility.required_id, models.MaterialCompatibility.offered_id))
        ),
        nodes=_by_id(session, models.NetworkNode),
        edges=_by_id(session, models.NetworkEdge),
        warehouses=_by_id(session, models.Warehouse),
        suppliers=_by_id(session, models.Supplier),
        dependencies=_by_id(session, models.SupplyDependency),
        demands=_by_id(session, models.ProductionDemand),
        inventory=_by_id(session, models.Inventory),
        shipments=_by_id(session, models.Shipment),
        scenarios=_by_id(session, models.DisruptionScenario),
        contributions=_by_id(session, models.FundContribution),
    )


def record_contribution(session: Session, contribution_id: str, business_id: str, amount_paise: int):
    insert = postgres_insert if session.get_bind().dialect.name == "postgresql" else sqlite_insert
    contribution = models.FundContribution
    statement = insert(contribution).values(id=contribution_id, business_id=business_id, amount_paise=amount_paise)
    session.execute(statement.on_conflict_do_nothing(index_elements=[contribution.id]))
    entry = session.get(contribution, contribution_id, populate_existing=True)
    session.commit()
    return entry
