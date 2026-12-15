# PharmaSys — course project report

## Problem and scope

A hospital pharmacy cashier needs to find a package, check that it can be sold, take payment and record the sale before serving the next person. A manager needs the same transaction to update stock, shift totals and sales reports. PharmaSys connects these tasks in a single workspace for the Damanhour University Hospital pharmacy scenario.

The reviewed implementation is an educational MVP with a React web client and a Windows desktop package. The desktop can complete checkout locally. Staff have access to sales, their shifts and inventory lookup. Administrators also manage staff and stock and review reports.

## Development evidence

| Phase | Evidence | What to inspect |
|---|---|---|
| Requirements and scope | [SRS](requirements.md), [use cases](use-cases.md) | Actors, 27 prioritized stories, acceptance criteria and measurable quality targets |
| Design | [UML diagrams](diagrams/exports), [database ERD](diagrams/database.md), [architecture decisions](adr) | Follow the sale, warehouse and treasury relationships in the implemented schema |
| Implementation | [Application walkthrough](APP-WALKTHROUGH.md), [backend](../src/backend/app), [frontend](../src/frontend/src) | Follow checkout from a screen through a router, service and repository |
| Verification | [Backend tests](../src/backend/tests), [Windows build workflow](../.github/workflows/windows.yml) | Run service and database tests, package the application and exercise it with a disposable database |
| Delivery and learning | [Windows release](https://github.com/AhmedELRomy8/PharmaSys/releases/latest), [operator guide](PHARMACY-OPERATIONS-AR.md), [team practice](team/ORAL-PRACTICE.md), [working agreement](team/TEAM-PLAN.md) | Install, demonstrate a sale, rotate roles and practice a live change |

The SRS records the team’s project assumptions. Stakeholder interviews, clinical validation and hospital acceptance are still open. The demonstration uses synthetic records.

## Demonstration

1. Activate the installer with the publisher's device-bound grant and select a backup policy. On first desktop launch create an administrator. In **Staff**, add a cashier. In **Inventory**, add a demonstration package priced at 5 with a unit cost of 2, three units in stock and a future expiry. Leave the barcode blank and open its generated label.
2. Sign out and sign in as the cashier. Open a shift with 20 in the drawer. Scan or type the saved barcode into **Point of sale** and sell one package for 5. Enter 10 cash. The receipt shows change of 5.
3. End the shift with 25. Expected cash is 25, so the variance is zero. Sign back in as the manager. Stock is now two. The period report includes one invoice, revenue of 5 and gross profit of 3 when the demo is the only sale in that period and tax is zero.
4. Restart the desktop application and sign in again. The same local database supplies the saved stock, account and invoice.

## Verification and open work

The Windows workflow runs the backend suite and the TypeScript/Vite production build on the revision it packages. The packaged API checks also exercise mixed selling units, partial refunds, loose stock counts and backup restoration. The packaged API test created accounts, rejected repeated setup, posted a cash sale and a card sale, reconciled a shortage, checked profit and recovered stock from a backup. The native backup test verified concurrent runs, retention, authenticated decryption and rejection of damaged files. From the repository root run:

```powershell
src/backend/.venv/Scripts/python -m pytest -q
cd src/frontend
npm ci
npm run desktop:installer
cd ../..
src/backend/.venv/Scripts/python src/backend/tests/smoke_packaged_api.py
```

The unsigned x64 installer met the SRS size limit of 150 MB on the development computer. The Windows workflow packages a fresh checkout and exercises silent installation, the installed backend and uninstallation on a Windows Server runner. Successful runs retain the tested installer as a CI artifact. The published installer is available on the [GitHub Releases page](https://github.com/AhmedELRomy8/PharmaSys/releases). A clean Windows 10/11 workstation rehearsal, actual printer alignment and hardware scanner checks remain open.

The workstation extension adds local backup and recovery, an offline package index, supplier invoices, warehouse lots and transfers, treasury and handover reviews, printer selection, Arabic and dark mode (US-27). The packaged smoke test exercises a duplicate invoice, a rejected over-transfer, a shortage, card settlement and recovery in a separate installation directory. [Arabic operator walkthrough](PHARMACY-OPERATIONS-AR.md)

The counter supports partial and full customer refunds and supplier returns. It can sell individual tablets from configured packs, find available products with the same recorded ingredients, maintain customer credit balances and estimate depletion from recent withdrawals. The operator selects the product and selling unit. Inventory and purchase reports can be printed alongside financial reports.

Open work includes camera scanning, interaction alerts, customer receipt delivery over WhatsApp/SMS and draft purchase orders. Remaining acceptance checks include physical label scanning and a clean Windows 10/11 installation. The [project board](https://github.com/users/AhmedELRomy8/projects/1) records the status of each story and its outstanding checks. Hosted multi-workstation synchronization remains a design target.

The POS requests up to eight matches and looks up a scanned barcode across the pharmacy catalog. In one local test with 650 synthetic products, the packaged client added the 650th product in 241 ms, including automation overhead, under fourfold renderer CPU throttling. Private resident memory across application processes was approximately 259 MiB in that session. These are observations on the development machine. Minimum hardware specifications still need a physical low-end workstation trial.

Local backups use SQLite's online backup API. Cloud mode encrypts each snapshot before placing it in a user-selected sync directory. The synchronization provider handles upload and reports its remote status. The Windows task runs under the signed-in user and acquires an exclusive lock before writing. [Activation, scheduling and recovery](ACTIVATION-AND-BACKUPS-AR.md)
