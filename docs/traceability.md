# Requirements traceability · PharmaSys

Each story links to its current acceptance scenarios. The use-case catalog provides the reverse lookup. The [data model](diagrams/database.md) covers persistent entities. Device preferences, workstation policy and proposed workflows also appear here so their boundaries are explicit.

[Lab baseline](requirements-lab02.md) · [Design gallery](diagrams/README.md) · [Verification record](FINAL-REPORT.md#verification-and-open-work) · [Board](https://github.com/users/AhmedELRomy8/projects/1)

## Implementation paths after refactoring

| Stories | Code path | Regression evidence |
| --- | --- | --- |
| US-01, 02, 15 | API permissions, AuthService, manager refresh under lock | Auth and staff tests, HTTP permission revocation, packaged team checks |
| US-03–07, 12, 23, 32 | Catalog queries, stock insights, POS search and alternative selection | Inventory, composition, alternatives and browser checks |
| US-08–10, 18, 30 | Payment hook, checkout replay, SaleService, customer and return services | [HTTP cases](../src/backend/tests/test_http_workflows.py), [unit boundaries](../src/backend/tests/test_package_units.py), [cart tests](../src/frontend/tests/pos-cart.test.mjs) |
| US-11, 13, 14, 16, 25, 33, 37 | ShiftService, report line queries, treasury ledger and report grids | Shift, dashboard, reporting, journal and Node report suites |
| US-26, 28, 29, 35 | Purchasing, directories, stocktake services and lot locks | [Purchase journal](../src/backend/tests/test_purchase_journal.py), reorder, duplicate invoice and packaged stocktake tests |
| US-19–21, 27, 31, 34, 36, 38 | Receipts, workstation, Electron, station link and backup worker | [Verification scope and manual device checks](TESTING.md) |

## Original scenarios and implementation evidence

The last column points to relevant checks. A test file can cover one part of a scenario. Manual, planned and physical-device checks are identified separately. **Local** marks a documented story without a corresponding GitHub issue at review time.

## Original backlog

| Story and issue | Use cases | Data or boundary | Implementation | Verification |
| --- | --- | --- | --- | --- |
| [US-01 · Sign in](requirements.md#us-01) · [#1](https://github.com/AhmedELRomy8/PharmaSys/issues/1) | [UC-01](use-cases.md#uc-01) | User | [auth_service.py](../src/backend/app/services/auth_service.py) | [auth_service](../src/backend/tests/test_auth_service.py) |
| [US-02 · Delegate access](requirements.md#us-02) · [#2](https://github.com/AhmedELRomy8/PharmaSys/issues/2) | [UC-01](use-cases.md#uc-01), [UC-13](use-cases.md#uc-13) | User | [dependencies.py](../src/backend/app/api/dependencies.py) | [API smoke](../src/backend/tests/smoke_packaged_api.py) |
| [US-03 · Add a product](requirements.md#us-03) · [#3](https://github.com/AhmedELRomy8/PharmaSys/issues/3) | [UC-10](use-cases.md#uc-10) | Medicine | [medicine_service.py](../src/backend/app/services/medicine_service.py) | [inventory_service](../src/backend/tests/test_inventory_service.py) |
| [US-04 · Edit a product](requirements.md#us-04) · [#4](https://github.com/AhmedELRomy8/PharmaSys/issues/4) | [UC-10](use-cases.md#uc-10) | Medicine, SaleItem | [medicine_service.py](../src/backend/app/services/medicine_service.py) | [inventory_service](../src/backend/tests/test_inventory_service.py) |
| [US-05 · Discontinue and restore](requirements.md#us-05) · [#5](https://github.com/AhmedELRomy8/PharmaSys/issues/5) | [UC-10](use-cases.md#uc-10) | Medicine, SaleItem | [medicines.py](../src/backend/app/api/medicines.py) | [inventory_service](../src/backend/tests/test_inventory_service.py) |
| [US-06 · Search the catalog](requirements.md#us-06) · [#6](https://github.com/AhmedELRomy8/PharmaSys/issues/6) | [UC-02](use-cases.md#uc-02) | Medicine, SupplierPack | [medicine_repository.py](../src/backend/app/repositories/medicine_repository.py) | [inventory_service](../src/backend/tests/test_inventory_service.py) |
| [US-07 · Scan into a cart](requirements.md#us-07) · [#7](https://github.com/AhmedELRomy8/PharmaSys/issues/7) | [UC-02](use-cases.md#uc-02), [UC-03](use-cases.md#uc-03), [UC-04](use-cases.md#uc-04), [UC-29](use-cases.md#uc-29) | Medicine, SaleItem | [PointOfSalePage.tsx](../src/frontend/src/pages/PointOfSalePage.tsx) | [Browser check](FINAL-REPORT.md#verification-and-open-work) · multi-unit selection pending |
| [US-08 · Calculate the bill](requirements.md#us-08) · [#8](https://github.com/AhmedELRomy8/PharmaSys/issues/8) | [UC-03](use-cases.md#uc-03), [UC-06](use-cases.md#uc-06) | Sale, SaleItem | [sale_service.py](../src/backend/app/services/sale_service.py) | [sale_service](../src/backend/tests/test_sale_service.py) |
| [US-09 · Identify a customer](requirements.md#us-09) · [#9](https://github.com/AhmedELRomy8/PharmaSys/issues/9) | [UC-03](use-cases.md#uc-03), [UC-21](use-cases.md#uc-21) | Customer, Sale | [sale_repository.py](../src/backend/app/repositories/sale_repository.py) | [customer_accounts](../src/backend/tests/test_customer_accounts.py) |
| [US-10 · Complete checkout](requirements.md#us-10) · [#10](https://github.com/AhmedELRomy8/PharmaSys/issues/10) | [UC-03](use-cases.md#uc-03), [UC-04](use-cases.md#uc-04), [UC-05](use-cases.md#uc-05), [UC-08](use-cases.md#uc-08) | Sale, SaleItem, Medicine | [sale_repository.py](../src/backend/app/repositories/sale_repository.py) | [sale_service](../src/backend/tests/test_sale_service.py) |
| [US-11 · Work a shift](requirements.md#us-11) · [#11](https://github.com/AhmedELRomy8/PharmaSys/issues/11) | [UC-09](use-cases.md#uc-09) | User, Shift | [shift_service.py](../src/backend/app/services/shift_service.py) | [shift_service](../src/backend/tests/test_shift_service.py) |
| [US-12 · Review stock alerts](requirements.md#us-12) · [#12](https://github.com/AhmedELRomy8/PharmaSys/issues/12) | [UC-11](use-cases.md#uc-11) | Medicine | [medicine_repository.py](../src/backend/app/repositories/medicine_repository.py) | [inventory_service](../src/backend/tests/test_inventory_service.py) |
| [US-13 · Report sales](requirements.md#us-13) · [#13](https://github.com/AhmedELRomy8/PharmaSys/issues/13) | [UC-12](use-cases.md#uc-12) | Sale, SaleItem, InvoiceReturn | [report_service.py](../src/backend/app/services/report_service.py) | [reporting_service](../src/backend/tests/test_reporting_service.py) |
| [US-14 · Review hours](requirements.md#us-14) · [#14](https://github.com/AhmedELRomy8/PharmaSys/issues/14) | [UC-09](use-cases.md#uc-09) | Shift, User | [shift_repository.py](../src/backend/app/repositories/shift_repository.py) | [shift_service](../src/backend/tests/test_shift_service.py) |
| [US-15 · Manage staff](requirements.md#us-15) · [#26](https://github.com/AhmedELRomy8/PharmaSys/issues/26) | [UC-13](use-cases.md#uc-13) | User | [staff_service.py](../src/backend/app/services/staff_service.py) | [staff_service](../src/backend/tests/test_staff_service.py) |
| [US-16 · Review the dashboard](requirements.md#us-16) · [#28](https://github.com/AhmedELRomy8/PharmaSys/issues/28) | [UC-16](use-cases.md#uc-16), [UC-11](use-cases.md#uc-11) | Medicine, Sale, SaleItem, InvoiceReturnLine | [dashboard_repository.py](../src/backend/app/repositories/dashboard_repository.py) | [dashboard_repository](../src/backend/tests/test_dashboard_repository.py) |
| [US-17 · Scan by camera](requirements.md#us-17) · [#31](https://github.com/AhmedELRomy8/PharmaSys/issues/31) | [UC-30](use-cases.md#uc-30) | Proposed | — | Future scenario |
| [US-18 · Refund a customer](requirements.md#us-18) · [#27](https://github.com/AhmedELRomy8/PharmaSys/issues/27) | [UC-17](use-cases.md#uc-17) | InvoiceReturn, InvoiceReturnLine, SaleItem | [returns.py](../src/backend/app/api/returns.py) | [API smoke](../src/backend/tests/smoke_packaged_api.py) |
| [US-19 · Print barcode labels](requirements.md#us-19) · [#29](https://github.com/AhmedELRomy8/PharmaSys/issues/29) | [UC-08](use-cases.md#uc-08), [UC-32](use-cases.md#uc-32) | Medicine, PurchaseLot | [InventoryPage.tsx](../src/frontend/src/pages/InventoryPage.tsx) | [Physical device pending](FINAL-REPORT.md#manual-acceptance-checklist) |
| [US-20 · Select devices](requirements.md#us-20) · [#30](https://github.com/AhmedELRomy8/PharmaSys/issues/30) | [UC-32](use-cases.md#uc-32) | Station preferences | [main.cjs](../src/frontend/desktop/main.cjs) | [Physical device pending](FINAL-REPORT.md#manual-acceptance-checklist) |
| [US-21 · Install Windows desktop](requirements.md#us-21) · [#34](https://github.com/AhmedELRomy8/PharmaSys/issues/34) | [UC-15](use-cases.md#uc-15) | User | [installer.nsh](../src/frontend/desktop/installer.nsh) | [Installer](../tools/licensing/test-installer.ps1) |
| [US-22 · Check drug interactions](requirements.md#us-22) · [#33](https://github.com/AhmedELRomy8/PharmaSys/issues/33) | [UC-07](use-cases.md#uc-07) | Proposed | — | Future scenario |
| [US-23 · Review alternatives](requirements.md#us-23) · [#37](https://github.com/AhmedELRomy8/PharmaSys/issues/37) | [UC-29](use-cases.md#uc-29) | Medicine | [medicine_repository.py](../src/backend/app/repositories/medicine_repository.py) | [pos_alternatives](../src/backend/tests/test_pos_alternatives.py) |
| [US-24 · Send an e-receipt](requirements.md#us-24) · [#32](https://github.com/AhmedELRomy8/PharmaSys/issues/32) | [UC-31](use-cases.md#uc-31) | Proposed | — | Future scenario |
| [US-25 · Review handovers](requirements.md#us-25) · [#36](https://github.com/AhmedELRomy8/PharmaSys/issues/36) | [UC-09](use-cases.md#uc-09), [UC-25](use-cases.md#uc-25) | Shift, HandoverReview | [treasury.py](../src/backend/app/services/treasury.py) | [API smoke](../src/backend/tests/smoke_packaged_api.py) |
| [US-26 · Draft a purchase order](requirements.md#us-26) · [#35](https://github.com/AhmedELRomy8/PharmaSys/issues/35) | [UC-24](use-cases.md#uc-24) | Medicine, PurchaseLot, Supplier | [ReorderDraft.tsx](../src/frontend/src/components/ReorderDraft.tsx) | [reorder_draft](../src/backend/tests/test_reorder_draft.py) |
| [US-27 · Change appearance](requirements.md#us-27) · [#38](https://github.com/AhmedELRomy8/PharmaSys/issues/38) | [UC-28](use-cases.md#uc-28) | Station preferences | [preferences.ts](../src/frontend/src/preferences.ts) | Manual UI |

## Delivery extensions

| Story and issue | Use cases | Data or boundary | Implementation | Verification |
| --- | --- | --- | --- | --- |
| [US-28 · Receive and return stock](requirements.md#us-28) · [#48](https://github.com/AhmedELRomy8/PharmaSys/issues/48) | [UC-18](use-cases.md#uc-18), [UC-19](use-cases.md#uc-19), [UC-17](use-cases.md#uc-17) | Purchase, PurchaseLot, CounterTransfer, InvoiceReturn | [operations.py](../src/backend/app/api/operations.py) | [API smoke](../src/backend/tests/smoke_packaged_api.py) |
| [US-29 · Count physical stock](requirements.md#us-29) · [#49](https://github.com/AhmedELRomy8/PharmaSys/issues/49) | [UC-20](use-cases.md#uc-20) | StocktakeEntry, PurchaseLot, Medicine | [stocktakes.py](../src/backend/app/api/stocktakes.py) | [API smoke](../src/backend/tests/smoke_packaged_api.py) |
| [US-30 · Collect customer credit](requirements.md#us-30) · [#50](https://github.com/AhmedELRomy8/PharmaSys/issues/50) | [UC-21](use-cases.md#uc-21) | Customer, Sale, AccountCash | [customers.py](../src/backend/app/api/customers.py) | [customer_accounts](../src/backend/tests/test_customer_accounts.py) |
| [US-31 · Activate and recover](requirements.md#us-31) · [#51](https://github.com/AhmedELRomy8/PharmaSys/issues/51) | [UC-15](use-cases.md#uc-15), [UC-22](use-cases.md#uc-22) | Workstation policy, SQLite snapshot | [StationSetup.cs](../src/frontend/desktop/setup/StationSetup.cs) | [Backup](../tools/licensing/test_backups.py) |
| [US-32 · Forecast depletion](requirements.md#us-32) · [#52](https://github.com/AhmedELRomy8/PharmaSys/issues/52) | [UC-23](use-cases.md#uc-23) | SaleItem, InvoiceReturnLine, Medicine | [demand.py](../src/backend/app/services/demand.py) | [stock_insights](../src/backend/tests/test_stock_insights.py) |
| [US-33 · Print operating reports](requirements.md#us-33) · [#53](https://github.com/AhmedELRomy8/PharmaSys/issues/53) | [UC-12](use-cases.md#uc-12), [UC-25](use-cases.md#uc-25) | SaleItem, PurchaseLot, InvoiceReturnLine, TreasuryEntry | [reportPrinting.ts](../src/frontend/src/reportPrinting.ts) | [Report grid](../src/frontend/tests/report-grid.test.mjs) |

## Additional documented workflows

| Story and issue | Use cases | Data or boundary | Implementation | Verification |
| --- | --- | --- | --- | --- |
| [US-34 · Connect a second counter](requirements.md#us-34) · Local | [UC-26](use-cases.md#uc-26) | Station link | [station-link.cjs](../src/frontend/desktop/station-link.cjs) | [Pairing](../src/frontend/desktop/station-link.test.cjs) |
| [US-35 · Settle supplier balances](requirements.md#us-35) · Local | [UC-27](use-cases.md#uc-27) | Supplier, SupplierEntry, Purchase | [operations.py](../src/backend/app/api/operations.py) | [purchase_journal](../src/backend/tests/test_purchase_journal.py) |
| [US-36 · Customize bilingual receipts](requirements.md#us-36) · Local | [UC-08](use-cases.md#uc-08), [UC-28](use-cases.md#uc-28) | ReceiptLayout, Station preferences | [ThermalReceipt.tsx](../src/frontend/src/components/ThermalReceipt.tsx) | [Digits](../src/frontend/tests/digits.test.mjs) |
| [US-37 · Post safe movements](requirements.md#us-37) · Local | [UC-25](use-cases.md#uc-25) | TreasuryEntry | [operations.py](../src/backend/app/api/operations.py) | [API smoke](../src/backend/tests/smoke_packaged_api.py) |
| [US-38 · Back up directly to Drive](requirements.md#us-38) · Local | [UC-22](use-cases.md#uc-22) | Workstation policy, encrypted snapshot | [desktop_drive.py](../src/backend/desktop_drive.py) | [desktop_drive](../src/backend/tests/test_desktop_drive.py) |

## Cross-cutting acceptance

- **Permissions** · [Staff controls](../src/backend/app/services/staff_service.py) and the [packaged smoke suite](../src/backend/tests/smoke_packaged_api.py) exercise the screen and action dependencies.
- **US-26** · [Shortage calculation](../src/backend/app/api/operations.py) and [invoice transfer](../src/frontend/src/pages/PurchasingPage.tsx) accompany the CSV export. See the [local checks](FINAL-REPORT.md#verification-and-open-work).
- **US-31 and US-38** · [Setup](../src/frontend/desktop/setup/StationSetup.cs), [snapshot encryption and recovery](../src/frontend/desktop/setup/StationBackup.cs), [Drive transport](../src/backend/desktop_drive.py) and [backup tests](../tools/licensing/test_backups.py) cover different stages of one policy.
- [NFR-01 through NFR-07](requirements.md#quality-requirements) retain the original targets and identify outstanding validation.
