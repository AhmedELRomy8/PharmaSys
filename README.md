<div align="center">

<img src="src/frontend/public/pharmasys.svg" alt="PharmaSys" width="72" />

# PharmaSys

**Pharmacy inventory, point of sale and account reconciliation for Windows**

Damanhour University · Faculty of Computers and Information · Software Engineering · 2026/2027

[![Windows build](https://github.com/AhmedELRomy8/PharmaSys/actions/workflows/windows.yml/badge.svg?branch=main)](https://github.com/AhmedELRomy8/PharmaSys/actions/workflows/windows.yml)
[![Release](https://img.shields.io/badge/Windows_x64-v0.2.9-234fbe)](https://github.com/AhmedELRomy8/PharmaSys/releases/tag/v0.2.9)
[![License](https://img.shields.io/badge/source-MIT-126542)](LICENSE)

**[Download Windows setup](https://github.com/AhmedELRomy8/PharmaSys/releases/download/v0.2.9/PharmaSys-Setup.exe)** · [Release notes and SHA-256](https://github.com/AhmedELRomy8/PharmaSys/releases/tag/v0.2.9) · [Figma desktop design](https://www.figma.com/design/zAMO1b2xotWo7U5gi6PnCz/PharmaSys?node-id=5-31) · [Course report](docs/FINAL-REPORT.md)

</div>

A pharmacist receives ten packs, moves two to the sales counter and sells a single strip. The customer pays only part of the bill. **PharmaSys keeps three records in step** — the stock that physically moved, the money that changed hands and the balance still owed. A return can affect all three.

The project models a hospital pharmacy in Damanhour. It runs on a standalone Windows computer or on multiple counters sharing one local host. English and Arabic interfaces, independent receipt language settings and EGP amounts support day-to-day operation. Screenshots use fictitious records in an isolated demonstration database.

[Preview](#application-preview) · [Windows setup](#install-on-windows) · [Activation](#how-the-key-generator-works) · [Run from source](#run-from-source) · [Demo](#try-a-sale) · [Features](#a-day-in-the-pharmacy) · [Architecture](#how-it-works) · [Lab evidence](#course-sections-and-evidence) · [Tests](#verification)

## Application preview

![Point of sale with a registered customer, EGP 30 paid and EGP 70 added to the account](docs/assets/counter.png)

The counter turns green for a registered customer and shows the account number, customer name and amount that will be added to the balance. The cashier sees the result before submitting.

| Receive stock | Reconcile cash |
| --- | --- |
| [![Purchase invoice with per-pack VAT, discount, expiry and payment](docs/assets/purchasing.png)](docs/assets/purchasing.png) | [![Treasury journal and cash reconciliation](docs/assets/treasury.png)](docs/assets/treasury.png) |
| [Inventory](docs/assets/inventory.png) · [Pack setup](docs/assets/pack.png) | [Overview](docs/assets/overview.png) · [Sales reports](docs/assets/reports.png) |

Explore the [screen map and design files](docs/DESIGN.md). The design records the released desktop workflows. The original prototype remains available for comparison.

## Install on Windows

1. Download `PharmaSys-Setup.exe` and its [checksum](https://github.com/AhmedELRomy8/PharmaSys/releases/download/v0.2.9/PharmaSys-Setup.exe.sha256). For an upgrade, take a backup and choose **Quit PharmaSys** from the tray. Closing the window hides it.
2. Compare the file hash with the published value. The installer is unsigned. A Windows publisher warning and the application's device activation are separate checks.
3. Run setup on Windows x64. On first installation, obtain a signed device license as described below. A valid existing activation on the same device can be retained.
4. Choose **Standalone** for one machine, **Main** for a computer hosting shared data or **Connected** for another counter. Pair a connected counter with the main computer. Keep that host running during shared sales.
5. On a computer holding the database, select an offline backup folder. Optionally authorize Google Drive and keep the recovery password separately. Create the first administrator on a new database. The packaged application does not create demo users.

```powershell
Get-FileHash -Algorithm SHA256 .\PharmaSys-Setup.exe
```

[Windows build guide](release/README.md) · [Deployment and recovery](docs/DEPLOYMENT.md) · [Privacy policy](https://ahmedelromy8.github.io/PharmaSys/privacy.html)

### How the key generator works

The **KeyGen** is a publisher-operated license issuer. Its role ends when the operator receives a signed `.pharmalic` file. A pharmacy can verify that file offline.

| Step | Actor | What happens |
| --- | --- | --- |
| 1. Identify | Windows setup | Setup derives a device code from the Windows installation identifier using a product-specific SHA-256 digest. The operator copies the displayed code. |
| 2. Authorize | Publisher | The publisher confirms the request and issues a grant directly or redeems a single-device voucher. The private ledger associates a redeemed voucher with its device. A repeat request for the same device can return the grant again. |
| 3. Sign | Publisher | The issuer signs the grant payload with its private signing key. The license carries the payload and its signature. The publisher sends the license file to the operator. |
| 4. Verify | Workstation | [StationSetup](src/frontend/desktop/setup/StationSetup.cs) verifies the RSA/SHA-256 signature with the bundled [public key](src/frontend/desktop/setup/publisher.xml). It also checks the product and device. A missing, altered or mismatched license stops activation. |
| 5. Start | Desktop host | [Electron](src/frontend/desktop/main.cjs) checks the saved workstation policy before starting. Staff then sign in separately, and the API checks permissions on protected requests. |

The **issuer application, issuer source, voucher database, private signing key and issued licenses are excluded from the v0.2.9 source tree and installer**. The public key verifies signatures. It cannot issue licenses. A replacement PC or changed Windows identity may need a new grant. Use the following development path to evaluate the project without a workstation license.

## Run from source

Use Python 3.13 and Node.js 24. Open two PowerShell windows at the repository root. Use an isolated development database. Real pharmacy records, tokens and backup files must stay outside Git.

**Terminal 1 — FastAPI and SQLite**

```powershell
Set-Location src/backend
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements-dev.txt
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload
```

**Terminal 2 — React and TypeScript**

```powershell
Set-Location src/frontend
npm.cmd ci
npm.cmd run dev
```

Open the [web application](http://127.0.0.1:5173), [API explorer](http://127.0.0.1:8000/docs) or [health endpoint](http://127.0.0.1:8000/api/health). The [development seed](src/backend/app/seed.py) provides `admin` and `cashier` with the demo-only password `Pharmacy123!`. Use the Windows build for printer queues, activation, station pairing, tray controls and scheduled backups.

## Try a sale

Use a fresh demo database with zero tax, no other open shift and no earlier sales. This example uses a seeded product. The Windows release starts without sellable quantities.

1. Sign in as `admin`. Choose **Yes, start shift** with EGP 20 in the drawer. Choosing **Not now** also allows sign-in. A returning user with an active shift bypasses this question.
2. Search for `6229988776655`. The seeded Cataflam box costs the customer EGP 42 and starts with 64 packs. Press **Enter** to add it. Leave the customer as walk-in.
3. Enter EGP 50 received and press **F10** once. Expect EGP 8 change. Record the invoice number and reopen **Last receipt**. Reprinting should leave the sale count unchanged.
4. Verify 63 packs in **Inventory** and EGP 62 expected in **Shifts**. End the shift with 62 counted. The variance should be zero. The sale contributes EGP 42 in revenue. This seed does not establish the product's purchase cost.
5. Search for `6229012345678`. The expired demo product must stay out of the sale.

### Point-of-sale keyboard guide

| Input | Effect |
| --- | --- |
| **F1** | Return to the scanner or search field. |
| **Up / Down**, **Enter** | Move from the first highlighted search result and select a product. |
| **Click a line**, **Up / Down** | Select the cart line to change when results are closed. |
| **F4 / F5 / F6** | Choose a pack, a strip or a single piece when available for that product. |
| **F12** | Start another product line. |
| **F10** | Submit the current sale once payment and stock checks pass. |

## A day in the pharmacy

| Workspace | What an operator can do |
| --- | --- |
| **Overview** | Review daily net sales, top products and stock alerts. Open the inventory list to investigate a shortage. |
| **Purchasing** | Receive a supplier invoice into a warehouse. Enter the reference, date, quantity and expiry. Type `0228` for February 2028. Configure strips and pieces at receiving, link retail price to pharmacy price and discount, and enter VAT as an amount or percentage. Review totals, pay fully, partially or on account, then print the receipt or retrieve the invoice. |
| **Orders and suppliers** | Draft replenishment from demand and stock, edit quantities, export CSV or transfer selected lines to receiving. Add, rename, deactivate or restore suppliers, track opening balances, record payments or collections and process supplier returns against the source purchase. |
| **Warehouse balances** | Maintain internal storage locations and transfer whole packs to the counter. An external distributor is a supplier with a financial account. A warehouse owns stock quantities. |
| **Inventory** | Search by name, barcode, ingredient or company. Add, edit, discontinue or restore items. Review counter stock, thresholds, expiry and depletion estimates, count whole and loose units, inspect recorded alternatives and print Code 128 labels with the pharmacy name and expiry. |
| **Point of sale** | Scan or search, switch units, change quantity, apply an authorized discount and see totals and change inline. Search `cash money` for a non-stock item with a cashier-entered price and zero recorded cost. No stock is deducted. |
| **Delivery** | Record a phone number, destination and delivery fee. Collect the full amount at checkout. Delivery is a sale attribute, with no dispatch or later cash-on-delivery workflow. |
| **Customers** | Maintain the name, phone, numbered account and opening debt. At checkout, select by number, phone or name. In-store credit defaults to zero paid. Record part payment or choose **Paid in full**. Collect opening debt and invoice balances separately from Customers. |
| **Sales returns** | Switch tabs without losing an unfinished sale. Retrieve an invoice, select quantities and restocking disposition, review the proposed refund, confirm and reprint a voucher. A credit return reduces that invoice's debt first. |
| **Staff and shifts** | Manage accounts and screen access. Start a shift at login or later, record the opening amount and close in Shifts with counted cash. Review expected cash, variance, hours and prior handovers. |
| **Treasury** | Follow safe movements, collections, supplier settlements, refunds and cash outside a shift. Review a closed handover once. |
| **Sales reports** | Filter by Cairo dates, inspect item and invoice totals, revenue, costs and profit, export CSV and print selected or filtered tables. Stock sections describe current balances. |
| **Settings and printing** | Set interface and receipt languages separately, switch theme, select printers and paper sizes, configure receipt details, preview output and manage backup or station options. All locales display digits 0–9. |

### Two calculations worth demonstrating

- **Stock and cost.** At EGP 100 retail and a 20% pharmacy discount, the purchase price is EGP 80. Adding EGP 3.50 per pack gives EGP 83.50 each. Five packs total EGP 417.50. A second five-pack line at 14% VAT totals EGP 456.00. The [example invoice](docs/assets/purchasing.png) totals EGP 873.50. Only a transfer makes warehouse packs available at the counter.
- **Debt and cash.** A customer with EGP 50 opening debt buys EGP 100 and pays EGP 30. The drawer receives 30. The customer's balance becomes 120. Collecting 15 against the opening balance and 20 against the invoice leaves 85. A separate EGP 40 unpaid purchase raises this to 125. Returning that last item restores 85 with no cash refund.

### Roles and permissions

[Access rules](src/backend/app/core/access.py) define 12 assignable permissions. Staff start with POS, inventory lookup, their own shifts and settings. The customer directory shares POS permission. Administrators receive all permissions by default. Editing inventory requires inventory management access, and each returns workflow has its own permission. Account management, shared configuration and sale discounts have additional role checks. The backend verifies access independently of the visible navigation.

## How it works

```mermaid
flowchart LR
    UI["React + TypeScript"] --> API["FastAPI /api"]
    Client["Connected counter"] -->|Paired HTTPS| Host["Main workstation"]
    Host --> API
    API --> Services["Domain services"]
    Services --> Repos["Repositories"]
    Repos --> ORM["SQLAlchemy"]
    ORM --> DB[("SQLite")]
    API -->|Saved invoice| UI
    UI -->|After commit| Print["Windows printer"]
    DB -. Snapshot .-> Local["Recovery copy"]
    Local -. Encrypted upload .-> Drive["Optional Google Drive"]
```

| Layer | Responsibility and code to inspect |
| --- | --- |
| Interface | [React screens](src/frontend/src/pages/) own navigation and drafts. [PaymentPanel](src/frontend/src/components/PaymentPanel.tsx) owns the editable form. [POS hooks](src/frontend/src/pos/) handle suggestions, scanner input, shortcuts and submission. [posCart](src/frontend/src/posCart.ts) handles unit choices, amounts and totals. |
| API | [FastAPI](src/backend/app/main.py) exposes [65 operations](docs/api.md). Pydantic validates inputs. The server checks the account, pharmacy scope and permissions. Password hashes use bcrypt. The default JWT lifetime is eight hours. |
| Business rules | The [sale service](src/backend/app/services/sale_service.py) aggregates demand in the smallest selling unit, checks availability and expiration, calculates discounts and validates prices. [Return services](src/backend/app/services/returns.py) check earlier vouchers and coordinate [line allocation](src/backend/app/services/return_lines.py). |
| Persistence | The [sale repository](src/backend/app/repositories/sale_repository.py) rechecks stock and pricing inside the transaction. SQLAlchemy and aiosqlite persist [21 mapped tables with 37 foreign keys](docs/diagrams/database.md). A separate import marker tracks the opening catalog. |
| Desktop | [Electron](src/frontend/desktop/main.cjs) starts the bundled Python API on a standalone or main workstation. [Pairing](src/frontend/desktop/station-link.cjs) connects additional counters. C# helpers manage installation, activation and backups. PyInstaller and NSIS produce the Windows package. |

See the [refactoring report](docs/REFACTORING.md) for the previous architecture, current dependency paths, file inventory and verification limits. [ADR-003](docs/adr/ADR-003-workflow-boundaries.md) records transaction ownership.

### Transaction boundaries

The routers preserve request types and permission dependencies. Services scope work to the signed-in pharmacy. Repositories issue queries and acquire locks using the same request session. Receiving a purchase flushes its header to get an ID, then commits the supplier entry, stock lots and price changes together. A transfer decrements a lot conditionally and updates the counter in that transaction.

A sale stores the invoice, line quantities, conversion factors, price and available cost snapshots alongside the stock update and initial customer payment. An error before commit rolls back the transaction. A matching keyed retry can return the saved invoice. Reusing a checkout key with different data raises a conflict. After a lost response, check the invoice register before repeating an unkeyed request.

Printing runs **after** the transaction. Recover a printer failure by reprinting the saved invoice. A later return records a separate voucher and accounts for earlier returned quantities. This preserves the original sale for audit and net reporting.

### Data, backups and recovery

The [product data notice](src/backend/app/data/NOTICE.md) describes the opening catalog, barcode lookup and ingredient reference. These datasets overlap. A newly imported item still needs valid prices, available counter stock and expiry before sale. Ingredient matches support a pharmacist's review.

A standalone station keeps its own database. Connected counters require the main station online. The host takes SQLite snapshots. Offline-only mode keeps a local unencrypted copy. Drive mode uploads encrypted backups after authorization and retains an emergency copy. The setup schedule is six hours while the Windows user is signed in. Check the latest successful backup and rehearse recovery with the password on a separate database. [Deployment guide](docs/DEPLOYMENT.md)

### Repository map

| Directory | Contents |
| --- | --- |
| [api](src/backend/app/api/) and [commands](src/backend/app/commands/) | HTTP contracts, permissions and validated application inputs |
| [services](src/backend/app/services/) and [core](src/backend/app/core/) | Workflows, transaction coordination, value rules and configuration |
| [repositories](src/backend/app/repositories/) | Queries, write locks, persistence and SQLite maintenance |
| [POS](src/frontend/src/pos/) and [treasury](src/frontend/src/treasury/) | Feature-specific hooks, dialogs and calculation helpers |
| [tools/qa](tools/qa/) | Compare two source revisions and capture a disposable browser workflow |
| [src/backend](src/backend/) | API, services, SQLAlchemy models, repositories, reference data and desktop entry points |
| [src/frontend](src/frontend/) | React application, styles, desktop host, printer integration and Windows setup |
| [Backend tests](src/backend/tests/) · [Frontend tests](src/frontend/tests/) | Domain, API, pricing, reporting and integration checks |
| [docs](docs/README.md) | Requirements, use cases, traceability, UML, ER diagrams, architecture decisions and course report |
| [release](release/README.md) · [Windows workflow](.github/workflows/windows.yml) | Build instructions and automated packaging |
| [tools/licensing](tools/licensing/) | Public installer checks and a separate backup test harness |

## Course sections and evidence

This table follows the [course plan](docs/team/TEAM-PLAN.md). Each row points to work the team can demonstrate. The [baseline](docs/requirements-lab02.md) preserves the original targets. The [current specification](docs/requirements.md) and [traceability matrix](docs/traceability.md) distinguish implemented behavior from open acceptance checks.

| Lab | What to present | Evidence |
| --- | --- | --- |
| 01 | Team responsibilities, branch workflow and review process | [Lab report](docs/lab01/Lab01_Report.md) · [Team](TEAM.md) · [Merged changes](https://github.com/AhmedELRomy8/PharmaSys/pulls?q=is%3Apr+is%3Amerged) |
| 02 | Problem, actors, prioritized stories and measurable quality goals | [Original specification](docs/requirements-lab02.md) · [Project board](https://github.com/users/AhmedELRomy8/projects/1) |
| 03 | Acceptance scenarios, alternatives and exception paths | [Requirements](docs/requirements.md) · [Use cases](docs/use-cases.md) · [Use-case diagram](docs/diagrams/exports/use-case.png) |
| 04 | Layering, technology choices and model relationships | [ADR 001](docs/adr/ADR-001-layered-architecture.md) · [ADR 002](docs/adr/ADR-002-technology-stack.md) · [UML gallery](docs/diagrams/README.md) |
| 05 | Authentication, item registration, search, cart and totals | [Application walkthrough](docs/APP-WALKTHROUGH.md) · [API examples](docs/api.md) |
| 06 | Demonstrable checkout, receipts, customer records, shifts and alerts | [Desktop demo](docs/FINAL-REPORT.md#desktop-demonstration) · [UI design](docs/DESIGN.md) |
| 07 | Stock maintenance, staff access, overview and sales analytics | [Screens](src/frontend/src/pages/) · [Backend test suite](src/backend/tests/) |
| 08 | Refunds, labels and integration boundaries | [Return sequence](docs/diagrams/exports/sequence-return.png) · [Printing](src/frontend/src/printing.ts) · [Hardware checklist](docs/FINAL-REPORT.md#manual-acceptance-checklist) |
| 09 | Automated verification, Windows packaging and station pairing | [Workflow](.github/workflows/windows.yml) · [Windows checks](tools/licensing/test-installer.ps1) · [Network test](src/frontend/desktop/station-link.test.cjs) |
| 10 | Release, installation, system documentation and oral demonstration | [Report](docs/FINAL-REPORT.md) · [Discussion guide](docs/team/ORAL-PRACTICE.md) · [Release](https://github.com/AhmedELRomy8/PharmaSys/releases/tag/v0.2.9) |

**Coverage.** The catalog tracks 33 issue-backed stories plus five documented extensions. It classifies 30 as implemented, one as verified locally, two as partial, two as awaiting hardware or clean-PC acceptance and three as planned. All seven original Must stories have implemented paths. The delivered version is 0.2.9. The sprint plan's 1.0 milestone remains a target.

**Open work.** Camera scanning, clinical interaction checking and electronic receipt delivery by SMS or WhatsApp are planned. Physical scanner and printer alignment, clean Windows 10/11 rehearsals, two-PC acceptance, stakeholder sign-off and measured performance targets require additional evidence. Return vouchers exist, while the originally proposed invoice status flag remains open. This is a course implementation with synthetic demonstrations and no claim of clinical validation or hospital deployment.

## Verification

Run from the repository root after installing the development dependencies. The network test requires the packaged backend and free loopback port 47861.

```powershell
.\src\backend\.venv\Scripts\python.exe -m pytest -q
npm.cmd --prefix src/frontend run build
npm.cmd --prefix src/frontend run desktop:backend
node --test src/frontend/tests/*.test.mjs src/frontend/desktop/*.test.cjs
.\src\backend\.venv\Scripts\python.exe src/backend/tests/smoke_packaged_api.py src/backend/dist/PharmaSysBackend/PharmaSysBackend.exe
```

The [refactoring verification](docs/TESTING.md) covers 113 Python tests, 10 Node tests, 20 browser states, contract comparison and the packaged Windows backend. The table below preserves earlier release evidence. Hardware and workstation checks from the release candidate have their own scope.

| Verification on the 0.2.9 release candidate | Result |
| --- | --- |
| Python API and business rules | 84 passed |
| Node tests for unit pricing, checkout, expiry, language, reports, station pairing and tray | 7 passed |
| TypeScript and Vite | Passed with a bundle-size advisory |
| Disposable packaged API | Passed sign-in, sales, delivery, stock, settlements, returns, permissions and backup restore |
| Desktop upgrade from 0.2.8 | Installed and launched. Integrity and foreign-key checks passed. Fourteen business tables matched the pre-update backup. |
| English and Arabic browser walkthroughs | Shift start, deferral and closure, keyboard selection, customer credit, collection and unpaid return verified on synthetic data |

For the exact packaging steps, CI scope and remaining hardware checks, see the [build guide](release/README.md) and [verification record](docs/FINAL-REPORT.md#verification-and-open-work).

## Troubleshooting

| Symptom | First action |
| --- | --- |
| Desktop demo credentials fail | Use the administrator created on this installation. Seeded credentials apply only to development. |
| The web UI cannot reach the API | Check [health](http://127.0.0.1:8000/api/health), the server working directory and [configuration](docs/APP-WALKTHROUGH.md#configuration-boundaries). |
| A product exists but cannot be sold | Check active status, price, expiry, unit configuration and counter stock. Transfer any reserved quantity first. |
| A screen is unavailable | Review the account's assigned screens and action permissions. |
| A receipt fails to print | Reopen the saved invoice and check the selected printer and paper size. |
| A connected counter loses access | Confirm the main computer is online and paired on the same network. |
| The process remains after clicking X | Restore from the tray or right-click its icon and choose **Quit PharmaSys**. |

## Team and license

[Ahmed Tamer Elromy](https://github.com/AhmedELRomy8), [Ali Mahmoud Ali](https://github.com/AliMahmoud25845) and [Abdelrahman Mahmoud Ali](https://github.com/AbdelrahmanMahmoud312005) developed PharmaSys for the Software Engineering course at Damanhour University. [Team responsibilities](TEAM.md) · [Working agreement](docs/team/TEAM-PLAN.md)

The project source is distributed under the [MIT license](LICENSE). Reference data and fonts have [dataset terms](src/backend/app/data/NOTICE.md) and a [font license](src/frontend/public/fonts/Alexandria-OFL.txt). Packaged desktop activation is separate from the source license.
