# Use cases · PharmaSys

The actors are the people who perform each task. Permissions determine which tasks a signed-in user can perform. The [use-case diagram](diagrams/exports/use-case.png) groups the delivered tasks by workspace. The [traceability matrix](traceability.md) links each requirement to code and verification.

## UC-03 at the counter

**Goal** · Complete a sale and give the customer an itemized receipt. The primary actor is an operator with POS access. A customer account is required for credit. An administrator can apply a fixed discount.

**Starting conditions** · The operator has signed in and can reach the API. A keyboard or scanner is sufficient. An open shift determines where cash is recorded. A printer is optional.

1. Search by name or submit a barcode (UC-02). Select a selling unit for a divisible pack.
2. The interface checks expiry and the remaining balance across all cart lines (UC-04). Repeating the same product and unit increases that line.
3. Optionally select an account or enter walk-in details. The cart shows the subtotal, administrator discount (UC-06), configured tax and amount due.
4. Keep the walk-in account or pick a customer. Enter the amount received in the payment panel. Press F10 to submit. An in-store account can carry any shortfall.
5. Confirm. The API verifies the customer, prices, pack factors, expiry, quantities and tender. It saves the invoice, line snapshots, stock changes and any initial credit collection in one transaction (UC-05).
6. The client receives the saved invoice, clears the cart and opens the receipt. It prints automatically if enabled or on request (UC-08).

**Result** · The sale has an invoice number. Reports use the saved values. A cash sale goes to the operator’s active drawer or directly to the safe outside a shift. A card transaction is recorded separately. An account sale carries the outstanding balance.

| Alternative | Expected result |
| --- | --- |
| Multiple matches or unknown barcode | Choose a result or retry the search. No arbitrary product is added. |
| Expired or depleted item | Leave it out of the cart. Offer matching inventory for review where available (UC-29). |
| Cash shortfall | Keep cash confirmation disabled. A direct underpayment request returns 422. Pick a registered account to defer payment in store. |
| Price or pack changed | Reject stale expectations with 409. Select the product again. |
| Stock changes during save | Roll back all stock updates and invoice writes. The cart remains available for correction. |
| Connection lost after submitting | Check the original invoice before repeating a walk-in sale. Matching account checkouts can reuse a checkout key. |
| Printer fails after commit | Keep the saved invoice. Retry printing without submitting another sale. |
| Customer returns later | Preview a new voucher against the original lines (UC-17). An already closed shift remains closed. |

[Sale sequence](diagrams/exports/sequence-sale.png) · [Checkout states](diagrams/exports/state-sale.png) · [Return sequence](diagrams/exports/sequence-return.png)

## Receiving and replenishment

**UC-18 and UC-19** · An operator with purchasing access chooses an active supplier and warehouse. The optional draft (UC-24) suggests whole-pack shortfalls. The operator enters the supplier reference, invoice date, quantities, pharmacy price or discount, per-pack VAT, retail price, expiry month and actual payment.

Confirming the purchase creates the invoice, supplier entry and reserve lots together. A repeated supplier reference is rejected. Moving stock to the counter is a separate transaction. The system rejects expired lots, over-transfers and conflicting counter expiries. The original reserve balance remains available if a transfer fails. See [purchase activity](diagrams/exports/activity-purchase.png).

## Returns and balances

**UC-17** · The operator needs POS and customer-return access, or purchasing and supplier-return access. Select the original invoice and remaining quantities. Preview the total before confirmation. For a sale, identify stock actually returned to the counter. For a supplier return, identify eligible warehouse and matching counter quantities.

The system checks the amounts again and records a voucher and its lines. A credit return first reduces the original invoice debt and refunds excess cash. A supplier return can reduce the supplier account or record cash or card reimbursement. Repeating a matching request ID returns the existing voucher. Changed details with the same ID are rejected.

## Catalog and reverse lookup

Each ID below has a stable link. UC-07, UC-14, UC-30 and UC-31 describe proposed workflows. UC-14 belongs only to the original hosted design. UC-32 has partial hardware coverage.

### UC-01

