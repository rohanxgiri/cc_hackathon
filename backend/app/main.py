from contextlib import asynccontextmanager

from fastapi import APIRouter, FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .api.routes import simulation, workspace
from .config import Settings
from .database import initialize, make_engine, session_factory
from .seed import seed_database


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or Settings()

    @asynccontextmanager
    async def lifespan(app):
        engine = make_engine(settings)
        try:
            initialize(engine, settings)
            if settings.auto_seed:
                seed_database(engine)
            app.state.session_factory = session_factory(engine)
            yield
        finally:
            engine.dispose()

    app = FastAPI(
        title="RESILIENCE 360",
        version="1.0.0",
        description="Synthetic supply-chain intelligence, disruption simulation, and collective recovery.",
        lifespan=lifespan,
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.allowed_origins,
        allow_methods=["GET", "POST", "OPTIONS"],
        allow_headers=["Accept", "Content-Type"],
    )
    api = APIRouter(prefix="/api/v1")
    api.include_router(workspace.router)
    api.include_router(simulation.router)
    app.include_router(api)
    return app


app = create_app()
