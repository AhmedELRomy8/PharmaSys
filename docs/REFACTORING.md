# PharmaSys architectural refactoring

**Scope** Local maintenance branch `refactor/layered-monolith` from `origin/main` at `53704b9f22e6a3e128ab1e7d59ea3f82fcafe7b2`. The final application changes end at `aa0f2b6`. Version metadata remains 0.2.9. This work does not create a release.

[Every changed file](refactoring-files.md) · [Reproduction and test results](TESTING.md) · [Security review](SECURITY-REVIEW.md) · [Architectural decision](adr/ADR-003-workflow-boundaries.md) · [UML gallery](diagrams/README.md)

## 1. Baseline and audit

The existing checkout was on `abdo` at `c55900657ad3778a296a728fc08b82af608208aa`. Its tracked and untracked changes remain in the original directory. A separate Git worktree isolated the maintenance branch from those changes. The baseline is the requested repository's remote main revision. Local work from the other checkout has not been incorporated or staged.

The inventory included 283 tracked paths, backend services, SQLAlchemy declarations and startup migrations, web code, desktop adapters, CI, packaging scripts, test cases, ADRs, UML, traceability and bundled data. Source import and call scans were combined with review of the affected workflows. The audit did not inspect production data.

| Observation at baseline | Risk | Action |
| --- | --- | --- |
| Twelve HTTP modules called the database session. Operations alone combined directory changes, inventory, invoice intake, transfers and treasury. | Locking, tenancy and accounting policy were intertwined with transport. | Move workflows and SQL to focused services and repositories. |
| Sales handled retries in the router. Returns combined historical queries, allocation, stock recovery and voucher writes. | A retry could become a second sale or an inconsistent refund if ordering changed. | Preserve the existing lock order and payload fingerprint, separate line evaluation and keep one posting transaction. |
| Shared DB and request aliases came from the operations router. Repositories imported account and treasury persistence helpers from services. | Changes crossed layer boundaries and imported unrelated HTTP modules. | Centralize the FastAPI session alias, isolate commands and move database adapters down. |
| Sales and reporting repeated cent rounding. Reporting repeated local day boundaries and contained CSV serialization. | Different rounding or dates could change historical totals. | Use common monetary and time primitives. Keep the separate cost averaging convention. |
| POS search, keyboard routing, asynchronous scanning, validation and posting shared large render functions. Customers used several near-identical search paths. | Stale results, duplicate posts and lost selection were difficult to test independently. | Extract feature hooks, pure rules and shared typed request helpers while preserving the rendered structure. |
| Two TypeScript import loops included type-only edges through returns/receipts and report rendering. | Shared shapes depended on screens that consumed them. | Move voucher and section definitions to independent modules. The reviewed local import graph is now acyclic. |
| The existing suite had limited end-to-end HTTP coverage for two writers and permission changes. | Service-only tests could miss a dependency, commit or status regression. | Add real ASGI requests, independent SQLite sessions and deterministic synthetic browser fixtures. |

No runtime dependency was added or replaced. No existing feature, test or historical lab evidence was removed. Review found no basis for removing a shipped dependency solely from a static import count. Dynamic Electron, Vite and PyInstaller entry points matter.

## 2. Before and after

### Before

```mermaid
flowchart LR
    UI["React pages and large payment panel"] --> HTTP["FastAPI handlers"]
    HTTP --> S["Auth, sale and other services"]
    S --> R["Repositories"]
    R --> DB["SQLAlchemy and SQLite"]
    HTTP -->|Queries, locks and commits| DB
    R -.->|Persistence helpers| Mixed["Treasury and account services"]
    Mixed --> DB
```

### After

```mermaid
flowchart LR
    UI["Pages, POS hooks and dialogs"] --> Client["Typed HTTP client"]
    Client --> API["Routers, input and access checks"]
    API --> S["Application services"]
    S --> R["Domain repositories and query modules"]
    R --> DB["Session, ORM and SQLite"]
    S -.->|Own workflow boundary| U["Request unit of work"]
    U -.-> DB
    S --> Core["Money, calendar and units"]
    R --> Core
    UI --> IPC["Existing Electron preload and desktop host"]
```

