# Project discussion guide

Use an isolated database. Begin with the [five-step sale](../../README.md#try-a-sale), then follow the same invoice through stock, account and treasury records. Each presenter should be able to identify the relevant file and explain one failure case.

| Question | Demonstration and reasoning |
| --- | --- |
| Why separate warehouse stock and counter stock? | Receive ten packs into a warehouse. Transfer two. Eight remain in reserve. Only the two at the counter can be sold. A transfer changes location without creating supplier debt. |
| How can one pack support three selling units? | A pack with two strips of ten represents twenty pieces. Selling one strip and one piece leaves nine. Show the conversion in [package units](../../src/backend/app/services/package_units.py). |
| What if two cashiers sell the last box? | Walk through the transaction in [SaleRepository](../../src/backend/app/repositories/sale_repository.py). The write checks stock again. Explain why an earlier search result is insufficient. |
| Why can an invoice total differ from cash received? | Show the EGP 100 sale with 30 paid. Show the remaining 70 in Customers, collect 20, then verify 50 is still owed. |
| What if the receipt printer fails? | Reprint the committed invoice and verify the stock did not decrease twice. |
| What if the customer returns an unpaid item? | Review the original invoice and prior return quantities. Show how a return reduces debt before any cash refund. |
| What is a shift? | Start with 20, receive 50 for a 42 sale and give 8 change. The expected drawer contains 62. Count 60 to demonstrate a variance of minus 2. |
| Why can the installer verify a license offline? | Explain the [publisher and verifier roles](../../README.md#how-the-key-generator-works). Show the verification call and product/device checks. Keep all private material off screen. |
| What is the difference between pairing and Drive? | Two counters share the host's live database. An encrypted snapshot supports later recovery. A disconnected host prevents new shared sales. |
| What remains unverified? | Read the [acceptance checklist](../FINAL-REPORT.md#manual-acceptance-checklist) and distinguish software tests, real hardware trials and stakeholder acceptance. |

## Evidence to have open

[UML gallery](../diagrams/README.md) · [Schema](../diagrams/database.md) · [API](../api.md) · [Traceability](../traceability.md) · [Windows CI](https://github.com/AhmedELRomy8/PharmaSys/actions/runs/50877899996) · [Release](https://github.com/AhmedELRomy8/PharmaSys/releases/tag/v0.2.9)
