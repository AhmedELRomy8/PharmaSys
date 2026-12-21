# Software requirements · PharmaSys v0.2.9

**Damanhour University · Faculty of Computers and Information · Software Engineering · 2026/2027**

The pharmacy team needs to know which packs can be sold, how each invoice changes stock, and where the money went. The delivered scope is a bilingual Windows application for a standalone PC or multiple counters using one main computer. Developers run the same interface against a local API.

[Original Lab 02 SRS](requirements-lab02.md) · [Traceability and evidence](traceability.md) · [Use cases](use-cases.md) · [Acceptance scenarios](#acceptance-scenarios) · [Quality requirements](#quality-requirements)

## Scope and actors

- **Staff** start with point of sale, inventory lookup, their own shifts and device settings. **Administrators** start with all screens and actions. Managers assign [screen and action permissions](../README.md#roles-and-permissions). Buyer, stock editor and treasury operator describe work assignments.
- **Customers and suppliers** participate through invoices and balances. They have no login in this release. A **workstation owner** installs or connects a computer. The **publisher** issues a device license separately.
- The API retains card transactions. The current POS uses cash and customer account balances. Card settlement remains external. Ingredient matching supports manual review. The hosted tenant directory, Super Admin and clinical interaction workflow remain design targets.

## Backlog

The [project board](https://github.com/users/AhmedELRomy8/projects/1) tracks 33 stories. US-01–27 are the original lab backlog and US-28–33 are the six implementation extensions. US-34–38 are local specifications for additional behavior already in the software. Their priorities are proposed. The table uses observed implementation status independently of issue closure.

| Story | Goal | MoSCoW | Release status | Issue |
| --- | --- | --- | --- | --- |
| [US-01](#us-01) | Sign in | Must | Implemented | [#1](https://github.com/AhmedELRomy8/PharmaSys/issues/1) |
| [US-02](#us-02) | Delegate access | Must | Implemented | [#2](https://github.com/AhmedELRomy8/PharmaSys/issues/2) |
| [US-03](#us-03) | Add a product | Must | Implemented | [#3](https://github.com/AhmedELRomy8/PharmaSys/issues/3) |
| [US-04](#us-04) | Edit a product | Should | Implemented | [#4](https://github.com/AhmedELRomy8/PharmaSys/issues/4) |
| [US-05](#us-05) | Discontinue and restore | Should | Implemented | [#5](https://github.com/AhmedELRomy8/PharmaSys/issues/5) |
| [US-06](#us-06) | Search the catalog | Must | Implemented | [#6](https://github.com/AhmedELRomy8/PharmaSys/issues/6) |
| [US-07](#us-07) | Scan into a cart | Must | Implemented | [#7](https://github.com/AhmedELRomy8/PharmaSys/issues/7) |
| [US-08](#us-08) | Calculate the bill | Must | Implemented | [#8](https://github.com/AhmedELRomy8/PharmaSys/issues/8) |
| [US-09](#us-09) | Identify a customer | Should | Implemented | [#9](https://github.com/AhmedELRomy8/PharmaSys/issues/9) |
| [US-10](#us-10) | Complete checkout | Must | Implemented | [#10](https://github.com/AhmedELRomy8/PharmaSys/issues/10) |
| [US-11](#us-11) | Work a shift | Should | Implemented | [#11](https://github.com/AhmedELRomy8/PharmaSys/issues/11) |
| [US-12](#us-12) | Review stock alerts | Should | Implemented | [#12](https://github.com/AhmedELRomy8/PharmaSys/issues/12) |
| [US-13](#us-13) | Report sales | Should | Implemented | [#13](https://github.com/AhmedELRomy8/PharmaSys/issues/13) |
| [US-14](#us-14) | Review hours | Should | Implemented | [#14](https://github.com/AhmedELRomy8/PharmaSys/issues/14) |
| [US-15](#us-15) | Manage staff | Should | Implemented | [#26](https://github.com/AhmedELRomy8/PharmaSys/issues/26) |
| [US-16](#us-16) | Review the dashboard | Should | Implemented | [#28](https://github.com/AhmedELRomy8/PharmaSys/issues/28) |
| [US-17](#us-17) | Scan by camera | Could | Planned | [#31](https://github.com/AhmedELRomy8/PharmaSys/issues/31) |
| [US-18](#us-18) | Refund a customer | Could | Partial | [#27](https://github.com/AhmedELRomy8/PharmaSys/issues/27) |
| [US-19](#us-19) | Print barcode labels | Should | Hardware check | [#29](https://github.com/AhmedELRomy8/PharmaSys/issues/29) |
| [US-20](#us-20) | Select devices | Could | Partial | [#30](https://github.com/AhmedELRomy8/PharmaSys/issues/30) |
| [US-21](#us-21) | Install Windows desktop | Should | Clean PC check | [#34](https://github.com/AhmedELRomy8/PharmaSys/issues/34) |
| [US-22](#us-22) | Check drug interactions | Could | Planned | [#33](https://github.com/AhmedELRomy8/PharmaSys/issues/33) |
| [US-23](#us-23) | Review alternatives | Could | Implemented | [#37](https://github.com/AhmedELRomy8/PharmaSys/issues/37) |
| [US-24](#us-24) | Send an e-receipt | Could | Planned | [#32](https://github.com/AhmedELRomy8/PharmaSys/issues/32) |
| [US-25](#us-25) | Review handovers | Could | Implemented | [#36](https://github.com/AhmedELRomy8/PharmaSys/issues/36) |
| [US-26](#us-26) | Draft a purchase order | Could | Verified locally | [#35](https://github.com/AhmedELRomy8/PharmaSys/issues/35) |
| [US-27](#us-27) | Change appearance | Could | Implemented | [#38](https://github.com/AhmedELRomy8/PharmaSys/issues/38) |
| [US-28](#us-28) | Receive and return stock | Should | Implemented | [#48](https://github.com/AhmedELRomy8/PharmaSys/issues/48) |
| [US-29](#us-29) | Count physical stock | Should | Implemented | [#49](https://github.com/AhmedELRomy8/PharmaSys/issues/49) |
| [US-30](#us-30) | Collect customer credit | Should | Implemented | [#50](https://github.com/AhmedELRomy8/PharmaSys/issues/50) |
| [US-31](#us-31) | Activate and recover | Should | Implemented | [#51](https://github.com/AhmedELRomy8/PharmaSys/issues/51) |
| [US-32](#us-32) | Forecast depletion | Should | Implemented | [#52](https://github.com/AhmedELRomy8/PharmaSys/issues/52) |
| [US-33](#us-33) | Print operating reports | Should | Implemented | [#53](https://github.com/AhmedELRomy8/PharmaSys/issues/53) |
| [US-34](#us-34) | Connect a second counter | Should | Implemented | Local |
| [US-35](#us-35) | Settle supplier balances | Should | Implemented | Local |
| [US-36](#us-36) | Customize bilingual receipts | Should | Implemented | Local |
| [US-37](#us-37) | Post safe movements | Should | Implemented | Local |
| [US-38](#us-38) | Back up directly to Drive | Should | Implemented | Local |

The [manual acceptance checklist](FINAL-REPORT.md#manual-acceptance-checklist) covers physical devices, the Windows setup, shared counters and recovery.

The original MVP is US-01, US-02, US-03, US-06, US-07, US-08 and US-10. The 33 tracked stories comprise seven Must, seventeen Should and nine Could. The five local additions bring the documented total to 38. Insurance server integration and automated dispensing remain outside scope.

## Differences from the lab specification

| Area | Current interpretation and acceptance gap |
| --- | --- |
| Login and access | The client submits `username` to `/api/auth/login`. The API supports migrated login identifiers. Errors use `detail`. A disabled account with a correct password receives 403. Permissions can override role defaults. |
| Barcode and billing | Keyboard input and Enter initiate lookup. A multi-unit product asks for a unit. A beep, WebHID pairing and an ESC/POS alignment slip are outside the verified path. Discounts are fixed EGP amounts, applied before tax. |
| Checkout | F10 submits the inline payment. Walk-ins and delivery pay in full. A selected in-store account can carry the unpaid amount. The API retains card support. Sales may be recorded outside a shift. The receipt follows commit. Product barcode text differs from the originally requested scannable invoice barcode. |
| US-18 | A return writes a separate voucher. A persisted `REFUNDED` flag on the source sale remains outstanding. Return permission can be delegated. |
| US-19–21 | Windows printer queues and label layouts are available. Alignment, scan-back, app-wide device discovery and clean Windows 10/11 acceptance still need work. |
| US-23 | Search uses the full recorded composition and excludes known conflicts. Missing formulation data stays visible for pharmacist review. No clinical equivalence is certified. |
| US-26 | [Issue 35](https://github.com/AhmedELRomy8/PharmaSys/issues/35) was in Backlog during review. The local web check exercised CSV export and transfer to a purchase invoice. PDF orders and direct submission to a supplier were not verified. |
| US-31 and US-38 | Setup exposes a six-hour schedule. US-31 covers activation and local recovery. US-38 covers direct authorized upload, retention and encrypted recovery. Existing sync-folder policies are a legacy path. |

## Quality requirements

The [original numeric targets](requirements-lab02.md#42-measurable-nfr-specifications-for-pharmasys) remain evaluation criteria. Each row distinguishes an observed control from an outstanding measurement.

| ID | Implemented behavior | Verification still needed |
| --- | --- | --- |
| NFR-01 · Speed | POS requests up to eight matches and tries an exact barcode first. | Benchmark scan-to-cart ≤500 ms, catalog lookup under 2 s on 10,000 items and print dispatch under 1.5 s. |
| NFR-02 · Access | bcrypt cost 12, HS256 token with 480-minute default lifetime, role and permission checks on protected `/api` routes. | Verify expiry boundaries and the full grant/revoke matrix in the deployed environment. |
| NFR-03 · Usability | Focused scan field, inline keyboard checkout, Arabic RTL, numeric and expiry indicators. | Time a three-item checkout under 60 s and check keyboard focus, contrast and physical devices. |
| NFR-04 · Continuity | Standalone and host use local SQLite. Stock and sale commit together. A connected station requires its host. | Exercise power-loss recovery. Hosted uptime and reconnect synchronization remain future targets. |
| NFR-05 · Portability | CI enforces a Windows x64 installer smaller than 150,000,000 bytes, then tests installation and removal on Windows Server. | Repeat install, upgrade and uninstall on clean Windows 10 and 11 PCs. |
| NFR-06 · Audit | Invoices, returns, stocktakes, transfers, payments and reviews retain operator references. | Verify all edit paths and 365-day retention. No blanket immutable audit guarantee has been established. |
| NFR-07 · Recovery | The current wizard sets six hours. A signed-in Windows task checks hourly. Drive uses encrypted copies. Offline-only and manual SQLite files are unencrypted. | The original daily schedule and a six-hour schedule cannot alone guarantee less than one hour of data loss. Measure restoration against the 15-minute target and review the recovery-point requirement. |

## Acceptance scenarios

These are specifications for review. The [evidence map](traceability.md) identifies automated coverage and remaining manual checks. Planned scenarios describe future behavior. Each scenario starts independently.

### US-01

**Sign in** · Implemented · [UC-01](use-cases.md#uc-01)

As a team member, I want to access my assigned workspaces so that I can start work under my own identity.

```gherkin
Feature: Sign in
  Scenario: Sign in
    Given an active account with correct credentials
    When I sign in
    Then the API returns a bearer token and user permissions and the POS opens when permitted

  Scenario: Invalid credentials or inactive account
    Given a known username on the sign-in form
    When I submit a wrong password or submit a valid password for an inactive account
    Then the API returns 401 or 403 respectively without a token
```

### US-02

**Delegate access** · Implemented · [UC-01](use-cases.md#uc-01) · [UC-13](use-cases.md#uc-13)

As an administrator, I want to grant screens and related actions separately so that each operator has the access their work needs.

```gherkin
Feature: Delegate access
  Scenario: Delegate access
    Given a cashier has a live session
    When I remove POS access and save
    Then the next protected POS request is denied and navigation updates on account refresh

  Scenario: Inconsistent permission set
    Given an administrator editing a staff account
    When I grant sale returns without POS access
    Then the API rejects the inconsistent grant with 422
```

### US-03

**Add a product** · Implemented · [UC-10](use-cases.md#uc-10)

As a stock editor, I want to record packaging, price and starting stock so that checkout can identify a sellable unit.

```gherkin
Feature: Add a product
  Scenario: Add a product
    Given a new product with valid units, price and future expiry
    When I save it with a blank barcode
    Then the API creates the product with a unique internal code

  Scenario: Invalid product registration
    Given an existing product and an editor opening the new product form
    When I reuse a pharmacy barcode or enter today's expiry
    Then the API returns 409 or 422 respectively and creates no second product
```

### US-04

**Edit a product** · Implemented · [UC-10](use-cases.md#uc-10)

As a stock editor, I want to correct price and packaging so that new sales use current details.

```gherkin
Feature: Edit a product
  Scenario: Edit a product
    Given a product already appears on an invoice
    When I change its catalog price
    Then the old invoice retains its snapshot and the next sale uses the updated price

  Scenario: Unreconciled loose units
    Given a product still has loose units at the counter
    When I change pack factors with loose units still present
    Then the API returns 409 until the loose balance is reconciled
```

### US-05

**Discontinue and restore** · Implemented · [UC-10](use-cases.md#uc-10)

As a stock editor, I want to retire a product without losing past invoices so that the active list stays accurate.

```gherkin
Feature: Discontinue and restore
  Scenario: Discontinue and restore
    Given a product has an invoice history
    When I discontinue it
    Then active searches exclude it and an editor can restore it from inactive stock

  Scenario: Unauthorized discontinuation
    Given an active product in the current pharmacy
    When a user without management access tries to discontinue it
    Then the API returns 403 and preserves the record
```

### US-06

**Search the catalog** · Implemented · [UC-02](use-cases.md#uc-02)

As an operator, I want to find a product by name, ingredient or barcode so that I can check its availability.

```gherkin
Feature: Search the catalog
  Scenario: Search the catalog
    Given several names match but one barcode is exact
    When I submit the barcode in the POS
    Then the exact active match in this pharmacy takes precedence

  Scenario: No search results
    Given a cashier is editing a cart
    When I search for a value with no matches
    Then the empty result leaves the cart unchanged
```

### US-07

**Scan into a cart** · Implemented · [UC-02](use-cases.md#uc-02) · [UC-03](use-cases.md#uc-03) · [UC-04](use-cases.md#uc-04) · [UC-29](use-cases.md#uc-29)

As a cashier, I want to scan a package and choose a selling unit so that I can build a sale quickly.

```gherkin
Feature: Scan into a cart
  Scenario: Scan into a cart
    Given a product has multiple configured units
    When I submit its barcode and choose a strip twice
    Then the same product and unit share a cart line and consume the same available balance

  Scenario: Unavailable package
    Given a cashier has the search field focused
    When I scan an expired or depleted product
    Then it stays out of the cart and the interface opens alternative lookup
```

### US-08

**Calculate the bill** · Implemented · [UC-03](use-cases.md#uc-03) · [UC-06](use-cases.md#uc-06)

As a cashier, I want to see totals, tax and change so that I can collect the correct amount.

```gherkin
Feature: Calculate the bill
  Scenario: Calculate the bill
    Given a subtotal of EGP 200 and a configured 10 percent tax
    When an admin enters an EGP 20 discount
    Then tax is EGP 18 and the total is EGP 198

  Scenario: Unauthorized discount
    Given a valid cart with a positive subtotal
    When a staff account submits a positive discount
    Then the service returns 403 without saving a sale
```

### US-09

**Identify a customer** · Implemented · [UC-03](use-cases.md#uc-03) · [UC-21](use-cases.md#uc-21)

As a cashier, I want to attach a customer to the invoice so that I can identify the transaction later.

```gherkin
Feature: Identify a customer
  Scenario: Identify a customer
    Given a customer is selected at checkout
    When I complete a sale
    Then the saved invoice captures the selected name and phone if supplied

  Scenario: Account closed during checkout
    Given a cashier selected an active customer before payment
    When the selected customer is no longer active
    Then the transaction fails before stock is deducted
```

### US-10

**Complete checkout** · Implemented · [UC-03](use-cases.md#uc-03) · [UC-04](use-cases.md#uc-04) · [UC-05](use-cases.md#uc-05) · [UC-08](use-cases.md#uc-08)

As a cashier, I want to save an invoice alongside its stock changes so that each sale has a printable record.

```gherkin
Feature: Complete checkout
  Scenario: Complete checkout
    Given 64 valid packs at EGP 42 with zero tax and no discount
    When I enter EGP 50 cash for one pack and confirm with F10
    Then 63 packs remain and the saved receipt shows EGP 8 change

  Scenario: Stale cart
    Given a cashier has selected an item and sent its expected price and factors
    When a price, pack factor or available quantity changes before confirmation and invalidates the cart
    Then the server rejects the sale without a partial deduction
```

### US-11

**Work a shift** · Implemented · [UC-09](use-cases.md#uc-09)

As a cashier, I want to open and close my drawer so that my working time and counted cash are recorded.

```gherkin
Feature: Work a shift
  Scenario: Work a shift
    Given I have no current shift
    When I open with EGP 20 and later submit the counted cash
    Then the service saves start and end times and calculates expected cash and variance

  Scenario: Duplicate shift
    Given I have an open shift
    When I open a second shift before closing the first
    Then the API returns 409
```

### US-12

**Review stock alerts** · Implemented · [UC-11](use-cases.md#uc-11)

As an inventory viewer, I want to find low stock and upcoming expiries so that I can prioritize a stock review.

```gherkin
Feature: Review stock alerts
  Scenario: Review stock alerts
    Given an active stocked product expires within the next 90 days
    When I filter for approaching expiry
    Then the product appears in the results

  Scenario: Expired stock
    Given a stocked product has a recorded expiry date
    When the expiry is today or earlier
    Then the product cannot be sold and is excluded from the upcoming-expiry filter
```

### US-13

**Report sales** · Implemented · [UC-12](use-cases.md#uc-12)

As a report viewer, I want to inspect sales, refunds and profit coverage by period so that I can reconcile performance.

```gherkin
Feature: Report sales
  Scenario: Report sales
    Given a period includes a sale with incomplete costs
    When I open or export the report
    Then net revenue includes the invoice and coverage identifies the missing cost

  Scenario: Invalid date range
    Given an operator has reports access
    When I request a future end date or more than 366 days
    Then the service rejects the range with 422
```

### US-14

**Review hours** · Implemented · [UC-09](use-cases.md#uc-09)

As an administrator, I want to total each employee's completed shifts so that I can review attendance across the full history.

```gherkin
Feature: Review hours
  Scenario: Review hours
    Given an employee has an overnight shift and over 100 closed shifts
    When I request worked hours
    Then the total includes all closed shifts for that pharmacy

  Scenario: Incomplete working time
    Given a manager is reviewing the working time report
    When an employee has a shift still open
    Then that shift contributes no completed duration yet
```

### US-15

**Manage staff** · Implemented · [UC-13](use-cases.md#uc-13)

As an administrator, I want to create, update and deactivate accounts so that access follows staffing changes.

```gherkin
Feature: Manage staff
  Scenario: Manage staff
    Given a unique username and valid password are supplied
    When I add a team member and later deactivate them
    Then the account loses access and its transactions remain

  Scenario: Administrator lockout
    Given I am logged in as an administrator with staff access
    When I try to deactivate or demote my own administrator account
    Then the service rejects the change with 409
```

### US-16

**Review the dashboard** · Implemented · [UC-16](use-cases.md#uc-16) · [UC-11](use-cases.md#uc-11)

As a manager with dashboard access, I want to see today's sales and leading products so that I can monitor counter activity.

```gherkin
Feature: Review the dashboard
  Scenario: Review the dashboard
    Given today's Cairo invoices contain mixed units and partial returns
    When I open Overview
    Then the top five rank net equivalent packs using the saved pack factors

  Scenario: Access denied
    Given a dashboard request requires the dashboard grant
    When an account without dashboard permission requests the summary
    Then the API returns 403
```

### US-17

**Scan by camera** · Planned · [UC-30](use-cases.md#uc-30)

As a cashier, I want to scan a barcode with a camera so that I can serve customers without a USB scanner.

```gherkin
Feature: Scan by camera
  Scenario: Scan by camera
    Given camera access is permitted
    When I scan a readable barcode
    Then the product enters the same selection flow as a keyboard scan

  Scenario: Permission denied
    Given a device prompts for camera access
    When camera access is denied
    Then manual entry remains available with an explanation
```

### US-18

**Refund a customer** · Partial · [UC-17](use-cases.md#uc-17)

As an authorized operator, I want to return selected invoice quantities so that stock and money reflect the actual return.

```gherkin
Feature: Refund a customer
  Scenario: Refund a customer
    Given two units remain eligible and one can be restocked
    When I preview and confirm a two-unit return with one unit restored
    Then a voucher records both units and only one returns to counter stock

  Scenario: Excess return
    Given a previous voucher has already reduced the returnable quantity
    When I submit a new return above the remaining quantity
    Then the API returns 409 and preserves the earlier voucher
```

### US-19

**Print barcode labels** · Hardware check · [UC-08](use-cases.md#uc-08) · [UC-32](use-cases.md#uc-32)

As an inventory viewer, I want to print labels for a chosen product and expiry so that the counter can scan the product later.

```gherkin
Feature: Print barcode labels
  Scenario: Print barcode labels
    Given an item has an internal code
    When I select a lot if needed and preview labels
    Then Code 128 appears on the selected roll or A4 layout

  Scenario: Unavailable printer
    Given a label has been previewed and a printer was previously selected
    When the selected Windows queue is missing
    Then the desktop reports the error without silently switching devices
```

### US-20

**Select devices** · Partial · [UC-32](use-cases.md#uc-32)

As an operator, I want to use an installed printer and a keyboard scanner so that the counter can process physical packages.

```gherkin
Feature: Select devices
  Scenario: Select devices
    Given a Windows printer queue is available
    When I refresh and select it in Settings
    Then receipt and label jobs can use separate queues

  Scenario: Keyboard fallback
    Given the POS search field has focus
    When the scanner has no app-wide pairing
    Then I can use keyboard input in the focused search box
```

### US-21

**Install Windows desktop** · Clean PC check · [UC-15](use-cases.md#uc-15)

As an owner, I want to install a bundled Windows x64 workstation so that the pharmacy can run locally.

```gherkin
Feature: Install Windows desktop
  Scenario: Install Windows desktop
    Given a device has a valid signed license and an empty standalone database
    When I complete setup and create the first administrator
    Then the bundled API starts without Python or Node installed separately

  Scenario: Repeated initialization
    Given the first administrator already exists
    When I repeat initial setup on that database
    Then the service rejects a second bootstrap account
```

### US-22

**Check drug interactions** · Planned · [UC-07](use-cases.md#uc-07)

As a pharmacist, I want to see reviewed interaction warnings so that I can review a flagged combination before checkout.

```gherkin
Feature: Check drug interactions
  Scenario: Check drug interactions
    Given a clinically reviewed data source identifies a flagged pair
    When the second item is added
    Then a warning requires acknowledgment before checkout

  Scenario: Clinical service unavailable
    Given a cashier requests a clinical check
    When the data source is unavailable
    Then the interface reports that checking is unavailable
```

### US-23

**Review alternatives** · Implemented · [UC-29](use-cases.md#uc-29)

As a pharmacist, I want to compare recorded composition matches so that I can review available products when one is unavailable.

```gherkin
Feature: Review alternatives
  Scenario: Review alternatives
    Given a product has a complete composition key
    When I request alternatives
    Then eligible counter products share that key and exclude recorded strength or form conflicts

  Scenario: Incomplete composition
    Given an operator requests alternative products
    When the source has no recorded composition
    Then an explanation appears and no substitute is inferred
```

### US-24

**Send an e-receipt** · Planned · [UC-31](use-cases.md#uc-31)

As a cashier, I want to send a controlled invoice link so that the customer can retrieve a digital copy.

```gherkin
Feature: Send an e-receipt
  Scenario: Send an e-receipt
    Given a completed sale has an authorized destination
    When I select WhatsApp or SMS delivery
    Then the customer receives a link limited to that invoice

  Scenario: Delivery failure
    Given a saved receipt has been submitted for delivery
    When delivery fails
    Then the sale remains saved and the cashier sees the failure
```

### US-25

**Review handovers** · Implemented · [UC-09](use-cases.md#uc-09) · [UC-25](use-cases.md#uc-25)

As a treasury operator, I want to compare expected and counted cash so that I can investigate a difference.

```gherkin
Feature: Review handovers
  Scenario: Review handovers
    Given a drawer opens with EGP 20 and records one EGP 5 cash sale
    When the cashier closes with EGP 24
    Then the expected amount is 25 and the variance is minus 1

  Scenario: Duplicate review
    Given a closed shift already has a handover note
    When I review a previously reviewed handover
    Then the API rejects the duplicate with 409
```

### US-26

**Draft a purchase order** · Verified locally · [UC-24](use-cases.md#uc-24)

As a buyer, I want to edit and export replenishment suggestions so that I can order shortages from a supplier.

```gherkin
Feature: Draft a purchase order
  Scenario: Draft a purchase order
    Given a minimum of nine and six valid whole packs across counter and warehouses
    When I generate a draft
    Then three packs are suggested and I can edit the quantity before CSV export or invoice transfer

  Scenario: Empty purchase draft
    Given a generated draft contains suggested quantities
    When I set every quantity to zero
    Then export is refused and stock remains unchanged
```

### US-27

**Change appearance** · Implemented · [UC-28](use-cases.md#uc-28)

As an operator, I want to switch between light and dark themes so that I can use a comfortable display.

```gherkin
Feature: Change appearance
  Scenario: Change appearance
    Given I open the appearance settings
    When I select a theme and save
    Then the preview applies immediately and the choice survives reopening

  Scenario: Discard changes
    Given an existing theme is saved on this device
    When I undo an unsaved change
    Then the last saved preferences return
```

### US-28

**Receive and return stock** · Implemented · [UC-18](use-cases.md#uc-18) · [UC-19](use-cases.md#uc-19) · [UC-17](use-cases.md#uc-17)

As a buyer, I want to receive lot-based purchases and return eligible items so that reserve balances match supplier invoices.

```gherkin
Feature: Receive and return stock
  Scenario: Receive and return stock
    Given a supplier, warehouse and unexpired batch exist
    When I confirm a purchase then transfer some whole packs
    Then the invoice creates reserve stock and the transfer reduces that balance as it adds the same packs to the counter

  Scenario: Duplicate supplier invoice
    Given a purchase has already been posted for this supplier
    When I repeat the supplier invoice reference
    Then the API returns 409 and stock is unchanged
```

### US-29

**Count physical stock** · Implemented · [UC-20](use-cases.md#uc-20)

As a stock editor, I want to record opening or counted quantities so that recorded balances match the shelves.

```gherkin
Feature: Count physical stock
  Scenario: Count physical stock
    Given an expected counter balance is current
    When I submit whole packs and loose units
    Then a stocktake records the before and counted balances without a purchase

  Scenario: Concurrent adjustment
    Given another operator can update stock during a count
    When the balance changed during counting
    Then the API returns 409 and asks for a recount
```

### US-30

**Collect customer credit** · Implemented · [UC-21](use-cases.md#uc-21)

As a cashier, I want to take a partial payment on an account invoice so that the remaining debt is traceable.

```gherkin
Feature: Collect customer credit
  Scenario: Collect customer credit
    Given a selected customer buys EGP 100 on credit with EGP 30 paid
    When I later collect EGP 20 against that invoice
    Then the balance due becomes EGP 50

  Scenario: Payment retry
    Given the EGP 20 collection was accepted and EGP 50 remains due
    When I retry the identical payment reference and payload
    Then the balance stays at EGP 50
```

### US-31

**Activate and recover** · Implemented · [UC-15](use-cases.md#uc-15) · [UC-22](use-cases.md#uc-22)

As an owner, I want to activate the device and maintain a local recovery copy so that the pharmacy can recover its records.

```gherkin
Feature: Activate and recover
  Scenario: Activate and recover
    Given a licensed host or standalone PC has an offline folder
    When I run an offline-only backup
    Then the latest SQLite copy can be opened in an isolated recovery test

  Scenario: License rejected
    Given a packaged workstation is starting
    When a device license fails validation
    Then packaged startup requires a valid activation
```

### US-32

**Forecast depletion** · Implemented · [UC-23](use-cases.md#uc-23)

As an inventory planner, I want to estimate when counter stock may run out so that I can prioritize replenishment.

```gherkin
Feature: Forecast depletion
  Scenario: Forecast depletion
    Given a stocked item has sufficient sales history
    When I open the forecast
    Then the calculation uses equivalent packs and subtracts restocked returns over up to 56 completed days

  Scenario: Insufficient history
    Given a stocked product appears in the forecast
    When history spans fewer than 14 days or fewer than three selling days
    Then the result reports insufficient history for stocked items
```

### US-33

**Print operating reports** · Implemented · [UC-12](use-cases.md#uc-12) · [UC-25](use-cases.md#uc-25)

As a manager, I want to select and print authorized report sections so that I can review transaction details and balances.

```gherkin
Feature: Print operating reports
  Scenario: Print operating reports
    Given a selected period includes sales and purchases
    When I print the filtered table
    Then the table totals use displayed rows and stock reports show current balances

  Scenario: Restricted report
    Given a user with reports access requests a restricted section
    When my account lacks the section's additional permission
    Then the section is unavailable and the API rejects a restricted request
```

### US-34

**Connect a second counter** · Implemented · [UC-26](use-cases.md#uc-26)

As an administrator, I want to pair a workstation with the main computer so that all counters use the same stock and invoices.

```gherkin
Feature: Connect a second counter
  Scenario: Connect a second counter
    Given a host has enabled sharing on the local network
    When I import its valid .pharmalink file at a connected station
    Then the client reaches the host API and uses the shared records

  Scenario: Host offline
    Given the connected station has a valid pairing
    When the host is unreachable
    Then connection fails without starting a separate pharmacy database
```

### US-35

**Settle supplier balances** · Implemented · [UC-27](use-cases.md#uc-27)

As a purchasing operator, I want to record supplier debt, advances and settlements so that I can reconcile what either party owes.

```gherkin
Feature: Settle supplier balances
  Scenario: Settle supplier balances
    Given a supplier has zero opening balance
    When I post an EGP 1000 purchase with EGP 600 paid and later pay EGP 150
    Then the statement shows EGP 400 then EGP 250 owed

  Scenario: Wrong settlement direction
    Given the pharmacy still owes the supplier EGP 250
    When I attempt to collect instead of paying the remaining debt
    Then the API rejects the direction with 409
```

### US-36

**Customize bilingual receipts** · Implemented · [UC-08](use-cases.md#uc-08) · [UC-28](use-cases.md#uc-28)

As an administrator, I want to share a receipt design and keep station language preferences separate so that different counters can print consistent receipts.

```gherkin
Feature: Customize bilingual receipts
  Scenario: Customize bilingual receipts
    Given a shared header exists and the interface is English
    When I select Arabic for a single sale
    Then the receipt uses Arabic and the next sale starts with the station default

  Scenario: Unauthorized layout edit
    Given the pharmacy has saved a shared receipt layout
    When an operator without admin rights tries to overwrite the layout
    Then the server returns 403
```

### US-37

**Post safe movements** · Implemented · [UC-25](use-cases.md#uc-25)

As a treasury operator, I want to record cash receipts and expenses with reasons so that I can explain changes to the safe.

```gherkin
Feature: Post safe movements
  Scenario: Post safe movements
    Given the safe starts at EGP 100
    When I record EGP 25 cash in and EGP 10 cash out
    Then the closing balance becomes EGP 115 without changing the drawer

  Scenario: Duplicate movement
    Given a cash movement has already been posted
    When I repeat the same cash movement request ID
    Then the API returns 409 without posting a second entry
```

### US-38

**Back up directly to Drive** · Implemented · [UC-22](use-cases.md#uc-22)

As an owner, I want to keep encrypted local and Google Drive copies so that I can recover after workstation loss.

```gherkin
Feature: Back up directly to Drive
  Scenario: Back up directly to Drive
    Given the main PC has a configured recovery password, folder and Drive authorization
    When a due backup succeeds
    Then an encrypted emergency copy remains locally and the upload is verified by size and checksum

  Scenario: Unusable recovery file
    Given an operator selects an encrypted backup for recovery
    When the recovery password is wrong or the encrypted file is damaged
    Then recovery fails without replacing the working database
```
