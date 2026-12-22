from pathlib import Path
from typing import Annotated

from fastapi import APIRouter, Body
from fastapi.responses import FileResponse
from starlette.background import BackgroundTask
from starlette.concurrency import run_in_threadpool

from app.api.dependencies import DB, SettingsAdmin, StockEditor
from app.services import workstation

router = APIRouter(prefix="/workstation", tags=["Workstation"])


@router.get("/packs")
async def lookup(barcode: str, user: StockEditor, db: DB):
    return await workstation.lookup(barcode, user, db)


@router.post("/packs/import")
async def import_packs(
    user: SettingsAdmin,
    db: DB,
    content: Annotated[str, Body(media_type="text/plain", max_length=2000000)],
):
    return await workstation.import_packs(user, db, content)


@router.get("/backup")
async def backup(user: SettingsAdmin):
    filename = await run_in_threadpool(workstation.backup, user)
    return FileResponse(
        filename,
        filename="PharmaSys-backup.sqlite3",
        media_type="application/octet-stream",
        headers={"Cache-Control": "no-store"},
        background=BackgroundTask(Path(filename).unlink),
    )
