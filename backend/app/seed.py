import json

from sqlalchemy.dialects.postgresql import insert as postgres_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.engine import Engine

from .config import DATA_DIR, Settings
from .database import initialize, make_engine
from .models import Base


def seed_database(engine: Engine) -> None:
    data = json.loads((DATA_DIR / "india_demo.json").read_text(encoding="utf-8"))
    insert = postgres_insert if engine.dialect.name == "postgresql" else sqlite_insert
    with engine.begin() as connection:
        for table in Base.metadata.sorted_tables:
            rows = data.get(table.name)
            if rows:
                statement = insert(table).values(rows)
                connection.execute(statement.on_conflict_do_nothing(index_elements=list(table.primary_key.columns)))


def main() -> None:
    settings = Settings()
    engine = make_engine(settings)
    try:
        initialize(engine, settings)
        seed_database(engine)
    finally:
        engine.dispose()
    print("Seeded the RESILIENCE 360 demo dataset.")


if __name__ == "__main__":
    main()
