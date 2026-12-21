# Desktop interface and workflows

**[Open all 30 views in Figma](https://www.figma.com/design/zAMO1b2xotWo7U5gi6PnCz/PharmaSys?node-id=5-31)** · [Purchase invoice detail](https://www.figma.com/design/zAMO1b2xotWo7U5gi6PnCz/PharmaSys?node-id=5-6157) · [Downloadable SVG files](design/) · [Product guide](../README.md)

This board documents PharmaSys 0.2.9 as delivered. It was prepared from the running English desktop interface using a disposable development database. Each view measures 1440 × 900. The board retains the six rows below as numbered groups. In Figma, select a group and use **Shift + 2** to inspect it. Use **Shift + 1** to return to the entire board.

The Figma release board contains vector outlines for consistent rendering across devices. The standalone SVGs keep text as text. These are design references. The [application demo](../README.md#try-a-sale) demonstrates working keyboard shortcuts, authorization, persistence and printing.

![Registered customer with a partial payment](assets/counter.png)

## Screen index

### Login and checkout

- [01 · Sign in](design/01-login.svg)
- [02 · Open a shift](design/02-shift.svg)
- [03 · Point of sale](design/03-empty.svg)
- [04 · Medicine search](design/04-search.svg)
- [05 · Sale by unit](design/05-pos.svg)

### Delivery, accounts and receipts

- [06 · Delivery checkout](design/06-delivery.svg)
- [07 · Choose a customer](design/07-lookup.svg)
- [08 · Partial payment](design/08-credit.svg)
- [09 · Sales receipt](design/09-receipt.svg)
- [10 · Sales returns](design/10-returns.svg)

### Refunds, customers and reconciliation

- [11 · Credit return review](design/11-return-credit.svg)
- [12 · Customer accounts](design/12-customers.svg)
- [13 · Collect a balance](design/13-collect.svg)
- [14 · Shift reconciliation](design/14-open-shift.svg)
- [15 · Overview](design/15-dashboard.svg)

### Stock and receiving

- [16 · Inventory](design/16-inventory.svg)
- [17 · Purchase invoice](design/17-purchase.svg)
- [18 · Pack configuration](design/18-pack.svg)
- [19 · Purchase receipt](design/19-preview.svg)
- [20 · Purchase history](design/20-register.svg)

### Supplier operations

- [21 · Supplier returns](design/21-stock.svg)
- [22 · Warehouse balances](design/22-suppliers.svg)
- [23 · Suppliers](design/23-warehouses.svg)
- [24 · Warehouses](design/24-reorder.svg)
- [25 · Purchase orders](design/25-vendor-return.svg)

### Review and administration

- [26 · Sales reports](design/26-reports.svg)
- [27 · Treasury](design/27-treasury.svg)
- [28 · Staff and permissions](design/28-staff.svg)
- [29 · Settings](design/29-settings.svg)
- [30 · Search on account](design/30-green.svg)

## What changed since the early design

| Task | Current behavior | Evidence |
| --- | --- | --- |
| Begin work | The signed-in operator may start a shift with opening cash or proceed without opening one. Existing shifts continue. | [Opening prompt](assets/shift.png) · [Reconciliation](assets/open-shift.png) |
| Sell a unit | The cashier selects a line, then switches among valid pack, strip and piece units. Checkout stays inline. | [Sale](design/05-pos.svg) · [Pack configuration](assets/pack.png) |
| Record credit | The picker closes after selection. A green workspace and the customer number mark an account sale. Paid and outstanding amounts are shown separately. | [Picker](assets/lookup.png) · [Account](assets/customers.png) |
| Handle a return | The adjacent returns tab preserves the current sale. Preview shows the cash refund and any reduction to debt. | [Return review](assets/return-credit.png) |
| Receive stock | A table connects retail price, pharmacy price, discount and per-pack tax. Pack configuration belongs to receiving. | [Purchasing](assets/purchasing.png) |
| Reconcile the day | Treasury movements and filtered report tables give separate views of cash and sales. | [Treasury](assets/treasury.png) · [Reports](assets/reports.png) |

The application uses the Cobalt Ice palette, a green registered-customer state and an independent dark theme. English uses the Windows UI font stack. Arabic uses Alexandria and right-to-left layout. The design references here use English. Data and navigation state vary by role, transaction and display size.
