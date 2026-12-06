from datetime import timedelta

from app.core.clock import pharmacy_today
from app.models import User
from app.repositories.contracts import DashboardRepository, SaleRepository
from app.schemas import DashboardSummary


class DashboardService:
    def __init__(self, dashboard: DashboardRepository, sales: SaleRepository) -> None:
        self.dashboard = dashboard
        self.sales = sales

    async def summary(self, user: User) -> DashboardSummary:
        today = pharmacy_today()
        stock, low_stock, expiring = await self.dashboard.inventory_counts(
            user.pharmacy_id,
            today,
            today + timedelta(days=90),
        )
        revenue, count = await self.sales.totals_for_day(user.pharmacy_id, today, today)
        recent = await self.sales.recent_for_pharmacy(user.pharmacy_id)
        return DashboardSummary(
            sales_today=revenue,
            orders_today=count,
            items_in_stock=stock,
            low_stock_count=low_stock,
            expiring_soon_count=expiring,
            recent_sales=recent,
        )
