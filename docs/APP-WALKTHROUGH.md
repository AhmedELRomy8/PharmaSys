# PharmaSys application walkthrough

This guide follows the running application from a user's action to the data store. Each team member owns a vertical slice, and all three should be able to explain the full request path.

## Run the current MVP

From the repository root, open two PowerShell windows.

Backend:

~~~powershell
cd src/backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements-dev.txt
python -m uvicorn app.main:app --reload
~~~

Frontend:

~~~powershell
cd src/frontend
npm ci
npm run dev
~~~

Open http://127.0.0.1:5173. The API's interactive schema is at http://127.0.0.1:8000/docs.

Local demo accounts:

| Role | Username | Password |
|---|---|---|
| Admin | admin | Pharmacy123! |
| Staff | cashier | Pharmacy123! |

These credentials and the default signing key are for local development only. Replace them before deploying the application.

## Sign-in request, end to end

1. **LoginPage.tsx** collects the username and password and calls **login()** in **src/frontend/src/api.ts**.
2. The API client sends JSON to **POST /api/auth/login**.
3. **src/backend/app/api/auth.py** validates the request with **LoginRequest** and hands it to **AuthService**.
4. **AuthService** asks **SQLAlchemyUserRepository** for the account. It checks the submitted password against the stored bcrypt hash and rejects incorrect or deactivated accounts.
5. On success, the service issues a signed, expiring JWT. The API returns the token and the user's role.
6. The window keeps the token in session storage until it closes. Later API calls add it as a Bearer token.
7. **get_current_user** verifies the token, reloads the account, and lets protected routes apply their role rule.

The layers have distinct jobs:

| Layer | Example | Job |
|---|---|---|
| Presentation | LoginPage.tsx | Collect input and show progress or errors |
| HTTP/API | src/backend/app/api/auth.py | Validate the request and shape the response |
| Service | src/backend/app/services/auth_service.py | Apply sign-in and account-status rules |
| Repository | src/backend/app/repositories/user_repository.py | Read the account from SQLAlchemy |
| Persistence | src/backend/app/models.py, src/backend/app/db.py | Describe the table and open database sessions |

In the sign-in flow, the router calls the authentication service and the service uses the user repository. Other modules, including purchasing and returns, coordinate their database transactions in their API handlers.

## Questions to use in a team walkthrough

- What happens if the password is wrong? Which layer chooses the HTTP status?
- Why is the database storing a bcrypt hash instead of the original password?
- Which code verifies the token on a later request?
- Where would an admin-only rule be enforced, and why must it be enforced by the API as well as the UI?

All three members should trace this flow in the code, explain the answer in their own words, then change one small behavior and explain how they checked it.

## Staff accounts, end to end

1. An admin opens **Staff** and requests **GET /api/staff**. The route checks team-screen access and scopes results to the signed-in pharmacy. Changing accounts requires an administrator with team-management access.
2. **Add team member** collects a username, display name, and initial password of at least eight characters. **POST /api/staff** validates the input and stores only a bcrypt password hash.
3. **PATCH /api/staff/{id}** updates the selected account. Passwords can be reset without reading the old password, and a member can be deactivated without deleting past sale records.
4. The service rejects changes outside the admin's pharmacy, duplicate usernames, and deactivating or demoting the final active administrator.
5. `get_current_user` checks `is_active` on each request, so deactivated accounts lose access immediately even if a browser still has an unexpired token.

### Staff account walkthrough questions

- Why does the API enforce the admin role when the staff navigation does not show this page?
- How can an account password be changed without exposing its current password?
- What happens to a deactivated account's existing token on its next request?
- Why does the service prevent the last active administrator from being deactivated?

## Staff shifts and drawer reconciliation

1. A staff member opens **My shift** and records the cash float in the drawer. `POST /api/shifts/start` creates an attendance record for that signed-in user and pharmacy.
2. The shift screen shows cash sales and the expected drawer amount. The expected amount is the opening cash plus cash sale totals during the shift; card transactions do not add to the drawer.
3. When work ends, the staff member counts the drawer and submits `POST /api/shifts/{id}/end`. The API records the end time and counted cash, then calculates the difference from the expected amount.
4. Admins can review the latest 100 staff shift records and their cash differences. Staff can read and close only their own shift, and all queries are scoped to the current pharmacy.
5. A database partial unique index and a service check prevent a team member from opening a second shift before ending the first one.

### Shift walkthrough questions

- Why is the opening cash float included in expected drawer cash?
- Why are card sales excluded from the drawer calculation?
- Which layer checks that staff can close only their own shift?
- How does the database protect against two simultaneous open shifts for one person?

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
4. **Print** uses the paper size from Settings. A4 fits 24 labels in 3 columns × 8 rows, each 64 × 34 mm. Roll printers use one label per page. Desktop jobs go to the selected system printer or open the print dialog when no queue is selected.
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
cd src/backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements-desktop.txt
cd ..\frontend
npm ci
npm run desktop:installer
~~~

The installer is written to `src/frontend/release/PharmaSys-Setup.exe`. Select the signed license for the displayed device and choose the backup destination, frequency and retention. The default installation is per machine under Program Files. On first launch, create the initial administrator. Pharmacy data and the local session secret live in `%APPDATA%\PharmaSys` and survive uninstall. The publisher signing key is stored separately on the publisher's computer. [Activation and backup guide](ACTIVATION-AND-BACKUPS-AR.md)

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
## Sales reports, end to end

1. An admin opens **Sales reports**, selects the first and last pharmacy-local dates, and applies the range. The API rejects future dates, reversed ranges, ranges longer than one year, and non-admin users.
2. **GET /api/reports/sales** streams the matching invoices for the signed-in admin's pharmacy. Date boundaries are converted from Africa/Cairo to UTC so invoices near midnight land on the correct pharmacy day.
3. The service groups collected invoice totals and cash/card payments by local day, then rolls the same values into Monday-to-Sunday weeks. The report page shows daily revenue, weekly summaries, and a CSV export.
4. Gross profit uses the unit-cost snapshot saved on each sold line, not today's inventory cost. An invoice counts toward profit only when every line has a recorded cost; uncosted invoices remain visible in revenue and are shown in the coverage count.
5. The additive startup migration adds nullable cost columns for older SQLite databases. Existing medicines and historical sale lines keep an unknown cost until a cost is entered or new sales are recorded.

### Sales report walkthrough questions

- Why is the sale-line cost copied at checkout instead of reading the medicine's current cost later?
- How does the API keep one pharmacy's sales out of another pharmacy's report?
- Why can an invoice contribute to revenue while being excluded from gross profit?
- What happens to a sale recorded just before local midnight in Cairo?
