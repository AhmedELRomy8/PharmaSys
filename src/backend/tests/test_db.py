from sqlalchemy import create_engine, inspect

from app.db import _add_cost_snapshot_columns, _add_lot_retail_price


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


def test_old_purchase_lots_keep_their_historical_cost_when_retail_price_is_added():
    engine = create_engine("sqlite+pysqlite:///:memory:")
    with engine.begin() as connection:
        connection.exec_driver_sql("CREATE TABLE purchase_lots (id INTEGER PRIMARY KEY, cost NUMERIC)")
        connection.exec_driver_sql("INSERT INTO purchase_lots VALUES (1, 12.50)")
        _add_lot_retail_price(connection)
        _add_lot_retail_price(connection)
        assert connection.exec_driver_sql("SELECT cost, retail_price FROM purchase_lots").one() == (12.5, None)
