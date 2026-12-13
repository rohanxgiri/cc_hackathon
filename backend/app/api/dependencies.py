from typing import Annotated

from fastapi import Depends, HTTPException, Request
from sqlalchemy.orm import Session

from ..models import SimulationRun
from ..repositories import SupplyData, load_supply_data


def get_session(request: Request):
    with request.app.state.session_factory() as session:
        yield session


Database = Annotated[Session, Depends(get_session)]


def get_supply(session: Database) -> SupplyData:
    return load_supply_data(session)


Supply = Annotated[SupplyData, Depends(get_supply)]


def get_run(session: Session, simulation_id: str) -> SimulationRun:
    run = session.get(SimulationRun, simulation_id)
    if run is None:
        raise HTTPException(status_code=404, detail="Simulation not found. Run a scenario first.")
    return run
