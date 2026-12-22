# PharmaSys design gallery

[Application walkthrough](../APP-WALKTHROUGH.md) · [Use cases](../use-cases.md) · [Database relationships and dictionary](database.md) · [Architecture decisions](../adr/)

Select an image to open the full-size PNG. Each view links to the editable PlantUML file. The database guide uses four Mermaid views so each relationship appears once.

| View | Source |
| --- | --- |
| [Work by permission](#work-by-permission) | [use-case.puml](source/use-case.puml) |
| [Application components](#application-components) | [component-architecture.puml](source/component-architecture.puml) |
| [Windows deployment](#windows-deployment) | [deployment.puml](source/deployment.puml) |
| [Domain classes](#domain-classes) | [domain-classes.puml](source/domain-classes.puml) |
| [Sign-in and access](#sign-in-and-access) | [sequence-login.puml](source/sequence-login.puml) |
| [Product registration](#product-registration) | [sequence-add-medicine.puml](source/sequence-add-medicine.puml) |
| [Receiving and replenishment](#receiving-and-replenishment) | [activity-purchase.puml](source/activity-purchase.puml) |
| [Checkout transaction](#checkout-transaction) | [sequence-sale.puml](source/sequence-sale.puml) |
| [Cart and invoice lifecycle](#cart-and-invoice-lifecycle) | [state-sale.puml](source/state-sale.puml) |
| [Return and refund](#return-and-refund) | [sequence-return.puml](source/sequence-return.puml) |
| [Backup and recovery](#backup-and-recovery) | [backup-recovery.puml](source/backup-recovery.puml) |

## Work by permission

The actors represent jobs. One account can perform several jobs. Planned cases UC-07, UC-14, UC-30 and UC-31 are described in the [catalog](../use-cases.md).

[![Work by permission](exports/use-case.png)](exports/use-case.png)

## Application components

Follow calls from React through the API. Routers delegate operations to services. Repository modules perform queries and locking, while services coordinate changes in the same request session. See [ADR-003](../adr/ADR-003-workflow-boundaries.md).

[![Application components](exports/component-architecture.png)](exports/component-architecture.png)

## Windows deployment

Compare an independent installation with a main computer and paired counters. A paired counter depends on the host for transactions.

[![Windows deployment](exports/deployment.png)](exports/deployment.png)

## Domain classes

Read the principal objects, snapshots and multiplicities here. The [ER diagrams and dictionary](database.md) include the remaining associations and all mapped columns.

[![Domain classes](exports/domain-classes.png)](exports/domain-classes.png)

## Sign-in and access

Follow credential verification and a later session check. Access to an action is checked again by its endpoint.

[![Sign-in and access](exports/sequence-login.png)](exports/sequence-login.png)

## Product registration

See the optional package lookup, generated barcode, duplicate handling and separate label action.

[![Product registration](exports/sequence-add-medicine.png)](exports/sequence-add-medicine.png)

## Receiving and replenishment

A draft can produce CSV or prefill a purchase. Receiving creates reserve lots. A separate transfer puts packs on the counter.

[![Receiving and replenishment](exports/activity-purchase.png)](exports/activity-purchase.png)

## Checkout transaction

The server rechecks the complete basket. A keyed checkout retry can retrieve an earlier invoice. Printing follows the commit.

[![Checkout transaction](exports/sequence-sale.png)](exports/sequence-sale.png)

## Cart and invoice lifecycle

These are workflow states from selection to returns. The database retains the invoice and stores return vouchers separately.

[![Cart and invoice lifecycle](exports/state-sale.png)](exports/state-sale.png)

## Return and refund

Compare the preview with confirmation and follow customer credit adjustments or supplier stock movements.

[![Return and refund](exports/sequence-return.png)](exports/sequence-return.png)

## Backup and recovery

Identify the source computer, local or encrypted backup and recovery checks. Follow the [deployment guide](../DEPLOYMENT.md) before restoring.

[![Backup and recovery](exports/backup-recovery.png)](exports/backup-recovery.png)

## Regenerate the UML images

Use Java, Graphviz and a local PlantUML JAR. The checked-in PNGs were rendered with PlantUML 1.2025.4. From the repository root in PowerShell, set `$jar` to the actual JAR path. Running this command replaces the diagram exports.

```powershell
$jar = 'C:\tools\plantuml.jar'
$outDir = (Resolve-Path 'docs/diagrams/exports').Path
$files = Get-ChildItem -Path 'docs/diagrams/source' -Filter '*.puml' | ForEach-Object { $_.FullName }
java '-Djava.awt.headless=true' -jar $jar -charset UTF-8 -failfast2 -tpng -o $outDir $files
if ($LASTEXITCODE) { throw 'PlantUML rendering failed' }
```

Keep source and PNG basenames identical. Update [database.md](database.md) directly when schema changes affect the Mermaid views or field dictionary.
