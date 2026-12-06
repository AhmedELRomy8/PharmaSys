from contextlib import asynccontextmanager
from collections.abc import AsyncIterator

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.api import auth, catalog, dashboard, medicines, operations, reports, sales, setup, shifts, staff, workstation
from app.core.config import settings
from app.core.errors import DomainError
from app.db import SessionFactory, create_schema
from app.seed import seed_demo_data


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    await create_schema()
    if settings.seed_demo_data:
        async with SessionFactory() as session:
            await seed_demo_data(session)
    yield


app = FastAPI(
    title=settings.app_name,
    description="Layered pharmacy POS and inventory API for the PharmaSys MVP.",
    version="0.1.0",
    lifespan=lifespan,
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.allowed_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(DomainError)
async def domain_error_handler(_: Request, error: DomainError) -> JSONResponse:
    return JSONResponse(status_code=error.status_code, content={"detail": error.detail})


@app.get("/api/health", tags=["Health"])
async def health() -> dict[str, str]:
    return {"status": "ok"}


app.include_router(auth.router, prefix="/api")
app.include_router(operations.router, prefix="/api")
app.include_router(workstation.router, prefix="/api")
app.include_router(setup.router, prefix="/api")
app.include_router(catalog.router, prefix="/api")
app.include_router(medicines.router, prefix="/api")
app.include_router(sales.router, prefix="/api")
app.include_router(dashboard.router, prefix="/api")
app.include_router(staff.router, prefix="/api")
app.include_router(reports.router, prefix="/api")
app.include_router(shifts.router, prefix="/api")
