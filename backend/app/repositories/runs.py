from uuid import uuid4

from sqlalchemy import delete, update
from sqlalchemy.orm import Session

from .. import models


def create_run(session: Session, scenario_id: str | None, disruption: dict, result: dict) -> dict:
    run_id = str(uuid4())
    result = {"simulation_id": run_id, **result}
    session.add(models.SimulationRun(
        id=run_id, scenario_id=scenario_id, horizon_days=result["horizon_days"], disruption=disruption, result=result,
    ))
    session.flush()
    session.add_all([
        models.BusinessImpact(
            run_id=run_id, demand_id=impact["demand_id"], original_loss_paise=impact["estimated_loss_paise"],
            details=impact,
        )
        for impact in result["business_impacts"]
    ])
    session.commit()
    return result


def save_recovery(session: Session, run_id: str, result: dict) -> dict | None:
    session.rollback()
    result = {"simulation_id": run_id, **result}
    updated = session.execute(
        update(models.SimulationRun).where(models.SimulationRun.id == run_id).values(optimization=result)
    )
    if updated.rowcount == 0:
        session.rollback()
        return None
    session.execute(delete(models.RecoveryPlan).where(models.RecoveryPlan.run_id == run_id))
    funds = {allocation["demand_id"]: allocation for allocation in result["fund_allocations"]}
    for plan in result["plans"]:
        row = models.RecoveryPlan(
            run_id=run_id, demand_id=plan["demand_id"], strategy=plan["strategy"],
            remaining_loss_paise=plan["remaining_loss_paise"], recovery_cost_paise=plan["recovery_cost_paise"], details=plan,
        )
        session.add(row)
        session.flush()
        session.add_all([
            models.InventoryAllocation(plan_id=row.id, inventory_id=inventory_id, quantity_kg=quantity)
            for inventory_id, quantity in plan["inventory_kg"].items()
        ])
        session.add_all([
            models.TransportationAllocation(plan_id=row.id, edge_id=edge_id, quantity_kg=quantity)
            for edge_id, quantity in plan["transportation_kg"].items()
        ])
        fund = funds.get(plan["demand_id"])
        if fund:
            session.add(models.FundAllocation(
                plan_id=row.id, business_id=fund["business_id"], amount_paise=fund["amount_paise"],
            ))
    session.commit()
    return result


def reset_runs(session: Session) -> int:
    deleted = session.execute(delete(models.SimulationRun))
    session.commit()
    return deleted.rowcount
