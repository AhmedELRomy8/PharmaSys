from datetime import date
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query
from fastapi.responses import Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.dependencies import ReportsUser
from app.db import get_session
from app.repositories.report_repository import SQLAlchemyReportingRepository
from app.schemas import SalesReportRead
from app.services.report_lines import report_lines as load_lines
from app.services.report_service import (
    SalesReportService,
    sales_report_csv,
)

router = APIRouter(prefix="/reports", tags=["Sales reports"])


@router.get("/lines/{section}")
async def report_lines(
    section: Literal["stock", "sold", "received", "customer_returns", "supplier_returns"],
    start: date,
    end: date,
    user: ReportsUser,
    session: Annotated[AsyncSession, Depends(get_session)],
):
    return await load_lines(section, start, end, user, session)


@router.get("/sales", response_model=SalesReportRead)
async def sales_report(
    admin: ReportsUser,
    session: Annotated[AsyncSession, Depends(get_session)],
    start_date: Annotated[date, Query(description="First pharmacy-local date in the report")],
    end_date: Annotated[date, Query(description="Last pharmacy-local date in the report")],
) -> SalesReportRead:
    return await SalesReportService(SQLAlchemyReportingRepository(session)).generate(
        admin, start_date, end_date
    )


@router.get("/sales.csv", response_class=Response)
async def sales_report_download(
    admin: ReportsUser,
    session: Annotated[AsyncSession, Depends(get_session)],
    start_date: Annotated[date, Query(description="First pharmacy-local date in the report")],
    end_date: Annotated[date, Query(description="Last pharmacy-local date in the report")],
) -> Response:
    report = await SalesReportService(SQLAlchemyReportingRepository(session)).generate(
        admin, start_date, end_date
    )
    filename = f"pharmasys-sales-{start_date.isoformat()}-to-{end_date.isoformat()}.csv"
    return Response(
        content=sales_report_csv(report),
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
