# PharmaSys HTTP API

[Run the server](../README.md#run-from-source) · [Interactive documentation](http://127.0.0.1:8000/docs) · [OpenAPI JSON](http://127.0.0.1:8000/openapi.json) · [Endpoint directory](#endpoint-directory) · [Data dictionary](diagrams/database.md#data-dictionary)

The development origin is `http://127.0.0.1:8000`. The [FastAPI application](../src/backend/app/main.py) registers 16 routers under `/api` plus a health endpoint. This guide lists all **65 HTTP operations** from the generated schema. See the [request models](../src/backend/app/schemas.py) and [routers](../src/backend/app/api/) for limits and required fields. Use a disposable development database for these examples.

## First request through checkout

1. Check `GET /api/health` for `{"status":"ok"}`. A fresh packaged installation uses `GET /api/setup/status` and the initial administrator form. Development runs use [seeded accounts](APP-WALKTHROUGH.md#development-demo-accounts).
2. Send a JSON body to `POST /api/auth/login`. Use the returned `access_token` as `Authorization: Bearer <access_token>` on subsequent calls. `GET /api/auth/me` returns the current user. The default token lifetime is 480 minutes.
3. Search with `GET /api/medicines?search=6229988776655`. Replace the sample ID below with the returned medicine ID. Read the configured tax from `GET /api/sales/settings`.
4. Submit one sale to `POST /api/sales`. Check its invoice number, stock and change. Use its ID with `GET /api/sales/{sale_id}/receipt` to reprint.

**Login on a seeded development database**

```json
{"username":"admin","password":"Pharmacy123!"}
```

**One cash sale at the demo price**

```json
{
  "items": [
    {"medicine_id": 1, "quantity": 1, "sale_unit": "pack", "expected_price": "42.00"}
  ],
  "payment_method": "CASH",
  "amount_received": "50.00",
  "discount": "0.00"
}
```

The POS sends cash or credit. Server support for card payments remains available to API clients. A delivery includes a phone, address and fee and requires full payment at the counter. A cash line carries a cashier-entered price without a medicine or stock deduction. Opening-balance collections and invoice collections have separate endpoints.

The [sale service](../src/backend/app/services/sale_service.py) recalculates prices. Units are `pack`, `strip` and `piece` where supported. Send the expected price, unit factor and pack factor to detect changes since selection. The server checks all lines of the same product together. A positive discount requires an administrator. `CARD` records the full total. `CREDIT` requires a selected customer and an initial payment strictly below the total.

## Contract verification

The [operation inventory](../src/backend/tests/http-contract.txt) records each method, path, operation ID and declared response codes. [compare_contracts.py](../tools/qa/compare_contracts.py) compares complete OpenAPI documents in two isolated processes. It includes parameters, body schemas, defaults, security and response definitions. The [HTTP tests](../src/backend/tests/test_http_workflows.py) exercise runtime errors as well as successes. FastAPI does not list every domain error in OpenAPI.

The request types for operations, customer payments, stocktakes, receipts and returns live in [commands](../src/backend/app/commands/). Paths and wire names are unchanged. A request with a checkout key first passes through [checkout_service](../src/backend/app/services/checkout_service.py). It checks the cashier, pharmacy and payload fingerprint against any prior sale before calling SaleService. Preserve the same key and payload when retrying after a lost response.

## Authorization and errors

The [dependency checks](../src/backend/app/api/dependencies.py) read the current account. `ADMIN + settings` requires both role and permission. `or` permits any listed permission. Initial setup is limited to installations that require a first administrator. An operator can have explicit permissions overriding [role defaults](../src/backend/app/core/access.py).

| Response | What to check |
| --- | --- |
| 401 | Credentials and token expiry. |
| 403 | Account status, assigned permissions and installation restrictions. |
| 404 | Whether the resource exists in this pharmacy. |
| 409 | Changes in stock, prices or the original transaction. |
| 422 | Invalid fields or a business rule such as insufficient cash. |

Domain errors use a string, for example `{"detail":"The pack or price changed. Select the product again."}`. FastAPI validation can return an array in `detail`. A 204 response has no body.

## Transaction rules

- **Checkout** · An optional UUID `checkout_key` requires a customer ID. Repeating the same keyed request for the same cashier and pharmacy returns the original invoice. A conflicting reuse returns 409. For an uncertain unkeyed sale, check invoice history before submitting another sale. [Checkout and retry](APP-WALKTHROUGH.md#checkout-and-retry)
- **Returns** · The return pair is `pos` + `sale_returns` for `sales` or `purchasing` + `purchase_returns` for `purchases`. Choose a line from the original invoice. Send a UUID `request_id` and `lines` with `line_id` and `quantity` to `preview`. Submit `post` with the confirmed `expected_total` and, for credit, `expected_cash`. A changed amount requires a fresh preview. [Return router](../src/backend/app/api/returns.py)
- **Operations** · Directory kinds are `suppliers` and `warehouses`. Purchase references are unique per supplier. Transfers use a lot ID. Use the same request UUID for a retry wherever the schema exposes `request_id`. Confirm the result before creating another transaction.
- **Reports** · Sales summaries and CSV use `start_date` and `end_date`. Detail sections use `start` and `end`. Dates are inclusive, in Cairo time, up to 366 days. `sold` requires reports access alone. `stock` additionally requires inventory and gives the current position. `received` requires purchasing. `customer_returns` and `supplier_returns` require the corresponding return pair.
- **Workstation** · The import accepts `text/plain` CSV with `barcode`, `name` and optional `manufacturer` headers. Backup returns an unencrypted SQLite attachment for the default pharmacy when local backup is enabled on SQLite. Connected desktop counters use the main computer for backups. Drive enrollment, licensing and station pairing are desktop functions.

## Endpoint directory

### Health

| Method | Path | Access | Success | Purpose |
| --- | --- | --- | --- | --- |
| GET | `/api/health` | Public | 200 | Check availability |

### Authentication

| Method | Path | Access | Success | Purpose |
| --- | --- | --- | --- | --- |
| POST | `/api/auth/login` | Public | 200 | Get a token |
| GET | `/api/auth/me` | Signed in | 200 | Reload user and permissions |

### Customer accounts

| Method | Path | Access | Success | Purpose |
| --- | --- | --- | --- | --- |
| GET | `/api/customers` | pos | 200 | Search accounts |
| POST | `/api/customers` | pos | 201 | Create account |
| PUT | `/api/customers/{customer_id}` | pos | 200 | Edit account |
| DELETE | `/api/customers/{customer_id}` | pos | 200 | Deactivate account |
| POST | `/api/customers/{customer_id}/restore` | pos | 200 | Restore account |
| GET | `/api/customers/{customer_id}/invoices` | pos | 200 | Find outstanding invoices |
| POST | `/api/customers/{customer_id}/opening-payments` | pos | 200 | Record payment against opening debt |
| POST | `/api/customers/{customer_id}/invoices/{sale_id}/payments` | pos | 200 | Record collection |

### Inventory insights

| Method | Path | Access | Success | Purpose |
| --- | --- | --- | --- | --- |
| GET | `/api/stock-insights/reference` | inventory | 200 | Search reference |
| GET | `/api/stock-insights/matching` | inventory | 200 | Match ingredients |
| GET | `/api/stock-insights/forecast` | inventory | 200 | Estimate depletion |

### Stocktake

| Method | Path | Access | Success | Purpose |
| --- | --- | --- | --- | --- |
| POST | `/api/stocktakes` | inventory_manage | 201 | Save count |
| GET | `/api/stocktakes` | inventory_manage | 200 | Review counts |
| GET | `/api/stocktakes/lots/{medicine_id}` | inventory_manage | 200 | Find lots |
| GET | `/api/stocktakes/warehouses` | inventory_manage | 200 | List warehouses |

### Pharmacy operations

| Method | Path | Access | Success | Purpose |
| --- | --- | --- | --- | --- |
| GET | `/api/operations/stock` | purchasing | 200 | Show directories, purchases and balances |
| GET | `/api/operations/reorder-draft` | purchasing | 200 | Suggest replenishment |
| POST | `/api/operations/directories/{kind}` | purchasing | 201 | Create supplier or warehouse |
| PUT | `/api/operations/directories/{kind}/{key}` | purchasing | 200 | Edit entry |
| DELETE | `/api/operations/directories/{kind}/{key}` | purchasing | 200 | Deactivate entry |
| POST | `/api/operations/directories/{kind}/{key}/restore` | purchasing | 200 | Restore entry |
| GET | `/api/operations/suppliers/{key}/statement` | purchasing | 200 | Read supplier statement |
| POST | `/api/operations/suppliers/{key}/settlements` | purchasing | 201 | Record payment or collection |
| POST | `/api/operations/purchases` | purchasing | 201 | Receive invoice and lots |
| POST | `/api/operations/lots/{lot_id}/transfer` | purchasing | 201 | Move packs to counter |
| POST | `/api/operations/cash` | treasury | 201 | Record cash in or out |
| POST | `/api/operations/handovers/{shift_id}` | treasury | 201 | Review closed shift |
| GET | `/api/operations/movements` | treasury | 200 | List treasury movements |

### Workstation

| Method | Path | Access | Success | Purpose |
| --- | --- | --- | --- | --- |
| GET | `/api/workstation/packs` | inventory_manage | 200 | Look up barcode |
| POST | `/api/workstation/packs/import` | ADMIN + settings | 200 | Import package CSV |
| GET | `/api/workstation/backup` | ADMIN + settings | 200 | Download SQLite snapshot |

### Initial setup

| Method | Path | Access | Success | Purpose |
| --- | --- | --- | --- | --- |
| GET | `/api/setup/status` | Public | 200 | Check setup |
| POST | `/api/setup/admin` | Initial setup | 201 | Create first administrator |

### Medicine catalog

| Method | Path | Access | Success | Purpose |
| --- | --- | --- | --- | --- |
| GET | `/api/medicines/inventory` | inventory | 200 | Browse paginated inventory |
| GET | `/api/medicines` | inventory or pos or purchasing | 200 | Search catalog |
| POST | `/api/medicines` | inventory_manage | 201 | Create product |
| GET | `/api/medicines/{medicine_id}/pos-alternatives` | inventory or pos | 200 | Find alternatives |
| GET | `/api/medicines/{medicine_id}/label-lots` | inventory | 200 | List label batches |
| PATCH | `/api/medicines/{medicine_id}` | inventory_manage | 200 | Edit product |
| DELETE | `/api/medicines/{medicine_id}` | inventory_manage | 204 | Discontinue product |
| POST | `/api/medicines/{medicine_id}/reactivate` | inventory_manage | 200 | Restore product |

### Printed receipts

| Method | Path | Access | Success | Purpose |
| --- | --- | --- | --- | --- |
| GET | `/api/receipt-layout` | settings or pos or purchasing | 200 | Read shared layout |
| PUT | `/api/receipt-layout` | ADMIN + settings | 200 | Save shared layout |
| GET | `/api/receipt-layout/label` | inventory | 200 | Read label header |

### Invoice returns

| Method | Path | Access | Success | Purpose |
| --- | --- | --- | --- | --- |
| GET | `/api/returns/{kind}` | Return pair | 200 | Search invoices |
| GET | `/api/returns/{kind}/{invoice_id}` | Return pair | 200 | Load invoice and returns |
| POST | `/api/returns/{kind}/{invoice_id}/{action}` | Return pair | 200 | Preview or confirm voucher |

### Point of sale

| Method | Path | Access | Success | Purpose |
| --- | --- | --- | --- | --- |
| GET | `/api/sales/settings` | pos | 200 | Get tax rate |
| GET | `/api/sales/{sale_id}/receipt` | pos | 200 | Reload receipt |
| POST | `/api/sales` | pos | 201 | Save invoice and update stock |

### Dashboard

| Method | Path | Access | Success | Purpose |
| --- | --- | --- | --- | --- |
| GET | `/api/dashboard/summary` | dashboard | 200 | Get overview and alerts |

### Staff management

| Method | Path | Access | Success | Purpose |
| --- | --- | --- | --- | --- |
| GET | `/api/staff` | staff | 200 | List team |
| POST | `/api/staff` | ADMIN + staff | 201 | Add account |
| PATCH | `/api/staff/{user_id}` | ADMIN + staff | 200 | Change account or permissions |

### Sales reports

| Method | Path | Access | Success | Purpose |
| --- | --- | --- | --- | --- |
| GET | `/api/reports/lines/{section}` | reports + section | 200 | Get report lines |
| GET | `/api/reports/sales` | reports | 200 | Get period totals and invoices |
| GET | `/api/reports/sales.csv` | reports | 200 | Download CSV |

### Staff shifts

| Method | Path | Access | Success | Purpose |
| --- | --- | --- | --- | --- |
| GET | `/api/shifts/current` | shifts | 200 | Find own open shift |
| GET | `/api/shifts` | ADMIN + shifts | 200 | List shifts |
| GET | `/api/shifts/worked-hours` | ADMIN + shifts | 200 | Aggregate worked time |
| POST | `/api/shifts/start` | shifts | 201 | Record opening float |
| POST | `/api/shifts/{shift_id}/end` | shifts | 200 | Close own shift |
