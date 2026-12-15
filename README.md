# PharmaSys

[![Windows desktop](https://github.com/AhmedELRomy8/PharmaSys/actions/workflows/windows.yml/badge.svg?branch=main)](https://github.com/AhmedELRomy8/PharmaSys/actions/workflows/windows.yml)
[![License](https://img.shields.io/badge/license-MIT-19636a)](LICENSE)

**[Download for Windows x64](https://github.com/AhmedELRomy8/PharmaSys/releases/latest/download/PharmaSys-Setup.exe)** · [Release notes and checksum](https://github.com/AhmedELRomy8/PharmaSys/releases/latest) · [Build from source](#run-from-source)

PharmaSys is a bilingual Windows application for pharmacy sales, purchasing and stock control. Receive a delivery by batch, move packs to the counter, sell individual units and reconcile the cash drawer at the end of a shift. A single computer can work offline, or several counters can share one database over the pharmacy’s local network.

<div dir="rtl">

**للبدء بالعربي** · [التثبيت والتفعيل](docs/ACTIVATION-AND-BACKUPS-AR.md) · [تشغيل الصيدلية](docs/PHARMACY-OPERATIONS-AR.md) · [ربط الأجهزة والنسخ على Google Drive](docs/GOOGLE-DRIVE-AND-NETWORK-AR.md)

اختار لغة البرنامج ولغة الإيصال بشكل مستقل. الأرقام بتظهر من 0 إلى 9 في اللغتين. من تقارير المبيعات تقدر تطبع التقرير كامل أو تختار أقسام محددة أو تطبع نتائج البحث بس.

</div>

## Install on Windows

1. Download `PharmaSys-Setup.exe` and compare its [SHA-256 checksum](release/README.md#verify-a-download) with the value on the release page. Before upgrading, make a backup and keep the recovery password separately.
2. Run Setup. Send the displayed device code to the publisher and select the signed `.pharmalic` license for that computer. An existing activation can be reused on the same device.
3. Choose the computer role below. On a standalone or main computer, select an offline backup folder and choose a backup method.
4. On a new database, create the administrator account. Catalog items begin with zero stock. Record opening quantities or receive a purchase and transfer stock to the counter before the first sale.

| Computer role | Choose it for | Where the records live |
| --- | --- | --- |
| Standalone | A single counter or an independent workstation | In that Windows user’s local database |
| Main computer | The computer serving other counters | In one shared database on the main computer |
| Connected computer | An additional counter on the same network | On the main computer. Import its pairing file at first launch and keep PharmaSys running on the main computer. |

Changing a role does not combine existing databases. Back up each independent database before changing how computers connect.

### Backups and recovery

**Google Drive** uploads an encrypted backup after you approve access in the browser and the database is ready. PharmaSys checks the six-hour schedule while the Windows user is signed in and keeps a local emergency copy. If you skip sign-in, connect later in Settings. Check the last confirmed upload before relying on Drive.

**Offline only** keeps the latest SQLite copy in the chosen folder. This copy and manual SQLite downloads are unencrypted. Restrict access to the folder. Encrypted `.psbackup` files require the recovery password, even if you still have access to Google Drive.

[Backup and recovery guide](docs/GOOGLE-DRIVE-AND-NETWORK-AR.md) · [Privacy policy](https://ahmedelromy8.github.io/PharmaSys/privacy.html)

## Workflows

| Workspace | Typical task |
| --- | --- |
| Point of sale | Scan a barcode, sell a pack, strip or piece, accept cash or card, or record a full or partial credit sale. Collect a customer payment against an outstanding invoice. |
| Inventory | Search by product, barcode or ingredient. Review low stock, upcoming expiries and quantities on the counter. Print labels with the pharmacy name. |
| Purchasing | Create a reorder draft, receive multiple products by lot and expiry, record the actual amount paid and print the purchase on receipt paper. |
| Suppliers and warehouses | Track pharmacy stock in packs and external suppliers in money. Record opening balances, pay a supplier or collect a credit. Review the balance after each transaction. |
| Returns | Select the original invoice and quantities. For a supplier return, record money received or apply the amount to the supplier account. |
| Treasury and shifts | Review cash in and out, compare expected and counted amounts and reconcile drawer handovers. |
| Reports | Filter by period and search text. Print the current results, chosen sections or the full A4 report. Export sales as CSV. |

### Sample reports

These two printouts use the same fictional week of 45 invoices. Open either image to inspect the full-size tables.

| العربية | English |
| :---: | :---: |
| [![تقرير المبيعات وطرق الدفع بالعربي](docs/assets/report-ar.png)](docs/assets/report-ar.png) | [![Sales and payment breakdown in English](docs/assets/report-en.png)](docs/assets/report-en.png) |

## Run from source

Use Python 3.13 and Node.js 24. Start each PowerShell session in the repository root. The development API seeds demonstration accounts. Keep it separate from a live pharmacy database.

**Terminal 1 · FastAPI and SQLite**

```powershell
Set-Location src/backend
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements-dev.txt
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload
```

**Terminal 2 · React and TypeScript**

```powershell
Set-Location src/frontend
npm.cmd ci
npm.cmd run dev
```

Open the [local interface](http://127.0.0.1:5173) with a [development demo account](docs/APP-WALKTHROUGH.md#development-demo-accounts). The [API documentation](http://127.0.0.1:8000/docs) runs alongside it. Windows setup, printer selection, computer pairing and scheduled backups use the Electron desktop build.

## Project guide

| Topic | Resources |
| --- | --- |
| Installers, tests and checksums | [Windows build and verification](release/README.md) · [Windows CI](https://github.com/AhmedELRomy8/PharmaSys/actions/workflows/windows.yml) |
| Request flow and storage | [Application walkthrough](docs/APP-WALKTHROUGH.md) · [Database model](docs/diagrams/database.md) · [Architecture decisions](docs/adr/ADR-001-layered-architecture.md) |
| Requirements and course evidence | [Documentation index](docs/README.md) · [Course report](docs/FINAL-REPORT.md) · [Story board](https://github.com/users/AhmedELRomy8/projects/1) |
| Licensing and data sources | [MIT license](LICENSE) · [Catalog data credits](src/backend/app/data/NOTICE.md) |

[Ahmed Tamer Elromy](https://github.com/AhmedELRomy8), [Ali Mahmoud Ali](https://github.com/AliMahmoud25845) and [Abdelrahman Mahmoud Ali](https://github.com/AbdelrahmanMahmoud312005) developed PharmaSys for the Software Engineering course at the Faculty of Computers and Information, Damanhour University. The project models the Damanhour University Hospital pharmacy. [Team and roles](TEAM.md)
