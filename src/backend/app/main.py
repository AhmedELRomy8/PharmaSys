from contextlib import asynccontextmanager
from collections.abc import AsyncIterator

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.api import auth, catalog, customers, dashboard, medicines, operations, receipts, reports, returns, sales, setup, shifts, staff, stock_insights, stocktakes, workstation
from app.core.config import settings
from app.core.errors import DomainError
from app.db import SessionFactory, create_schema, engine
from app.seed import seed_demo_data
from app.repositories.opening_catalog import install_opening_catalog


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    await create_schema()
    if settings.seed_demo_data:
        async with SessionFactory() as session:
            await seed_demo_data(session)
    if settings.preload_inventory:
        async with engine.begin() as connection:
            await connection.exec_driver_sql("BEGIN IMMEDIATE")
            await connection.run_sync(install_opening_catalog, settings.default_pharmacy_id)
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
app.include_router(customers.router, prefix="/api")
app.include_router(stock_insights.router, prefix="/api")
app.include_router(stocktakes.router, prefix="/api")
app.include_router(operations.router, prefix="/api")
app.include_router(workstation.router, prefix="/api")
app.include_router(setup.router, prefix="/api")
app.include_router(catalog.router, prefix="/api")
app.include_router(medicines.router, prefix="/api")
app.include_router(receipts.router, prefix="/api")
app.include_router(returns.router, prefix="/api")
app.include_router(sales.router, prefix="/api")
app.include_router(dashboard.router, prefix="/api")
app.include_router(staff.router, prefix="/api")
app.include_router(reports.router, prefix="/api")
app.include_router(shifts.router, prefix="/api")
