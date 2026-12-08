from pathlib import Path
import gzip
import json
import sqlite3
from contextlib import closing
import subprocess
import sys
import venv


BACKEND = Path(__file__).resolve().parent
BUILD = BACKEND / "build" / "pyinstaller"
OUTPUT = BACKEND / "dist"
VENV = BACKEND / ".venv"


def build_python() -> Path:
    executable = VENV / ("Scripts/python.exe" if sys.platform == "win32" else "bin/python")
    if not executable.exists():
        venv.EnvBuilder(with_pip=True).create(VENV)

    subprocess.run(
        [
            str(executable),
            "-m",
            "pip",
            "install",
            "--disable-pip-version-check",
            "-r",
            str(BACKEND / "requirements-desktop.txt"),
        ],
        check=True,
        cwd=BACKEND,
    )
    return executable


def main() -> None:
    python = build_python()
    catalog_path = BACKEND / "build/catalog/egyptian-products.sqlite3"
    catalog_path.parent.mkdir(exist_ok=True, parents=True)
    data = BACKEND / "app/data"
    with gzip.open(data / "inventory.json.gz", "rt", encoding="utf-8") as stream:
        products = json.load(stream)
    with closing(sqlite3.connect(catalog_path)) as db, db:
        db.execute("CREATE TABLE IF NOT EXISTS products (barcode TEXT PRIMARY KEY, name TEXT, arabic TEXT, maker TEXT, ingredient TEXT) WITHOUT ROWID")
        db.execute("DELETE FROM products")
        db.executemany("INSERT INTO products VALUES (?, ?, ?, ?, ?)", products)
    command = [
        str(python),
        "-m",
        "PyInstaller",
        "--noconfirm",
        "--clean",
        "--onedir",
        "--name",
        "PharmaSysBackend",
        "--distpath",
        str(OUTPUT),
        "--workpath",
        str(BUILD),
        "--specpath",
        str(BUILD),
        "--paths",
        str(BACKEND),
        "--collect-submodules",
        "app",
        "--add-data",
        f"{catalog_path}:app/data",
        "--add-data",
        f"{data / 'ingredient-reference.sqlite'}:app/data",
        "--add-data",
        f"{data / 'packs.json.gz'}:app/data",
        "--add-data",
        f"{data / 'NOTICE.md'}:app/data",
        "--collect-submodules",
        "aiosqlite",
        "--hidden-import",
        "sqlalchemy.dialects.sqlite.aiosqlite",
        str(BACKEND / "run_desktop.py"),
    ]
    subprocess.run(command, check=True, cwd=BACKEND)


if __name__ == "__main__":
    main()