**Sign in and check access** · [US-01](requirements.md#us-01) · [US-02](requirements.md#us-02)

Enter credentials, reload the current account and choose the first permitted workspace.

### UC-02

**Find a product** · [US-06](requirements.md#us-06) · [US-07](requirements.md#us-07)

Use the active catalog, barcode, supplier lookup or reference search in the appropriate screen.

### UC-03

**Complete a sale** · [US-07](requirements.md#us-07) · [US-08](requirements.md#us-08) · [US-09](requirements.md#us-09) · [US-10](requirements.md#us-10)

Build a local cart, collect payment or record credit and display the saved invoice.

### UC-04

**Validate availability** · [US-07](requirements.md#us-07) · [US-10](requirements.md#us-10)

Check activity, price, units, expiry and the total quantity across lines.

### UC-05

**Save sale and reduce stock** · [US-10](requirements.md#us-10)

Recheck the balances and commit all lines with their stock changes.

### UC-06

**Apply an admin discount** · [US-08](requirements.md#us-08)

Deduct an EGP amount before configured tax.

### UC-07

**Interaction warning** · [US-22](requirements.md#us-22)

Planned clinical review and acknowledgment flow.

### UC-08

**Print receipts and labels** · [US-10](requirements.md#us-10) · [US-19](requirements.md#us-19) · [US-36](requirements.md#us-36)

Preview a receipt or generate Code 128 product labels on a sheet or roll.

### UC-09

**Work a shift** · [US-11](requirements.md#us-11) · [US-14](requirements.md#us-14) · [US-25](requirements.md#us-25)

Start with a float, count and close, inspect elapsed or cumulative time.

### UC-10

**Maintain inventory** · [US-03](requirements.md#us-03) · [US-04](requirements.md#us-04) · [US-05](requirements.md#us-05)

Create, edit, discontinue and restore products with inventory management permission.

### UC-11

**Review inventory alerts** · [US-12](requirements.md#us-12) · [US-16](requirements.md#us-16)

Inspect stock, expiry and low-stock indicators.

### UC-12

**Report on operations** · [US-13](requirements.md#us-13) · [US-33](requirements.md#us-33)

Filter by local dates, print authorized tables or export sales CSV.

### UC-13

**Manage the team** · [US-02](requirements.md#us-02) · [US-15](requirements.md#us-15)

List accounts, change access or disable an account without removing history.

### UC-14

**Manage tenants** · [Hosted proposal](requirements-lab02.md)

Hosted administration was proposed in Lab 02 and remains outside desktop scope.

### UC-15

**Install and initialize** · [US-21](requirements.md#us-21) · [US-31](requirements.md#us-31)

Verify device activation, choose station role and bootstrap an empty database.

### UC-16

**Review today's overview** · [US-16](requirements.md#us-16)

Inspect net revenue, alerts, recent invoices and the top five products.

### UC-17

**Return a sale or purchase** · [US-18](requirements.md#us-18) · [US-28](requirements.md#us-28)

Preview and post a full or partial voucher tied to the original invoice.

### UC-18

**Receive a purchase** · [US-28](requirements.md#us-28)

Choose supplier and warehouse, enter lot details and post the actual amount paid.

### UC-19

**Replenish the counter** · [US-28](requirements.md#us-28)

Move available whole packs while retaining a single counter expiry.

### UC-20

**Count stock** · [US-29](requirements.md#us-29)

Compare counter or warehouse counts against the expected balance and log adjustments.

### UC-21

**Manage customer credit** · [US-09](requirements.md#us-09) · [US-30](requirements.md#us-30)

Capture walk-in details or select an account, collect against an invoice and review balances.

### UC-22

**Back up and recover** · [US-31](requirements.md#us-31) · [US-38](requirements.md#us-38)

Create, verify and recover a local snapshot or an encrypted Drive copy.

### UC-23

**Estimate stock depletion** · [US-32](requirements.md#us-32)

Estimate counter demand from complete trading days and show insufficient history.

### UC-24

**Draft a purchase order** · [US-26](requirements.md#us-26)

Review shortages, edit quantities, export CSV and transfer selected lines to an invoice.

### UC-25

**Reconcile the treasury** · [US-25](requirements.md#us-25) · [US-33](requirements.md#us-33) · [US-37](requirements.md#us-37)

Record safe movements, inspect drawer differences and review a closed handover.

### UC-26

**Pair a workstation** · [US-34](requirements.md#us-34)

Export a connection file on the host and import it on a connected computer.

### UC-27

**Settle a supplier account** · [US-35](requirements.md#us-35)

Post an opening amount, pay a debt or collect a credit and check the statement.

### UC-28

**Configure the workstation** · [US-27](requirements.md#us-27) · [US-36](requirements.md#us-36)

Choose local preferences and, as an administrator, edit the shared receipt template.

### UC-29

**Review available alternatives** · [US-07](requirements.md#us-07) · [US-23](requirements.md#us-23)

Compare the full recorded composition and inspect missing formulation details.

### UC-30

**Scan with a camera** · [US-17](requirements.md#us-17)

Planned alternative to the keyboard scanner.

### UC-31

**Deliver an e-receipt** · [US-24](requirements.md#us-24)

Planned customer-facing receipt delivery.

### UC-32

**Select devices** · [US-19](requirements.md#us-19) · [US-20](requirements.md#us-20)

Choose installed printer queues and use keyboard input. App-wide WebHID pairing is pending.
