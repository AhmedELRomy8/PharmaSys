# PharmaSys application walkthrough

This guide follows the running application from a user's action to the data store. The MVP is being built in vertical slices; this first section covers the shared foundation and sign-in.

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

## Staff accounts, end to end

1. An admin opens **Staff** and requests **GET /api/staff**. The route requires `AdminUser` and the repository scopes the results to that admin's pharmacy.
2. **Add team member** collects a normalized email, name, role, and initial password. **POST /api/staff** validates the input and stores only a bcrypt password hash.
3. **PATCH /api/staff/{id}** updates the selected account. Passwords can be reset without reading the old password, and a member can be deactivated without deleting past sale records.
4. The service rejects changes outside the admin's pharmacy, duplicate email addresses, and deactivating or demoting the final active administrator.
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
