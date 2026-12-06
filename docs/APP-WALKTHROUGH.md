# PharmaSys application walkthrough

This guide follows the running application from a user's action to the data store. Each team member owns a vertical slice, and all three should be able to explain the full request path.

## Run the current MVP

From the repository root, open two PowerShell windows.

Backend:

~~~powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements-dev.txt
uvicorn app.main:app --reload
~~~

Frontend:

~~~powershell
cd frontend
npm install
npm run dev
~~~

Open http://127.0.0.1:5173. The API's interactive schema is at http://127.0.0.1:8000/docs.

Local demo accounts:

| Role | Email | Password |
|---|---|---|
| Admin | admin@pharmasys.app | Pharmacy123! |
| Staff | cashier@pharmasys.app | Pharmacy123! |

These credentials and the default signing key are for local development only. Replace them before deploying the application.

## Sign-in request, end to end

1. **LoginPage.tsx** collects the email and password and calls **login()** in **frontend/src/api.ts**.
2. The API client sends JSON to **POST /api/auth/login**.
3. **backend/app/api/auth.py** validates the request with **LoginRequest** and hands it to **AuthService**.
4. **AuthService** asks **SQLAlchemyUserRepository** for the account. It checks the submitted password against the stored bcrypt hash and rejects incorrect or deactivated accounts.
5. On success, the service issues a signed, expiring JWT. The API returns the token and the user's role.
6. The browser stores the token locally. Later API calls add it as a Bearer token.
7. **get_current_user** verifies the token, reloads the account, and lets protected routes apply their role rule.

The layers have distinct jobs:

| Layer | Example | Job |
|---|---|---|
| Presentation | LoginPage.tsx | Collect input and show progress or errors |
| HTTP/API | backend/app/api/auth.py | Validate the request and shape the response |
| Service | backend/app/services/auth_service.py | Apply sign-in and account-status rules |
| Repository | backend/app/repositories/user_repository.py | Read the account from SQLAlchemy |
| Persistence | backend/app/models.py, backend/app/db.py | Describe the table and open database sessions |

Routers do not query the database or implement business rules. The service depends on a repository contract, so business decisions can be exercised without a live database.

## Questions to use in a team walkthrough

- What happens if the password is wrong? Which layer chooses the HTTP status?
- Why is the database storing a bcrypt hash instead of the original password?
- Which code verifies the token on a later request?
- Where would an admin-only rule be enforced, and why must it be enforced by the API as well as the UI?

All three members should trace this flow in the code, explain the answer in their own words, then change one small behavior and explain how they checked it.

## POS checkout, end to end

1. The POS search field receives either a typed query or a barcode scanner's keyboard input. Pressing Enter searches exact barcodes first, then presents name and generic-name matches.
2. Before an item enters the cart, the interface blocks products that are expired or have no stock. The backend repeats those checks; browser state is never trusted to authorize a sale.
3. The cart computes quantities, discount eligibility, configured tax, and the displayed total. The F2 shortcut opens payment review.
4. The browser sends medicine IDs and quantities to **POST /api/sales**. It does not send a price to trust.
5. **SaleService** reloads the current medicine prices, verifies expiry and stock, enforces admin-only discounts, calculates totals, and checks that cash covers the amount due.
6. **SQLAlchemySaleRepository** conditionally decrements each stock row and inserts the invoice in one database transaction. If any update fails, it rolls the transaction back so no partial sale is saved.
7. A successful response includes the invoice number and saved line-item prices. The browser displays the receipt and can open the system print dialog.

The demo catalog contains ordinary, low-stock, and expired records so the team can see the different states. For example, barcode **6229988776655** resolves to Cataflam; **6229012345678** is an expired demo item and must be rejected.

### POS walkthrough questions

- Why does the API accept a medicine ID and quantity instead of a unit price from the browser?
- Which condition in the SQL update protects stock when two cashiers try to sell the last unit?
- What does the rollback protect if one cart item succeeds but a later item is unavailable?
- Why does the admin discount control disappear for a staff account, and where is the real permission check?
- Which steps should the cashier be able to complete without moving a mouse?

## Inventory management, end to end

1. An admin opens **Inventory** and the page requests **GET /api/medicines**. The catalog router scopes the result to the signed-in user's pharmacy.
2. Search and the **All medicines**, **Low stock**, and **Expiring soon** filters work over the returned catalog. Expired products remain visible with an explicit status, but they are excluded from sellable stock and the low-stock totals.
3. **Add medicine** collects barcode, name, form, package, price, starting quantity, threshold, and expiry date.
4. **POST /api/medicines** requires an admin token. **MedicineService** rejects an expiry date that is today or earlier and builds the record for the admin's pharmacy.
5. **SQLAlchemyMedicineRepository** saves the record. The pharmacy/barcode uniqueness rule becomes a useful conflict response instead of a database traceback.
6. The page reloads the catalog after a successful save, so the summary, filters, and table all show the same persisted record.
7. **Edit** sends **PATCH /api/medicines/{id}**. The API validates changed fields and rejects an expiry date that is today or earlier.
8. **Discontinue** sends **DELETE /api/medicines/{id}**, which sets `is_active` to false. Inactive medicines disappear from inventory search and checkout, while invoice line snapshots remain stored.
9. The optional **Unit cost** is the purchase cost per package. When the medicine is sold, **SaleService** snapshots that value on each sale item, so a later catalog edit cannot rewrite the cost of an older invoice. Existing invoices with no recorded cost remain unknown and must not be treated as zero-cost sales.

