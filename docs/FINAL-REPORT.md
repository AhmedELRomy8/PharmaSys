# PharmaSys course project report

**Damanhour University · Faculty of Computers and Information · Software Engineering · 2026/2027**

[Product overview](../README.md) · [Desktop demonstration](#desktop-demonstration) · [Evidence](#verification-and-open-work) · [Team](../TEAM.md)

## Problem and delivered scope

In the Damanhour University Hospital pharmacy scenario, a cashier must find a product, check that it can be sold, take payment and issue a receipt. The manager must be able to explain the resulting stock, customer debt and cash movements. A supplier invoice introduces another distinction. Receiving a carton into a warehouse increases reserve stock, while transferring packs makes them available for sale.

PharmaSys v0.2.9 connects these workflows in Arabic and English. A standalone Windows computer works offline. A main computer can also serve other counters on the local network. Each paired counter uses the main database and depends on the host being online. The web development interface shares the API. Hosted pharmacy administration remains a design goal.

This is an educational implementation using synthetic demonstration data. Stakeholder interviews, clinical validation and hospital acceptance remain open.

## Development evidence

| Question | Evidence |
| --- | --- |
| What was proposed and what exists now? | [Lab 02 baseline](requirements-lab02.md), [release requirements](requirements.md), [32 use cases](use-cases.md) and [traceability](traceability.md) |
| How does the design work? | [UML gallery](diagrams/README.md), [database relationships](diagrams/database.md), [layering](adr/ADR-001-layered-architecture.md) and [technology choices](adr/ADR-002-technology-stack.md) |
| Where is each rule implemented? | [Walkthrough](APP-WALKTHROUGH.md), [HTTP API](api.md), [backend](../src/backend/app/) and [frontend](../src/frontend/src/) |
| How can the results be reproduced? | [Build and tests](../release/README.md), [Windows workflow](../.github/workflows/windows.yml) and [operator guide](DEPLOYMENT.md) |
| How did the team organize the work? | [Lab 01](lab01/Lab01_Report.md), [working agreement](team/TEAM-PLAN.md) and [oral practice](team/ORAL-PRACTICE.md) |

The original 27 stories grew to 33 tracked issues. Five additional specifications, US-34 through US-38, document the shipped LAN connection, supplier settlements, receipt customization, safe movements and direct Drive backup. They have no issue or assigned owner in this review. The [board](https://github.com/users/AhmedELRomy8/projects/1) recorded 25 Done, four In Progress and four Backlog on 15 December 2026. Implementation and acceptance are recorded separately in the requirements.

## Desktop demonstration

Use an isolated desktop database and synthetic data. Assume zero tax, no discount and no other transactions in the selected period. The [development demonstration](../README.md#try-a-sale) uses a different product from the seed.

1. Install and activate the workstation with a valid device license. Select a standalone setup and backup policy. Create the initial administrator and a cashier.
2. Add a demonstration product with three packs at the counter, a future expiry, a unit cost of EGP 2 and a selling price of EGP 5. Leave the barcode blank and read the generated code in label preview.
3. Sign in as the cashier. Open a shift with EGP 20. Enter the code and sell one pack. Take EGP 10 in cash. The receipt should show EGP 5 change. Record the invoice number.
4. Close the drawer with EGP 25. Expect zero variance. As manager, verify two remaining packs, one invoice, EGP 5 revenue and EGP 3 gross profit.
5. Restart the application, sign in and find the invoice. Reprint it, then check that no second sale was recorded.
6. For an extension, return the pack against the original invoice with restocking selected. Check the voucher, restored stock and net report. Explain where the refund was paid after the shift closed.

[Sales report sample](assets/report-en.png) · [Live UI walkthrough](DESIGN.md) · [Credit example](../README.md#two-calculations-worth-demonstrating)

## Verification and open work

The release evidence below is historical. The subsequent [refactoring report](REFACTORING.md) and [test matrix](TESTING.md) cover the maintenance branch separately.

The release review used isolated synthetic records. The packaged 0.2.9 application was subsequently installed as an upgrade. No pharmacy database or personal license is distributed with the release.

| Check | Evidence | Scope |
| --- | --- | --- |
| Python suite | 84 passing tests | API, services, SQLAlchemy and domain rules |
| Node suite | 7 passing tests | Cart, purchase prices, dates, languages, reports, station link and tray |
| Build | TypeScript and Vite passed with a bundle-size advisory | Windows x64 setup is 142,511,798 bytes |
| Packaged API | [Independent test](../src/backend/tests/smoke_packaged_api.py) passed | Sign-in, stock transfer, checkout, delivery, permissions, treasury and restore |
| Windows automation | [Successful Windows build](https://github.com/AhmedELRomy8/PharmaSys/actions/runs/50877899996) | See [current installer checks](../tools/licensing/test-installer.ps1) |
| Workstation upgrade | 0.2.8 to 0.2.9 | Program launched, activation verified and data integrity checks passed. Fourteen business tables matched the backup. |
| Browser walkthrough | English light, Arabic light and Arabic dark | Login prompt, open shift, closing, scanner focus, switching tabs, invoice credit, collections and returns |

The in-store credit test recorded EGP 30 against 100. The customer's EGP 50 opening debt brought the balance to 120. Two payments of 15 and 20 reduced it to 85. A subsequent unpaid 40 sale and return restored 85. These are reproducible demonstration values.

### Manual acceptance checklist

Use a test pharmacy and record the exact build, operating system and devices for each trial. Leave an item open until the expected result has been observed on that setup.

| Story | Trial | Evidence to capture |
| --- | --- | --- |
| [US-18](requirements.md#us-18) | Sell two units, refund both and restore one to the counter. Retry the same request. | Original invoice, one voucher, one restored unit and zero units left to refund. Record the outstanding original status requirement separately. |
| [US-19](requirements.md#us-19) and [US-20](requirements.md#us-20) | Print an internal code on the selected sheet or roll, scan it into an empty cart and print the receipt on its own queue. | Printer and scanner models, paper dimensions, alignment, correct product and one added line. List any untested device features. |
| [US-21](requirements.md#us-21) | Install on a clean Windows 10 and 11 PC, activate, create a test invoice, upgrade, reopen and uninstall. | Installer hash, retained invoice and preferences after upgrade, uninstall outcome and independent backup. |
| [US-26](requirements.md#us-26) | In the packaged UI, modify a suggested quantity, export the order and copy it to a pending invoice. | Supplier, edited amount and unchanged physical balance before posting. |
| [US-34](requirements.md#us-34) | Pair two machines. Sell from the second and refresh the main counter. Stop the host, check the client and reconnect. | Shared invoice number, one stock deduction and no independent checkout while the host is down. |
| [US-38](requirements.md#us-38) | Back up a disposable installation, check the latest verified upload and recover it into an isolated location. | Timestamps, recovered invoice and stock. Record time to restore and verify a bad password leaves the original data intact. |

### Remaining acceptance work

- **Returns and devices** · US-18 uses separate return vouchers. The original refunded status flag remains absent. US-19 and US-20 need physical alignment, scan-back and scanner checks. Printer selection uses Windows queues and the scanner behaves as a keyboard.
- **Windows and recovery** · US-21 still needs clean Windows 10 and 11 installation, upgrade and removal trials. Rehearse with two physical PCs and restore a verified backup in isolation. Measure recovery time and the interval of possible data loss.
- **Availability** · The main computer holds the shared records. Offline-only backup keeps a local SQLite copy. Direct Drive mode encrypts a snapshot and verifies the upload. The six-hour schedule depends on the signed-in Windows session. Review the [backup procedure](DEPLOYMENT.md) and [quality targets](requirements.md#quality-requirements).
- **Planned capabilities** · Camera scanning (US-17), clinical interaction checking (US-22) and customer delivery over WhatsApp or SMS (US-24) remain open. Ingredient lookup alone cannot establish clinical suitability.
