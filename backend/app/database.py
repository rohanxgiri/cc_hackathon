from sqlalchemy import create_engine, event, text
from sqlalchemy.engine import Engine, make_url
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool
from sqlalchemy.schema import CreateSchema

from .config import Settings
from .models import Base


def make_engine(settings: Settings) -> Engine:
    url = make_url(settings.database_url)
    if url.drivername in {"postgres", "postgresql"}:
        url = url.set(drivername="postgresql+psycopg")
    if url.get_backend_name() == "postgresql":
        return create_engine(
            url,
            pool_pre_ping=True,
            pool_size=5,
            max_overflow=2,
            execution_options={"schema_translate_map": {None: settings.postgres_schema}},
        )
    if url.get_backend_name() != "sqlite":
        raise ValueError("DATABASE_URL must point to SQLite or PostgreSQL.")

    options = {"poolclass": StaticPool} if url.database in (None, ":memory:") else {}
    engine = create_engine(url, connect_args={"check_same_thread": False, "timeout": 15}, **options)

    @event.listens_for(engine, "connect")
    def enable_foreign_keys(connection, _record):
        cursor = connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()

    return engine


def initialize(engine: Engine, settings: Settings) -> None:
    with engine.begin() as connection:
        if engine.dialect.name == "postgresql":
            connection.execute(
                text("SELECT pg_advisory_xact_lock(hashtext(:schema_name))"),
                {"schema_name": settings.postgres_schema},
            )
            connection.execute(CreateSchema(settings.postgres_schema, if_not_exists=True))
        else:
            connection.exec_driver_sql("BEGIN IMMEDIATE")
        Base.metadata.create_all(connection)


def session_factory(engine: Engine):
    return sessionmaker(bind=engine, expire_on_commit=False)