The same FastAPI process serves desktop and web clients. A connected counter continues to forward to the main workstation over paired HTTPS. The [component view](diagrams/exports/component-architecture.png), [class view](diagrams/exports/domain-classes.png), [sale](diagrams/exports/sequence-sale.png), [return](diagrams/exports/sequence-return.png), [product registration](diagrams/exports/sequence-add-medicine.png) and [deployment](diagrams/exports/deployment.png) views were regenerated from editable PlantUML.

## 3. Directory map

```text
src/backend/
  app/
    api/             FastAPI routes, authorization dependencies, response mapping
    commands/        Validated customer, operations, receipt, return and count inputs
    core/            Access, clock, configuration, errors, security, money, units, composition
    services/        Application workflows, reporting, transaction coordination
    repositories/    Protocols, SQL, locks, snapshots, catalog installation
    db.py            Session factory and compatible startup migrations
    models.py        Original core models
    operations_models.py
    schemas.py       Existing shared HTTP schemas
  tests/             Existing suite, HTTP contracts, workflow and layer checks
  run_desktop.py     Packaged API and helper entry points
src/frontend/
  src/
    pages/           Navigation-level screens and draft ownership
    components/      Payment form, purchase search, invoice paper and shared controls
    pos/             Search, shortcuts, payment submission, results and validation
    treasury/        Cash and handover dialogs, ledger-loading helper
    customers.ts     Typed customer lookup
    returnTypes.ts   Invoice, line, selection and voucher shapes
    returnSelection.ts
    reportSections.ts
  desktop/           Electron, preload, IPC, station link and Windows helpers
  tests/             Node tests against the actual TypeScript modules
tools/qa/            Optional browser captures and cross-revision contract comparison
docs/                Guides, decisions, diagrams, testing and change inventory
```

## 4. Implementation and dependency order

| Local commit | Work and preservation checks |
| --- | --- |
| `5e79e6b` | Add behavior tests before moving code. Record the 65-operation HTTP surface. |
| `d3f02ef` | Separate checkout retry and original receipt lookup. Keep legacy omitted fields in the fingerprint. Move customer opening balances, invoice collections, archive decisions and scoped locks out of routes. |
| `e53d4fb` | Split supplier statements, settlement, reorder, receipt, conditional transfer, cash movements, drawer opening and ledger queries. Preserve signed changes, pack updates and historical invoice values. |
| `dba7914` | Separate earlier return and transfer queries, eligible quantities, cumulative refund allocation, counter restocking, warehouse withdrawal and stocktake stale-count handling. |
| `7a65dcc` | Separate stock and invoice report lines, matching, forecasting, catalog lookups, settings upserts, manager locks, CSV pack import and workstation snapshots. Move shared pack and composition rules to core. |
| `85c10f4` | Isolate the scanner and suggestion lifecycle, window shortcuts, result rendering, payment submission and validation. Remove type import loops. |
| `15d30d5` | Route worked hours through ShiftService. Exercise revoked permissions, rejected return confirmation and duplicate supplier invoices. |
| `637f3a1` | Split purchasing search and invoice paper, treasury dialogs, customer lookup and shared-stock return selection. Add optional browser comparison. |
| `aa0f2b6` | Separate CSV rendering from aggregation. Centralize the existing decimal rounding, cumulative allocations and pharmacy-day boundaries. |

The [file manifest](refactoring-files.md) distinguishes additions, modifications, moves and removals. The account cash writer moved into the repository package with an extracted shift lookup. Git represents that substantially changed helper as one removal and one addition. Compatibility exports preserve imports used by existing tests.

## 5. Transaction and design decisions

