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
