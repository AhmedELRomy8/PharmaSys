from sqlalchemy import create_engine, text
from app.db import _migrate_usernames


def test_existing_login_names_are_unique_and_migration_can_run_twice():
    with create_engine("sqlite://").begin() as connection:
        connection.exec_driver_sql("CREATE TABLE users (id INTEGER PRIMARY KEY, email TEXT UNIQUE, password_hash TEXT)")
        for index, email in enumerate(("ali@one.test", "ali@two.test", "ali-2@three.test"), 1):
            connection.execute(text("INSERT INTO users VALUES (:id, :email, 'existing')"), {"id": index, "email": email})
        _migrate_usernames(connection)
        _migrate_usernames(connection)
        rows = connection.exec_driver_sql("SELECT username, legacy_email, password_hash FROM users ORDER BY id").all()
        assert rows == [("ali", "ali@one.test", "existing"), ("ali-2", "ali@two.test", "existing"),
                        ("ali-2-2", "ali-2@three.test", "existing")]
