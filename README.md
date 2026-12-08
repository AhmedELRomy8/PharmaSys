# PharmaSys

PharmaSys is an offline Windows pharmacy application built for the Damanhour University Hospital pharmacy course project. A cashier can scan a pack, sell a strip or a single tablet, print an Arabic or English receipt and reconcile the drawer at the end of the shift. Purchases, returns and stock counts update the same local database used by the sales counter.

[دليل التشغيل بالعربي](docs/PHARMACY-OPERATIONS-AR.md) · [Windows activation and backups](docs/ACTIVATION-AND-BACKUPS-AR.md) · [Story board](https://github.com/users/AhmedELRomy8/projects/1)

## What you can do

| Workspace | Workflow |
| --- | --- |
| Point of sale | Search by name or scan a barcode. Choose the configured pack, strip or individual unit. Take cash or card, or post a balance to a customer account. Reprint an invoice or return all or part of a sale. |
| Inventory | Search the Egyptian catalog by name, ingredient, company or barcode. View active ingredients beside expiry, configure pack sizes, count opening stock and print barcode labels with the product name and expiry. |
| Alternatives and demand | Inspect available counter stock with the same recorded composition. Compare strength and form before dispensing. Estimate when stock may run out using recent net withdrawals. |
| Purchasing | Receive a supplier invoice into a warehouse, record cost, retail price, batch and expiry, transfer whole packs to the counter and return eligible lines to the supplier. |
| Cash and reports | Compare counted cash with the expected drawer, record a handover and review treasury movements. Print individual report sections or a combined report covering sales, profit, stock, purchases and returns. |
| Staff and settings | Manage named accounts and screen permissions. Choose Arabic or English, theme, receipt language, receipt layout, automatic printing and separate receipt and label printers. |

## Install on Windows

1. Download the **PharmaSys-Windows-x64** artifact from a successful [Windows desktop workflow run](https://github.com/AhmedELRomy8/PharmaSys/actions/workflows/windows.yml) and extract `PharmaSys-Setup.exe`.
2. Run setup, copy the device code and give it to the publisher. Select the signed license file supplied for that device.
3. Choose a local backup folder or an encrypted backup in a folder managed by your cloud-sync provider. Set the backup interval and retention.
4. On a new installation, create the first administrator. The Egyptian inventory catalog starts at zero stock. Record a physical count or receive and transfer a supplier delivery before selling.

The installer bundles the interface, API and SQLite runtime. The [Arabic activation guide](docs/ACTIVATION-AND-BACKUPS-AR.md) covers device grants, backup scheduling and recovery. Catalog sources and attribution are in the [data notice](src/backend/app/data/NOTICE.md).

## Run from source

Use Python 3.13 and Node.js 24, the versions exercised by Windows CI. From the repository root, open two PowerShell terminals.

**Terminal 1 — API**

```powershell
cd src/backend
python -m venv .venv
.\.venv\Scripts\python -m pip install -r requirements-dev.txt
.\.venv\Scripts\python -m uvicorn app.main:app --reload
```

**Terminal 2 — interface**

```powershell
cd src/frontend
npm ci
npm run dev
```

Open the [development interface](http://127.0.0.1:5173) and sign in with a [local demo account](docs/APP-WALKTHROUGH.md). The [interactive API reference](http://127.0.0.1:8000/docs) lists the available routes.

## Architecture and verification

The React and TypeScript interface sends requests to FastAPI. The API checks permissions and persists data with SQLAlchemy and SQLite. At checkout, the server rechecks the price, expiry and available quantity, then saves the invoice and stock deduction in one transaction. Electron starts the packaged API on the workstation.

| Location | Contents |
| --- | --- |
| [src/backend](src/backend) | API, domain services, database models, catalog data and tests |
| [src/frontend](src/frontend) | React interface, Electron launcher and Windows build configuration |
| [tools/licensing](tools/licensing) | Publisher tools and installer verification |
| [docs](docs) | Course requirements, architecture, diagrams, reports and operator guides |

From the repository root, after installing the development dependencies, run the following in PowerShell.

```powershell
.\src\backend\.venv\Scripts\python -m pytest -q
npm --prefix src/frontend run build
```

To build the Windows installer and exercise checkout, stock, returns and backup recovery using a disposable database, run the following on Windows.

```powershell
npm --prefix src/frontend run desktop:installer
.\src\backend\.venv\Scripts\python src/backend/tests/smoke_packaged_api.py
```

## Team and course material

Ahmed Tamer Elromy, Abdelrahman Mahmoud Ali and Ali Mahmoud Ali developed this Software Engineering project at the Faculty of Computers and Information, Damanhour University. The [team plan](docs/team/TEAM-PLAN.md) records story ownership. The [issue tracker](https://github.com/AhmedELRomy8/PharmaSys/issues?q=is%3Aissue+label%3Auser-story) tracks acceptance criteria and outstanding work.

- [Course report](docs/FINAL-REPORT.md) and [application walkthrough](docs/APP-WALKTHROUGH.md)
- [Requirements](docs/requirements.md), [use cases](docs/use-cases.md) and [traceability matrix](docs/traceability.md)
- [Database model](docs/diagrams/database.md), [UML diagrams](docs/diagrams/exports) and [architecture decisions](docs/adr)
- [Lab 01 collaboration evidence](docs/lab01/Lab01_Report.md), [Figma prototype](https://www.figma.com/design/uPhS36R2iNh8oTuTsQ05HG/Untitled?node-id=0-1) and [Arabic oral practice guide](docs/team/ORAL-PRACTICE.md)
