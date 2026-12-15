# PharmaSys

An offline Windows workstation for a pharmacy counter. A cashier can scan a pack, sell a strip or a single tablet, and print a receipt in Arabic or English. The same local database carries that sale through to stock, the till and the end-of-shift report.

**[Download PharmaSys for Windows x64](https://github.com/AhmedELRomy8/PharmaSys/releases/latest/download/PharmaSys-Setup.exe)** · [Release notes](https://github.com/AhmedELRomy8/PharmaSys/releases/latest) · [دليل التشغيل بالعربي](docs/PHARMACY-OPERATIONS-AR.md)

## Set up a workstation

1. Run `PharmaSys-Setup.exe`. Send the device code shown in setup to the publisher and select the signed `.pharmalic` file issued for your workstation.
2. Choose a local backup folder or an encrypted backup in a cloud-sync folder. Select a schedule and retention period.
3. Create the first administrator account. The Egyptian product catalog starts with zero stock. Record an opening count or receive a delivery and transfer it to the counter before the first sale.

Setup includes the interface, API and SQLite runtime. For help activating a device or recovering a backup, see the [Arabic installation and recovery guide](docs/ACTIVATION-AND-BACKUPS-AR.md).

## At the pharmacy

| Workspace | What you can do |
| --- | --- |
| Sales counter | Scan a barcode, sell by pack, strip or unit, take cash or card, and post credit to a customer account. Reprint a receipt or refund individual items. |
| Stock and purchasing | Receive supplier invoices by batch and expiry, transfer stock to the counter, record physical counts, print barcode labels and process supplier returns. |
| Product lookup | Search the Egyptian catalog by name, ingredient or barcode. Check the recorded composition, strength, form and available stock when reviewing alternatives. |
| Shifts and treasury | Open a drawer with a cash float, reconcile the counted balance, record a handover and review staff hours across closed shifts. |
| Reports and settings | Review sales, margin and stock, print reports, manage staff permissions and choose separate printers for receipts and labels. |

## Run from source

On Windows, use Python 3.13 and Node.js 24. Open two PowerShell terminals in the repository root.

**Start the API**

```powershell
cd src/backend
python -m venv .venv
.\.venv\Scripts\python -m pip install -r requirements-dev.txt
.\.venv\Scripts\python -m uvicorn app.main:app --reload
```

**Start the interface**

```powershell
cd src/frontend
npm ci
npm run dev
```

Open the [local interface](http://127.0.0.1:5173) and use a [development demo account](docs/APP-WALKTHROUGH.md#development-demo-accounts). FastAPI serves the [interactive API reference](http://127.0.0.1:8000/docs).

## Project guide

| If you want to… | Start here |
| --- | --- |
| Operate a workstation or prepare a course demonstration | [Documentation index](docs/README.md) |
| Follow a sale from the screen to the database | [Application walkthrough](docs/APP-WALKTHROUGH.md) · [Database model](docs/diagrams/database.md) |
| Run the tests or build the Windows installer | [Build and verification](release/README.md) |
| Review requirements, acceptance evidence and remaining work | [Course report](docs/FINAL-REPORT.md) · [Story board](https://github.com/users/AhmedELRomy8/projects/1) |

PharmaSys was developed by **Ahmed Tamer Elromy, Ali Mahmoud Ali and Abdelrahman Mahmoud Ali** for the Software Engineering course at the Faculty of Computers and Information, Damanhour University. The project models the Damanhour University Hospital pharmacy. [Team](TEAM.md) · [MIT license](LICENSE) · [Catalog data credits](src/backend/app/data/NOTICE.md)
