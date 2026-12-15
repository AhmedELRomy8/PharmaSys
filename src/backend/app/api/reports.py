from datetime import date
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query
from fastapi.responses import Response
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.dependencies import ReportsUser
from app.core.clock import pharmacy_day_bounds_utc, pharmacy_today
from app.core.errors import DomainError
from app.db import get_session
from app.models import Medicine, Sale, SaleItem
from app.operations_models import InvoiceReturn, InvoiceReturnLine, Purchase, PurchaseLot, Supplier, Warehouse
from app.repositories.report_repository import SQLAlchemyReportingRepository
from app.schemas import SalesReportRead
from app.services.report_service import MAX_REPORT_DAYS, SalesReportService, sales_report_csv

router = APIRouter(prefix="/reports", tags=["Sales reports"])


@router.get("/lines/{section}")
async def report_lines(
    section: Literal["stock", "sold", "received", "customer_returns", "supplier_returns"],
    start: date, end: date, user: ReportsUser, session: Annotated[AsyncSession, Depends(get_session)],
):
    required = {"stock": ("inventory",), "sold": (), "received": ("purchasing",),
                "customer_returns": ("pos", "sale_returns"), "supplier_returns": ("purchasing", "purchase_returns")}
    if not all(key in user.permissions for key in required[section]):
        raise DomainError(403, "You do not have permission for this action.")
    if start > end or end > pharmacy_today() or (end - start).days >= MAX_REPORT_DAYS:
        raise DomainError(422, "Choose a valid report period.")
    pharmacy = user.pharmacy_id
    if section == "stock":
        # Current physical stock only. Unstocked reference-catalog entries do not appear.
        stock = select(Medicine.name, Medicine.barcode, Medicine.stock_quantity.label("quantity"),
                       Medicine.expiry_date.label("expires"), Medicine.loose_units, Medicine.dosage_form, Medicine.pieces_per_strip).where(
            Medicine.pharmacy_id == pharmacy, (Medicine.stock_quantity > 0) | (Medicine.loose_units > 0)).order_by(Medicine.name, Medicine.id)
        counter = (await session.execute(stock)).mappings().all()
        lots = (select(Medicine.name, Medicine.barcode, PurchaseLot.remaining.label("quantity"),
                       PurchaseLot.expires, Warehouse.name.label("warehouse"), PurchaseLot.batch)
                .select_from(PurchaseLot).outerjoin(Purchase).join(Medicine, Medicine.id == PurchaseLot.medicine_id)
                .join(Warehouse, Warehouse.id == func.coalesce(Purchase.warehouse_id, PurchaseLot.opening_warehouse_id))
                .where(Medicine.pharmacy_id == pharmacy, Warehouse.pharmacy_id == pharmacy, PurchaseLot.remaining > 0)
                .order_by(Warehouse.name, Medicine.name, PurchaseLot.expires, PurchaseLot.id))
        return [*counter, *(await session.execute(lots)).mappings().all()]

    lo, hi = pharmacy_day_bounds_utc(start, end)
    if section == "sold":
        source = Sale
        query = (select(Sale.created_at, Sale.invoice_number.label("reference"), SaleItem.medicine_name.label("name"),
                        SaleItem.quantity, SaleItem.unit_label, SaleItem.unit_price.label("price"), SaleItem.line_total.label("amount"))
                 .select_from(Sale).join(SaleItem).order_by(Sale.created_at, Sale.id, SaleItem.id))
    elif section == "received":
        source = Purchase
        query = (select(Purchase.created_at, Purchase.reference, func.coalesce(Purchase.supplier_name, Supplier.name).label("party"),
                        func.coalesce(PurchaseLot.invoice_name, Medicine.name).label("name"),
                        PurchaseLot.quantity, PurchaseLot.cost.label("price"), (PurchaseLot.cost * PurchaseLot.quantity).label("amount"))
                 .select_from(Purchase).join(PurchaseLot).join(Supplier, Supplier.id == Purchase.supplier_id)
                 .join(Medicine, Medicine.id == PurchaseLot.medicine_id).order_by(Purchase.created_at, Purchase.id, PurchaseLot.id))
    else:
        source = InvoiceReturn
        sales = section == "customer_returns"
        ref, name = (Sale.invoice_number, SaleItem.medicine_name) if sales else (
            Purchase.reference, func.coalesce(PurchaseLot.invoice_name, Medicine.name))
        query = (select(InvoiceReturn.id.label("return_id"), InvoiceReturn.created_at, ref.label("reference"),
                        name.label("name"), (SaleItem.unit_label if sales else Medicine.package_unit).label("unit_label"), InvoiceReturnLine.quantity, InvoiceReturnLine.amount)
                 .select_from(InvoiceReturn).join(InvoiceReturnLine))
        if sales:
            query = query.join(Sale, Sale.id == InvoiceReturn.sale_id).join(SaleItem, SaleItem.id == InvoiceReturnLine.sale_item_id)
        else:
            query = (query.join(Purchase, Purchase.id == InvoiceReturn.purchase_id)
                     .join(PurchaseLot, PurchaseLot.id == InvoiceReturnLine.lot_id).join(Medicine, Medicine.id == PurchaseLot.medicine_id))
        query = query.order_by(InvoiceReturn.created_at, InvoiceReturn.id, InvoiceReturnLine.id)
    rows = await session.execute(query.where(source.pharmacy_id == pharmacy, source.created_at >= lo, source.created_at < hi))
    return rows.mappings().all()


@router.get("/sales", response_model=SalesReportRead)
async def sales_report(
    admin: ReportsUser,
    session: Annotated[AsyncSession, Depends(get_session)],
    start_date: Annotated[date, Query(description="First pharmacy-local date in the report")],
    end_date: Annotated[date, Query(description="Last pharmacy-local date in the report")],
) -> SalesReportRead:
    return await SalesReportService(SQLAlchemyReportingRepository(session)).generate(admin, start_date, end_date)


@router.get("/sales.csv", response_class=Response)
async def sales_report_download(
    admin: ReportsUser,
    session: Annotated[AsyncSession, Depends(get_session)],
    start_date: Annotated[date, Query(description="First pharmacy-local date in the report")],
    end_date: Annotated[date, Query(description="Last pharmacy-local date in the report")],
) -> Response:
    report = await SalesReportService(SQLAlchemyReportingRepository(session)).generate(admin, start_date, end_date)
    filename = f"pharmasys-sales-{start_date.isoformat()}-to-{end_date.isoformat()}.csv"
    return Response(
        content=sales_report_csv(report),
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
