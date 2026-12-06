from sqlalchemy import create_engine, inspect

from app.db import _add_cost_snapshot_columns


def test_add_cost_columns_to_existing_mvp_database() -> None:
    engine = create_engine("sqlite+pysqlite:///:memory:")
    with engine.begin() as connection:
        connection.exec_driver_sql("CREATE TABLE medicines (id INTEGER PRIMARY KEY)")
        connection.exec_driver_sql("CREATE TABLE sale_items (id INTEGER PRIMARY KEY)")

        _add_cost_snapshot_columns(connection)
        _add_cost_snapshot_columns(connection)

        inspector = inspect(connection)
        assert "unit_cost" in {column["name"] for column in inspector.get_columns("medicines")}
        assert "unit_cost" in {column["name"] for column in inspector.get_columns("sale_items")}
