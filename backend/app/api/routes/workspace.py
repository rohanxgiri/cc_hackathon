from fastapi import APIRouter, HTTPException
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError

from ... import schemas
from ...repositories import record_contribution
from ...services.exposure import rupees
from ...services.market import inventory_rows, market_distribution
from ...services.network import TransportNetwork
from ...services.resilience_fund import describe_fund
from ...services.workspace import businesses_view, dashboard_view, network_view, scenarios_view, shipments_view
from ..dependencies import Database, Supply, get_run

router = APIRouter(tags=["Workspace"])


@router.get("/health")
def health(session: Database) -> dict[str, str]:
    try:
        session.execute(text("SELECT 1"))
    except SQLAlchemyError as error:
        raise HTTPException(status_code=503, detail="The database is unavailable.") from error
    return {"status": "ok"}


@router.get("/dashboard", response_model=schemas.Dashboard)
def dashboard(session: Database, data: Supply, simulation_id: schemas.Identifier | None = None):
    run = get_run(session, simulation_id) if simulation_id else None
    return dashboard_view(data, run.result if run else {}, (run.optimization or {}) if run else {})


@router.get("/businesses", response_model=list[schemas.Business])
def businesses(data: Supply):
    return businesses_view(data)


@router.get("/network", response_model=schemas.Network)
def network(session: Database, data: Supply, simulation_id: schemas.Identifier | None = None):
    run = get_run(session, simulation_id) if simulation_id else None
    return network_view(data, run.result if run else {})


@router.get("/network/reachability")
def reachability(source_id: schemas.Identifier, session: Database, data: Supply, simulation_id: schemas.Identifier | None = None):
    if source_id not in data.nodes:
        raise HTTPException(status_code=404, detail="Unknown transportation node.")
    state = get_run(session, simulation_id).result if simulation_id else {}
    return {
        "source_id": source_id,
        "reachable_node_ids": TransportNetwork(data).reachable(
            source_id, set(state.get("blocked_edge_ids", [])), set(state.get("blocked_node_ids", [])),
        ),
    }


@router.get("/shipments", response_model=list[schemas.Shipment])
def shipments(session: Database, data: Supply, simulation_id: schemas.Identifier | None = None):
    run = get_run(session, simulation_id) if simulation_id else None
    return shipments_view(data, run.result if run else {})


@router.get("/market", response_model=list[schemas.MarketRow])
def market(data: Supply, horizon_days: schemas.HorizonDays = 7, state: str | None = None, material_id: str | None = None):
    return [
        row for row in market_distribution(data, horizon_days)
        if (state is None or row["state"].casefold() == state.casefold())
        and (material_id is None or row["material_id"] == material_id)
    ]


@router.get("/inventory", response_model=list[schemas.InventoryRow])
def inventory(data: Supply, horizon_days: schemas.HorizonDays = 7, business_id: str | None = None, material_id: str | None = None):
    return [
        row for row in inventory_rows(data, horizon_days)
        if (business_id is None or row["business_id"] == business_id)
        and (material_id is None or row["material_id"] == material_id)
    ]


@router.get("/materials", response_model=list[schemas.MaterialGrade])
def materials(data: Supply):
    return [
        {"id": grade.id, "name": grade.name, "family": grade.family, "grade": grade.grade,
         "compatible_material_ids": sorted(offered for required, offered in data.compatibility if required == grade.id)}
        for grade in data.materials.values()
    ]


@router.get("/scenarios", response_model=list[schemas.Scenario])
def scenarios(data: Supply):
    return scenarios_view(data)


@router.get("/fund", response_model=schemas.Fund)
def fund(session: Database, data: Supply, simulation_id: schemas.Identifier | None = None):
    saved = get_run(session, simulation_id).optimization if simulation_id else None
    return describe_fund(data, (saved or {}).get("fund_allocations", []))


@router.post("/fund/contributions", response_model=schemas.FundContribution)
def contribute(request: schemas.FundContributionRequest, session: Database, data: Supply):
    member = data.businesses.get(request.business_id)
    if member is None or not member.fund_member:
        raise HTTPException(status_code=422, detail="Only fund members can record a simulated contribution.")
    amount_paise = int(request.amount_inr * 100)
    entry = record_contribution(session, request.contribution_id, member.id, amount_paise)
    if entry.business_id != member.id or entry.amount_paise != amount_paise:
        raise HTTPException(status_code=409, detail="This contribution ID already records a different contribution.")
    return {"contribution_id": entry.id, "business_id": entry.business_id, "amount_inr": rupees(entry.amount_paise)}
