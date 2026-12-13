from decimal import ROUND_CEILING

from fastapi import APIRouter, HTTPException

from ... import schemas
from ...repositories.runs import create_run, reset_runs, save_recovery
from ...services.disruption import run_crisis
from ...services.exposure import HOURS_PER_DAY
from ...services.optimizer import RecoverySettings, optimize, stress_test
from ..dependencies import Database, Supply, get_run

router = APIRouter(tags=["Simulation and recovery"])


def _parameters(request: schemas.SimulateRequest, data: Supply) -> dict:
    if request.scenario_id is not None:
        scenario = data.scenarios.get(request.scenario_id)
        if scenario is None:
            raise HTTPException(status_code=404, detail="Unknown disruption scenario.")
        disruption = dict(scenario.parameters)
    else:
        disruption = request.disruption.model_dump()
    if "edge_ids" in disruption:
        unknown = sorted(set(disruption["edge_ids"]) - data.edges.keys())
        if unknown:
            raise HTTPException(status_code=422, detail=f"Unknown transportation edges: {', '.join(unknown)}.")
        disruption["edge_ids"] = list(dict.fromkeys(disruption["edge_ids"]))
    if "node_id" in disruption and disruption["node_id"] not in {item.node_id for item in data.warehouses.values()}:
        raise HTTPException(status_code=422, detail="Warehouse closure requires a warehouse node ID.")
    if "supplier_id" in disruption and disruption["supplier_id"] not in data.suppliers:
        raise HTTPException(status_code=422, detail="Unknown supplier ID.")
    if "shipment_id" in disruption:
        shipment = data.shipments.get(disruption["shipment_id"])
        if shipment is None or shipment.status != "in_transit":
            raise HTTPException(status_code=422, detail="A breakdown requires the ID of an in-transit shipment.")
    disruption["severity"] = request.severity
    disruption["extra_hours"] = int((request.additional_delay_days * HOURS_PER_DAY).to_integral_value(rounding=ROUND_CEILING))
    return disruption


@router.post("/simulate", response_model=schemas.Simulation, status_code=201)
def simulate(request: schemas.SimulateRequest, session: Database, data: Supply):
    disruption = _parameters(request, data)
    crisis = run_crisis(data, disruption, request.horizon_days)
    return create_run(session, request.scenario_id, disruption, crisis.result)


@router.get("/simulations/{simulation_id}", response_model=schemas.Simulation)
def simulation(simulation_id: schemas.Identifier, session: Database):
    return get_run(session, simulation_id).result


@router.post("/recovery/optimize", response_model=schemas.RecoveryPlan)
def recover(request: schemas.OptimizeRequest, session: Database, data: Supply):
    run = get_run(session, request.simulation_id)
    crisis = run_crisis(data, run.disruption, run.horizon_days)
    settings = RecoverySettings(
        available_fund_paise=int(request.available_fund_inr * 100) if request.available_fund_inr is not None else None,
        allow_inventory_bridging=request.allow_inventory_bridging,
        allow_rerouting=request.allow_rerouting,
        allow_shared_transport=request.allow_shared_transport,
    )
    result = save_recovery(session, run.id, optimize(data, crisis, settings))
    if result is None:
        raise HTTPException(status_code=404, detail="This simulation was reset while recovery was running.")
    return result


@router.get("/simulations/{simulation_id}/recovery", response_model=schemas.RecoveryPlan)
def recovery(simulation_id: schemas.Identifier, session: Database):
    saved = get_run(session, simulation_id).optimization
    if saved is None:
        raise HTTPException(status_code=404, detail="This simulation has no optimized recovery plan yet.")
    return saved


@router.post("/fund/stress-test", response_model=list[schemas.FundStressResult])
def fund_stress(request: schemas.FundStressRequest, session: Database, data: Supply):
    run = get_run(session, request.simulation_id)
    crisis = run_crisis(data, run.disruption, run.horizon_days)
    return stress_test(data, crisis, request.reserve_percentages)


@router.post("/reset", response_model=schemas.ResetResult)
def reset(session: Database) -> dict:
    return {"status": "ok", "deleted_simulations": reset_runs(session)}
