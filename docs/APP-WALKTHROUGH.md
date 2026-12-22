# PharmaSys application walkthrough

[Run locally](../README.md#run-from-source) · [Operational guide](../README.md#a-day-in-the-pharmacy) · [HTTP API](api.md) · [Diagram gallery](diagrams/README.md) · [Data dictionary](diagrams/database.md#data-dictionary)

Start with one package. Record how it entered the pharmacy, follow it to the counter, sell one unit, then check the invoice, physical balance and cash movement. This guide links each step to the files that implement it.

## Start a development session

Follow the [two-terminal setup](../README.md#run-from-source). The API starts in `src/backend` and uses `./pharmasys.db` by default. [Application startup](../src/backend/app/main.py) initializes the database and checks whether to seed it. Changing the working directory can change which relative database file you see.

### Development demo accounts

| Account | Username | Password | Default starting access |
| --- | --- | --- | --- |
| Administrator | `admin` | `Pharmacy123!` | All permissions |
| Staff | `cashier` | `Pharmacy123!` | POS, inventory lookup, own shifts, settings |

These accounts come from the [development seed](../src/backend/app/seed.py). Use an isolated test database. A packaged workstation disables this seed and creates its own first administrator. For a repeatable test with no real records, follow [Try a sale](../README.md#try-a-sale).

### Configuration boundaries

[Backend settings](../src/backend/app/core/config.py) read environment variables prefixed with `PHARMASYS_` and an optional local `.env`. Keep secrets and pharmacy records outside version control.

| Setting suffix | Development default | Desktop host behavior |
| --- | --- | --- |
| `DATABASE_URL` | SQLite in the working directory | `pharmasys.db` in the desktop data directory |
| `SEED_DEMO_DATA` | true | false |
| `PRELOAD_INVENTORY` | false | true, with [revision tracking](../src/backend/app/repositories/opening_catalog.py) |
| `ALLOW_INITIAL_ADMIN_SETUP` | false | true for an empty installation |
| `ALLOW_LOCAL_BACKUP` | false | true, with administrator and database restrictions |
| `SECRET_KEY` | Development value | Supplied by the desktop process |
| `CORS_ORIGINS` | Local Vite origins on port 5173 | Application origin |

By default [api.ts](../src/frontend/src/api.ts) sends browser requests to `http://127.0.0.1:8000/api`. A local Vite override, `VITE_API_URL`, must include the `/api` prefix. If the web origin changes, include it in `PHARMASYS_CORS_ORIGINS` on the backend. Restart the affected development server after a configuration change. Electron provides its own API URL.

## Sign-in and team access

1. [App.tsx](../src/frontend/src/App.tsx) selects setup, login or the workspace. [LoginPage](../src/frontend/src/components/LoginPage.tsx) submits credentials through the [API client](../src/frontend/src/api.ts).
2. The [auth router](../src/backend/app/api/auth.py) delegates to [AuthService](../src/backend/app/services/auth_service.py). The service looks up the user, verifies bcrypt and checks activation. Unknown credentials produce 401. An inactive account with the correct password receives 403.
3. The client keeps the returned token in session storage. [Security helpers](../src/backend/app/core/security.py) sign and verify the expiring token. [Dependencies](../src/backend/app/api/dependencies.py) reload the user for protected requests. Account changes therefore affect the next server check.
4. At sign-in, [LoginShiftPrompt](../src/frontend/src/components/LoginShiftPrompt.tsx) checks for an existing shift when the account has shift access. With no active shift, the user can start now or defer. The client opens the POS if granted, then falls back to the first permitted screen or an empty-access message. Nine screen permissions and three action permissions are listed in [access.py](../src/backend/app/core/access.py).
5. [StaffPage](../src/frontend/src/pages/StaffPage.tsx) lets authorized operators view the team. Editing needs administrator status plus staff access. [StaffService](../src/backend/app/services/staff_service.py) checks unique usernames, protects the signed-in administrator and validates dependent permissions. Inventory management requires inventory. Each return grant requires its parent invoice screen.

## Products, counts and purchasing

| Step | Interface | Server behavior |
| --- | --- | --- |
| Identify a package | [Inventory](../src/frontend/src/pages/InventoryPage.tsx) | [Lookup](../src/backend/app/api/workstation.py) helps prefill details. Check the actual pack. The [medicine service](../src/backend/app/services/medicine_service.py) generates a PS code for a blank barcode. A duplicate in the same pharmacy is rejected. |
| Record opening stock | [Stocktake](../src/frontend/src/pages/StocktakePage.tsx) | [Counts](../src/backend/app/api/stocktakes.py) compare the expected balance with current stock and record before and after values. An opening count creates no supplier debt. |
| Suggest an order | [Purchasing](../src/frontend/src/pages/PurchasingPage.tsx) | [Operations](../src/backend/app/api/operations.py) subtracts valid whole packs at the counter and in reserve from the minimum. A positive shortfall becomes a draft. Loose units do not make a whole pack. |
| Receive goods | Purchasing | Select supplier and warehouse, then enter reference, expiry month, retail price, pharmacy price or discount, VAT and payment. The saved purchase creates lots and a supplier ledger entry. A repeated supplier reference is rejected. |
| Replenish the counter | Purchasing | Transfer available, unexpired whole packs from a lot. While the counter holds stock, a different expiry stays in reserve. The transfer records the operator and adjusts both balances. |
| Reconcile the supplier | Purchasing | A purchase of EGP 1,000 with EGP 600 paid adds EGP 400 to the balance. A later payment of EGP 150 leaves EGP 250 owed. A supplier credit allows collection in the opposite direction. |

An edited draft can be exported to CSV or copied into an invoice editor. Neither action receives stock. To demonstrate the distinction, compare the lot balance before copying and after confirming the invoice.

For labels, choose the correct lot or counter expiry and preview Code 128 on the selected paper. The [printing utility](../src/frontend/src/printing.ts) and the desktop printer selection handle output. Test the physical dimensions and scan the printed result on the target device.

## Checkout and retry

[Checkout sequence](diagrams/exports/sequence-sale.png) · [Invoice lifecycle](diagrams/exports/state-sale.png) · [Sale tables](diagrams/database.md#sales-and-customer-credit)

1. [PointOfSalePage](../src/frontend/src/pages/PointOfSalePage.tsx) accepts a search or scan. [Catalog routes](../src/backend/app/api/catalog.py) scope results to the pharmacy. A keyboard scanner submits the barcode like typed input. Choose a selling unit if several are enabled.
2. [Unit conversion](../src/backend/app/core/package_units.py) expresses stock in the smallest available unit. With two strips of ten pieces per pack, two complete packs and three loose pieces represent 43 pieces. Selling one strip and two pieces consumes 12, leaving one pack and 11 loose pieces.
3. Payment stays in the sale panel. F10 submits the invoice. The [sale service](../src/backend/app/services/sale_service.py) aggregates demand across units of the same product, checks availability and expiry against the pharmacy day, and verifies expected prices and factors when provided. An administrator can subtract a fixed amount before tax. Monetary values are rounded to two decimals.
4. Cash requires enough money received. The API can represent card payments. The current till offers cash or an account balance. Delivery requires full payment. Customer credit requires a selected account and an initial payment below the total. A sale of EGP 100 with EGP 30 paid creates EGP 70 due.
5. The [payment hook](../src/frontend/src/pos/usePayment.ts) associates each checkout attempt with a UUID and keeps it for an unchanged retry. The [checkout workflow](../src/backend/app/services/checkout_service.py) checks the stored request hash, pharmacy and cashier on a retry. A matching key and request return the saved invoice. Reusing the key for a different request causes a conflict.
6. [SaleRepository](../src/backend/app/repositories/sale_repository.py) checks the latest balances, package configuration and prices again. It updates whole and loose quantities, saves the invoice and line snapshots, assigns the final invoice number and records any initial credit payment in one transaction. If validation fails before commit, the changes roll back together.
7. The [receipt component](../src/frontend/src/components/ThermalReceipt.tsx) uses the saved result. A printer failure leaves the invoice intact. Reprint the saved receipt. If an unkeyed checkout lost its response, look for the invoice before attempting another sale.

## Customer accounts and returns

[Customer workflows](../src/backend/app/services/customers.py) support opening balances, list outstanding invoices and apply collections to one invoice at a time. Collecting EGP 20 against the EGP 70 balance above leaves EGP 50. [Account cash](../src/backend/app/repositories/account_cash.py) links the movement to the operator and an open shift when applicable.

[ReturnsPage](../src/frontend/src/pages/ReturnsPage.tsx) starts from the original invoice. [Return processing](../src/backend/app/services/returns.py) checks the appropriate permission pair, subtracts earlier vouchers and previews the financial result. The operator confirms the expected values. A changed balance or excessive quantity requires review.

- **Customer** · Separate the refunded quantity from the quantity physically restored. A credit return reduces outstanding debt first. Only the excess becomes a cash refund.
- **Supplier** · Identify eligible quantities in the original lot and at the counter. Confirm how the value is settled. The supplier statement and stock movement reflect the return.
- **Audit trail** · The voucher has its own ID, lines and request reference. The original invoice stays available. Use the same reference and payload for a retry.

## Shifts, safe and reports

[ShiftPage](../src/frontend/src/pages/ShiftPage.tsx) opens a drawer with a float. [Shift queries](../src/backend/app/repositories/shift_repository.py) match cash sales by pharmacy, cashier and shift interval. The [shift service](../src/backend/app/services/shift_service.py) calculates expected cash and variance.

| Event | Expected drawer with EGP 20 opening |
| --- | ---: |
| One EGP 42 cash sale, EGP 50 tendered and EGP 8 returned | 62 |
| An additional EGP 15 card sale | 62 |
| A cash refund of EGP 5 on that shift | 57 |
| Close with EGP 56 | 57 expected, variance −1 |

[Treasury](../src/frontend/src/pages/TreasuryPage.tsx) separates the safe, handovers and card movements. [Movement calculations](../src/backend/app/services/treasury.py) include outside-shift cash and signed account entries. A treasury operator can record cash in or out and review each closed shift once. Administrators with shifts access can inspect all shifts and worked hours.

[Overview](../src/frontend/src/pages/DashboardPage.tsx) summarizes the pharmacy day. [Reports](../src/frontend/src/pages/ReportsPage.tsx) use [Cairo date boundaries](../src/backend/app/core/clock.py). The [report service](../src/backend/app/services/report_service.py) uses recorded costs and shows coverage where costs are missing. Editing the current cost leaves old invoice lines intact. Printed item sections and CSV serve different needs. Current stock reflects quantities now, even if the selected reporting period ends earlier.

[Stock insights](../src/backend/app/services/stock_insights.py) compare recorded ingredients and estimate depletion from up to 56 completed days of counter withdrawals, adjusted for units and restocked returns. [Forecasting](../src/backend/app/services/demand.py) can report insufficient history. Ingredient matches require pharmacist review.

## Windows desktop and recovery

- [Settings](../src/frontend/src/pages/SettingsPage.tsx) exposes language, appearance and printer choices. [Preferences](../src/frontend/src/preferences.ts) belong to the station. The [shared layout](../src/backend/app/api/receipts.py) belongs to the pharmacy. A receipt can use a different language from the interface.
- [Station setup](../src/frontend/desktop/setup/StationSetup.cs) handles the device license and workstation choices. [Electron](../src/frontend/desktop/main.cjs) starts the [bundled backend](../src/backend/run_desktop.py) on loopback for standalone and main installations. The default desktop data folder is `%APPDATA%\PharmaSys`, overridable by `PHARMASYS_DATA_DIR`.
- [Station linking](../src/frontend/desktop/station-link.cjs) gives a paired counter a local forwarding service. It connects over HTTPS to the main computer on port 47861. If that host is unavailable, restore connectivity to resume shared transactions.
- [Backup scheduling](../src/frontend/desktop/setup/BackupSchedule.cs) and [backup handling](../src/frontend/desktop/setup/StationBackup.cs) run on the computer holding the database. [Drive transport](../src/backend/desktop_drive.py) handles upload and verification. Protect plain SQLite copies, encrypted backups and the separately stored recovery password.
- Before replacing live data, test recovery on isolated data, verify the latest invoices and stock, close the application and preserve the current database. Follow the [recovery procedure](DEPLOYMENT.md#restore-a-copy) and [Windows build guide](../release/README.md).

## Questions for a live demonstration

1. Which check catches a pack change between a barcode scan and checkout? Which method rolls back the earlier lines?
2. Why can a receipt be reprinted after a paper jam? When can a checkout request be repeated safely?
3. Why does an order draft leave inventory untouched? Where does the product first become sellable?
4. How does a refund affect debt, cash and physical stock differently?
5. Why might the cashier see inventory and still receive 403 for an edit? What changes if an administrator removes a permission while that user is signed in?

Use the [team practice guide](team/ORAL-PRACTICE.md) and [verification record](FINAL-REPORT.md#verification-and-open-work) to rehearse with synthetic data.
