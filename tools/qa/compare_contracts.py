"""Compare two local checkouts with the same dependencies and a fresh SQLite database per run."""

import argparse
import asyncio
import hashlib
import json
import os
import secrets
import subprocess
import sys
import tempfile
from pathlib import Path


def canonical(value):
    return json.dumps(value, sort_keys=True, ensure_ascii=False, separators=(",", ":")).encode()


async def snapshot(checkout: Path, output: Path):
    sys.path.insert(0, str(checkout.resolve() / "src/backend"))
    os.environ.update(
        PHARMASYS_DATABASE_URL="sqlite+aiosqlite:///:memory:",
        PHARMASYS_PRELOAD_INVENTORY="false",
        PHARMASYS_SEED_DEMO_DATA="false",
        PHARMASYS_SECRET_KEY=secrets.token_hex(32),
    )
    from app.main import app, create_schema, engine

    try:
        spec = app.openapi()
        (output / "openapi.json").write_bytes(canonical(spec))
        await create_schema()
        async with engine.connect() as connection:
            rows = await connection.exec_driver_sql(
                "SELECT type, name, tbl_name, sql FROM sqlite_master "
                "WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name"
            )
            (output / "sqlite.json").write_bytes(canonical([list(row) for row in rows]))
    finally:
        await engine.dispose()


def compare(original: Path, candidate: Path):
    with tempfile.TemporaryDirectory(prefix="pharmasys-contracts-") as folder:
        paths = [Path(folder) / name for name in ("before", "after")]
        for checkout, output in zip((original, candidate), paths):
            output.mkdir()
            subprocess.run(
                [
                    sys.executable,
                    str(Path(__file__).resolve()),
                    str(checkout.resolve()),
                    "--capture",
                    str(output),
                ],
                cwd=folder,
                check=True,
            )
        different = []
        for name in ("openapi.json", "sqlite.json"):
            old, new = ((folder / name).read_bytes() for folder in paths)
            print(name, hashlib.sha256(new).hexdigest())
            if old != new:
                different.append(name)
        if different:
            raise SystemExit("Changed contracts in " + ", ".join(different))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("original", type=Path)
    parser.add_argument("--candidate", type=Path, default=Path(__file__).resolve().parents[2])
    parser.add_argument("--capture", type=Path, help=argparse.SUPPRESS)
    args = parser.parse_args()
    if args.capture:
        asyncio.run(snapshot(args.original, args.capture))
    else:
        compare(args.original, args.candidate)
