from collections.abc import AsyncIterator
from datetime import datetime

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Sale, SaleItem
from app.operations_models import InvoiceReturn
from app.repositories.contracts import RefundReportRow, SalesReportRow


class SQLAlchemyReportingRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def iter_refunds(self, pharmacy_id, start_at, end_at):
        result = await self.session.stream(select(
            InvoiceReturn.created_at, InvoiceReturn.method, InvoiceReturn.total, InvoiceReturn.net,
            InvoiceReturn.cost_recovered, InvoiceReturn.manual_profit_reversal
        ).where(InvoiceReturn.sale_id.is_not(None), InvoiceReturn.pharmacy_id == pharmacy_id,
                InvoiceReturn.created_at >= start_at, InvoiceReturn.created_at < end_at))
        try:
            async for row in result:
                yield RefundReportRow(*row)
        finally:
            await result.close()

    async def iter_sale_rows(
        self,
        pharmacy_id: str,
        start_at: datetime,
        end_at: datetime,
    ) -> AsyncIterator[SalesReportRow]:
        statement = (
            select(
                Sale.id.label("sale_id"),
                Sale.created_at.label("created_at"),
                Sale.total.label("total"),
                Sale.subtotal.label("subtotal"),
                Sale.discount.label("discount"),
                Sale.payment_method.label("payment_method"),
                SaleItem.quantity.label("quantity"),
                SaleItem.unit_cost.label("unit_cost"),
                SaleItem.sale_unit,
                SaleItem.line_total,
            )
            .outerjoin(SaleItem, SaleItem.sale_id == Sale.id)
            .where(
                Sale.pharmacy_id == pharmacy_id,
                Sale.created_at >= start_at,
                Sale.created_at < end_at,
            )
            .order_by(Sale.id, SaleItem.id)
        )
        result = await self.session.stream(statement)
        try:
            async for row in result:
                values = row._mapping
                yield SalesReportRow(
                    sale_id=values["sale_id"],
                    created_at=values["created_at"],
                    total=values["total"],
                    subtotal=values["subtotal"],
                    discount=values["discount"],
                    payment_method=values["payment_method"],
                    quantity=values["quantity"],
                    unit_cost=values["unit_cost"],
                    sale_unit=values["sale_unit"],
                    line_total=values["line_total"],
                )
        finally:
            await result.close()