* **Service layer and dependency injection.** Existing AuthService, SaleService and repository protocols remain. New workflows accept user, validated data and the current session. Narrow query modules handle specialized SQL. There is no generic CRUD superclass.
* **Unit of work.** The scoped SQLAlchemy session is shared from authentication through posting. New queries do not independently commit. Workflows can stage entities, flush IDs and finish through [transaction helpers](../src/backend/app/services/transactions.py). Some single-operation services commit the session directly. The original atomic sale repository retains responsibility for its entire write.
* **Checkout.** Keyed requests lock the operator or active customer, compare the prior operator, pharmacy and fingerprint, then validate demand in selling units. The writer rechecks stock, expiry, factors and prices under lock. It commits stock, lines, invoice and applicable account cash together. Reprinting is independent.
* **Receiving and stock.** Locked directory records and the expected balance protect supplier postings. The purchase ID is flushed before dependent rows. Conditional lot deduction, same-expiry validation, loose-unit weighting and counter transfer remain one transaction. Counts compare the expected state before changing inventory.
* **Returns and reconciliation.** Prior returns and transfers limit quantities. Preview and post use the same allocation logic. A confirmed credit return reduces debt before excess cash is refunded. Purchase returns update lot or counter quantities and journal the supplier effect. Reports use saved sale snapshots and Cairo day boundaries.
* **React state ownership.** The POS retains cart and selection. The payment panel owns draft values. Hooks own asynchronous search cancellation, keyboard listeners, posting guards and retry keys. The shared request client still controls authentication and errors. No CSS, font, image, theme, shortcut, scanner protocol or application dependency changed.

## 6. Compatibility and verification

| Evidence | Baseline | Refactored |
| --- | --- | --- |
| Python regression tests | 84 passed | 113 passed |
| Node browser-logic and desktop tests | 7 passed | 10 passed |
| Strict TypeScript and production Vite build | Passed | Passed with the same chunk warning |
| Standalone packaged API smoke | Passed | Passed |
| Windows NSIS package | No new baseline installer built | Built x64 package, 142,527,356 bytes under the 150,000,000-byte CI cap. The unpacked backend passed the packaged smoke and the CI filename scan found no excluded private files. |
| OpenAPI | 57 paths, 65 operations, 44 schemas | Canonical bytes identical |
| SQLite startup | 21 application tables, 65 non-internal definitions | Canonical bytes identical |
| Synthetic database round trip | 12 records across the fixture | All rows unchanged after new and previous startup. Integrity and foreign keys passed. |

Canonical SHA-256 on the recorded toolchain

```text
OpenAPI   802f7dee29b87b060c5c44bf2ff988c76d12e6eb88e9441cf3132d823d803ecc
SQLite    fafad1ca9619cd8045975ccb6792031a1842d21b72c37263dfe6a230216484ad
```

The [test record](TESTING.md) covers intermediate failures and fixes, 17 HTTP scenarios executed against both revisions, 20 browser states and 27 normalized response comparisons. The contract tool compares the entire generated document. The HTTP tests cover selected runtime responses. Neither claims exhaustive input coverage.

## 7. Remaining work and limits

* Core services use repository protocols. Some new workflows still coordinate ORM instances and depend on an async SQLAlchemy session. Pure calculations are easier to test than the persistence workflows. Review lock scope and rollback whenever a workflow gains another write.
* Several screens still contain substantial form markup and state. Purchase editing, POS and returns warrant more interaction coverage before further decomposition. Vite reports a main bundle larger than its default 500 kB warning threshold. No new lazy-loading boundaries were introduced.
* The import check is static. Dynamic plugin imports, packaged discovery and all possible interleavings are outside its guarantee. SQLite writer races were tested on one host, with no sustained throughput measurement.
* [Security follow-ups](SECURITY-REVIEW.md) require separate product or release decisions. The QA package is unsigned and uses no live Google client. Real activation, install and upgrade, Google Drive access, scheduled recovery, scanner and printer hardware and physical multi-station operation require release acceptance.

## 8. Rollback

1. Keep the original checkout and its uncommitted work intact. To inspect or run the baseline independently, create a fresh worktree using the command below.
2. Rebuild with the same dependency versions and run the baseline tests. No reverse migration is introduced by this branch. If deploying a rollback, first take and verify a current backup. Test any older executable with a disposable copy of the database and reconcile the latest sales and balances.
3. For a shared branch, revert only these maintenance commits in reverse order through normal review. For local comparison, use the separate baseline directory. Avoid resetting an unrelated working tree.
4. Keep the current database when compatibility checks pass. Restoring an older backup would discard later sales. Recheck working hours, current stock, balances, permissions and a historical receipt before resuming service.

```powershell
git worktree add --detach ../PharmaSys-baseline 53704b9f22e6a3e128ab1e7d59ea3f82fcafe7b2
```
