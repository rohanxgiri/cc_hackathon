import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.database import initialize, make_engine, session_factory
from app.main import create_app
from app.repositories import load_supply_data
from app.seed import seed_database


@pytest.fixture
def engine():
    settings = Settings(database_url="sqlite:///:memory:")
    database = make_engine(settings)
    initialize(database, settings)
    seed_database(database)
    try:
        yield database
    finally:
        database.dispose()


@pytest.fixture
def supply(engine):
    with session_factory(engine)() as session:
        return load_supply_data(session)


@pytest.fixture
def client(tmp_path):
    database_url = f"sqlite:///{(tmp_path / 'test.sqlite3').as_posix()}"
    with TestClient(create_app(Settings(database_url=database_url, auto_seed=True))) as test_client:
        yield test_client