Inventory supports a `/` keyboard shortcut to focus search and Escape to clear and leave the search field. Expiry comparisons use the same calendar-day rule as checkout: an item is expired starting on its expiry date.

### Inventory walkthrough questions

- Which dependency prevents a staff token from adding a medicine, and why is hiding the button alone insufficient?
- How do catalog search and the checkout stock update prevent a discontinued medicine from being sold?
- Why does discontinuation update `is_active` instead of deleting the row?
- Where does the service reject a past or same-day expiry date?
- How does the database enforce a unique barcode within one pharmacy?
- Why do expired units stay visible in the table but not count as sellable stock?
- Why does checkout keep a cost snapshot on the sale item instead of reading the medicine's current cost later?

### Barcode label printing, end to end

1. An admin can leave the barcode blank when adding a medicine. **MedicineService** assigns a random pharmacy-internal value with a `PS` prefix and persists it under the same pharmacy/barcode uniqueness constraint as a supplied barcode.
2. Staff can open the read-only inventory view. The staff view exposes catalog search and label printing, while add, edit, and discontinue actions remain admin-only.
3. Choosing **Label** renders the saved barcode as Code 128 with **JsBarcode**, shows a preview, and lets staff choose up to 24 copies.
4. **Print** opens the browser print dialog with an A4 layout of 24 labels arranged as 3 columns × 8 rows. Each 64 × 34 mm label includes the medicine name, strength/package, barcode, and readable barcode value.
5. Scanning the printed value in the POS follows the existing exact-barcode lookup path because the internal value is stored in the medicine catalog.

### Barcode label walkthrough questions

- Which layer assigns an internal barcode, and why is it persisted before printing?
- Which staff actions remain unavailable in the inventory view, and where does the API enforce admin permissions?
- Why does the label use Code 128, and how does the scanner's keyboard input resolve the printed value?
- What printer scaling option should be selected to align labels on the documented sheet layout?

## Admin dashboard, end to end

1. The **Overview** page requests **GET /api/dashboard/summary** and the current medicine catalog. It refreshes automatically once a minute and can be refreshed manually.
2. The dashboard router requires the admin role before it calls **DashboardService**.
3. The service asks **SQLAlchemyDashboardRepository** for sellable unit, low-stock, and upcoming-expiry counts. It asks **SQLAlchemySaleRepository** for today's revenue, order count, and latest invoices. The day starts and ends at Africa/Cairo midnight, converted to UTC for invoice queries.
4. The repository performs the counts and sums in SQLite. The API returns one typed **DashboardSummary**, then the page renders metric cards, recent sales, and links to inventory follow-up.
5. “Expiring soon” means after today and within 90 days. Expired products do not increase sellable-stock or low-stock figures. Empty loading and failed-request states stay distinct from a real zero-sales result.

### Dashboard walkthrough questions

- Which numbers come from a database aggregate, and which list is calculated from the catalog in the browser?
- How does the date range in **totals_for_day** avoid including tomorrow's sales?
- Why are dashboard and inventory routes restricted to admins even if staff cannot see those navigation items?
- What would change if the dashboard needed a date range instead of “today”?

## Windows desktop installer

The desktop package runs the same React interface inside Electron and starts a local FastAPI process from a bundled PyInstaller executable. Each launch selects an unused loopback port, waits for `/api/health`, then opens the secure `app://pharmasys` origin. The backend binds only to `127.0.0.1`.

### Build on Windows

From the repository root, install the backend packaging dependency and create the Windows installer:

~~~powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements-desktop.txt
cd ..\frontend
npm install
npm run desktop:installer
~~~

The installer is written to `frontend/release/PharmaSys-Setup.exe`. It installs per-machine under Program Files and creates Start Menu and desktop shortcuts. On first launch, create the initial admin account; desktop databases are not seeded with the public demo credentials. Pharmacy data and the signing key live in `%APPDATA%\PharmaSys` and remain after uninstall. A custom local Electron protocol, context isolation, disabled renderer Node integration, sandboxing, and a restrictive content security policy isolate the UI from the local API process.

The installer is currently unsigned, so Windows may show its normal publisher verification prompt. The desktop build stores data locally and supports local checkout; automatic synchronization with a cloud service and production database migrations are separate unfinished requirements.

### Desktop walkthrough questions

- Why does the app choose a free loopback port instead of assuming port 8000 is unused?
- Which files remain after uninstall, and where would a backup/restore flow fit?
- Why does the desktop install use an initial-admin setup screen instead of the development demo accounts?
- Which renderer settings keep application JavaScript from accessing Node.js directly?

## Team learning sequence

- **Ahmed:** trace sign-in through the password hash, JWT, `get_current_user`, and role dependencies. Explain the boundary between frontend navigation and backend authorization.
- **Ali:** trace barcode search through `CatalogService`, then a sale through `SaleService` and the atomic stock update. Explain rollback and the race-safe stock condition.
- **Abdelrahman:** trace admin medicine creation and the dashboard aggregate queries. Explain the barcode uniqueness constraint and the expiry-day rule.

After each walkthrough, each member should switch to another member's slice, identify the route, service, repository, UI component, and a test, then make a small reviewed change. AI helped with implementation; the team should be able to explain, test, and refactor each layer before evaluation.
