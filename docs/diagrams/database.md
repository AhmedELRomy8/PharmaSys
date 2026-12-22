# PharmaSys database

[Diagram gallery](README.md) · [Data dictionary](#data-dictionary) · [Core models](../../src/backend/app/models.py) · [Operations models](../../src/backend/app/operations_models.py) · [Database initialization](../../src/backend/app/db.py)

The development API and the desktop host use SQLite. These four views cover the **21 mapped tables and 37 foreign keys** in v0.2.9. Repeated boxes refer to the same table. Each relationship is labeled with the column on the referencing table. A circle marks an optional end. Cardinality describes the schema, while checkout and receiving require at least one line in the application.

## Access, shifts and cash

```mermaid
erDiagram
    users ||--o{ shifts : user_id
    shifts ||--o| handover_reviews : shift_id
    users ||--o{ handover_reviews : reviewer_id
    users ||--o{ treasury_entries : user_id
    receipt_layouts {
        string pharmacy_id PK
        json config
    }
    supplier_packs {
        string pharmacy_id PK
        string barcode PK
    }
```

- `users.username` is unique. `legacy_email` preserves older data. Permission overrides replace the role defaults when supplied.
- One user can have one open shift per pharmacy. `handover_reviews.shift_id` is both the primary key and a foreign key. A reviewer can check many handovers.
- A sale and a treasury entry have no `shift_id`. Cash reconciliation uses pharmacy, operator and time. Account payments and returns can reference a shift directly.
- `pharmacy_id` scopes records. There is no mapped pharmacy directory. Receipt configuration and package lookup have their own keys, independent of user accounts and medicine IDs.

## Sales and customer credit

```mermaid
erDiagram
    users ||--o{ sales : cashier_id
    customers ||--o{ customer_opening_payments : customer_id
    users ||--o{ customer_opening_payments : user_id
    shifts |o--o{ customer_opening_payments : shift_id
    customers |o--o{ sales : customer_id
    sales ||--o{ sale_items : sale_id
    medicines |o--o{ sale_items : medicine_id
    sales ||--o{ account_cash : sale_id
    users ||--o{ account_cash : user_id
    shifts |o--o{ account_cash : shift_id
    invoice_returns |o--o| account_cash : return_id
```

The barcode is unique within a pharmacy. An invoice number is unique across sales. A walk-in sale can have no customer link. Credit uses the customer record, `balance_due` and account movements. Each sale item keeps its product description, selling unit, factors, price, cost if known and expiry snapshot. The optional unique `checkout_key` supports retries for customer transactions. The application checks the stored hash and cashier before reusing an invoice.

## Supplier orders and warehouse stock

```mermaid
erDiagram
    suppliers ||--o{ purchases : supplier_id
    warehouses ||--o{ purchases : warehouse_id
    users ||--o{ purchases : user_id
    suppliers ||--o{ supplier_entries : supplier_id
    users ||--o{ supplier_entries : user_id
    purchases |o--o{ supplier_entries : purchase_id
    warehouses |o--o{ purchase_lots : opening_warehouse_id
    purchases |o--o{ purchase_lots : purchase_id
    medicines ||--o{ purchase_lots : medicine_id
    purchase_lots ||--o{ counter_transfers : lot_id
    users ||--o{ counter_transfers : user_id
```

A purchase reference is unique per supplier. A purchased lot reaches its warehouse through the purchase. An opening lot has an `opening_warehouse_id` instead. Transfers reduce `remaining` and increase the counter balance. A medicine can have multiple reserve lots. Its counter balance consists of whole packs plus loose units under one expiry. A supplier entry can record a purchase, an opening balance or a later settlement.

## Returns and physical counts

```mermaid
erDiagram
    sales |o--o{ invoice_returns : sale_id
    purchases |o--o{ invoice_returns : purchase_id
    users ||--o{ invoice_returns : user_id
    shifts |o--o{ invoice_returns : shift_id
    invoice_returns ||--o{ invoice_return_lines : return_id
    sale_items |o--o{ invoice_return_lines : sale_item_id
    purchase_lots |o--o{ invoice_return_lines : lot_id
    users ||--o{ stocktakes : user_id
    medicines ||--o{ stocktakes : medicine_id
    warehouses |o--o{ stocktakes : warehouse_id
    purchase_lots |o--o{ stocktakes : lot_id
```

A return voucher identifies either a sale or a purchase. Its lines reference the original sale item or purchase lot. Individual nullable links allow these two workflows. The application selects the relevant branch. A return can have at most one linked account cash record. The original invoice remains available. A count identifies a medicine and operator, with warehouse and lot information for reserve stock. The recorded before and counted quantities preserve the adjustment.

## Data dictionary

SQLAlchemy column types and nullability are shown below. A key spanning two columns uses both marked PK fields together. The model files define additional constraints, defaults and indexes.

[`users`](#users) · [`shifts`](#shifts) · [`handover_reviews`](#handover_reviews) · [`treasury_entries`](#treasury_entries) · [`receipt_layouts`](#receipt_layouts) · [`supplier_packs`](#supplier_packs)

[`customers`](#customers) · [`customer_opening_payments`](#customer_opening_payments) · [`medicines`](#medicines) · [`sales`](#sales) · [`sale_items`](#sale_items) · [`account_cash`](#account_cash)

[`warehouses`](#warehouses) · [`suppliers`](#suppliers) · [`purchases`](#purchases) · [`supplier_entries`](#supplier_entries) · [`purchase_lots`](#purchase_lots) · [`counter_transfers`](#counter_transfers)

[`invoice_returns`](#invoice_returns) · [`invoice_return_lines`](#invoice_return_lines) · [`stocktakes`](#stocktakes)

### users

| Column | Type | Key or reference | Nullable |
| --- | --- | --- | --- |
| `id` | `INTEGER` | PK | No |
| `pharmacy_id` | `VARCHAR(80)` | — | No |
| `permission_overrides` | `JSON` | — | Yes |
| `legacy_email` | `VARCHAR(255)` | — | Yes |
| `username` | `VARCHAR(255)` | — | No |
| `full_name` | `VARCHAR(160)` | — | No |
| `password_hash` | `VARCHAR(255)` | — | No |
| `role` | `VARCHAR(20)` | — | No |
| `is_active` | `BOOLEAN` | — | No |

### shifts

| Column | Type | Key or reference | Nullable |
| --- | --- | --- | --- |
| `id` | `INTEGER` | PK | No |
| `pharmacy_id` | `VARCHAR(80)` | — | No |
| `user_id` | `INTEGER` | FK → `users.id` | No |
| `started_at` | `DATETIME` | — | No |
| `ended_at` | `DATETIME` | — | Yes |
| `opening_cash` | `NUMERIC(12, 2)` | — | No |
| `closing_cash` | `NUMERIC(12, 2)` | — | Yes |

### handover_reviews

| Column | Type | Key or reference | Nullable |
| --- | --- | --- | --- |
| `shift_id` | `INTEGER` | PK, FK → `shifts.id` | No |
| `reviewer_id` | `INTEGER` | FK → `users.id` | No |
| `note` | `VARCHAR` | — | No |
| `created_at` | `DATETIME` | — | No |

### treasury_entries

| Column | Type | Key or reference | Nullable |
| --- | --- | --- | --- |
| `id` | `INTEGER` | PK | No |
| `request_id` | `VARCHAR` | — | No |
| `pharmacy_id` | `VARCHAR` | — | No |
| `user_id` | `INTEGER` | FK → `users.id` | No |
| `amount` | `NUMERIC(12, 2)` | — | No |
| `reason` | `VARCHAR` | — | No |
| `created_at` | `DATETIME` | — | No |

### receipt_layouts

| Column | Type | Key or reference | Nullable |
| --- | --- | --- | --- |
| `pharmacy_id` | `VARCHAR` | PK | No |
| `config` | `JSON` | — | No |

### supplier_packs

| Column | Type | Key or reference | Nullable |
| --- | --- | --- | --- |
| `pharmacy_id` | `VARCHAR` | PK | No |
| `barcode` | `VARCHAR` | PK | No |
| `name` | `VARCHAR` | — | No |
| `manufacturer` | `VARCHAR` | — | No |

### customers

| Column | Type | Key or reference | Nullable |
| --- | --- | --- | --- |
| `active` | `BOOLEAN` | — | No |
| `id` | `INTEGER` | PK | No |
| `pharmacy_id` | `VARCHAR` | — | No |
| `name` | `VARCHAR(160)` | — | No |
| `phone` | `VARCHAR(40)` | — | No |
| `opening_balance` | `NUMERIC(12, 2)` | — | No |
| `opening_due` | `NUMERIC(12, 2)` | — | No |

### medicines

| Column | Type | Key or reference | Nullable |
| --- | --- | --- | --- |
| `id` | `INTEGER` | PK | No |
| `pharmacy_id` | `VARCHAR(80)` | — | No |
| `barcode` | `VARCHAR(80)` | — | No |
| `name` | `VARCHAR(180)` | — | No |
| `generic_name` | `VARCHAR(180)` | — | No |
| `composition` | `VARCHAR(250)` | — | No |
| `dosage` | `VARCHAR(80)` | — | No |
| `dosage_form` | `VARCHAR(40)` | — | No |
| `package_unit` | `VARCHAR(60)` | — | No |
| `manufacturer` | `VARCHAR(120)` | — | No |
| `unit_price` | `NUMERIC(12, 2)` | — | No |
| `unit_cost` | `NUMERIC(12, 2)` | — | Yes |
| `strips_per_pack` | `INTEGER` | — | No |
| `pieces_per_strip` | `INTEGER` | — | No |
| `loose_units` | `INTEGER` | — | No |
| `stock_quantity` | `INTEGER` | — | No |
| `min_stock` | `INTEGER` | — | No |
| `expiry_date` | `DATE` | — | Yes |
| `is_active` | `BOOLEAN` | — | No |

### sales

| Column | Type | Key or reference | Nullable |
| --- | --- | --- | --- |
| `id` | `INTEGER` | PK | No |
| `pharmacy_id` | `VARCHAR(80)` | — | No |
| `invoice_number` | `VARCHAR(40)` | — | No |
| `cashier_id` | `INTEGER` | FK → `users.id` | No |
| `customer_name` | `VARCHAR(160)` | — | Yes |
| `checkout_key` | `VARCHAR(36)` | — | Yes |
| `checkout_hash` | `VARCHAR(64)` | — | Yes |
| `customer_id` | `INTEGER` | FK → `customers.id` | Yes |
| `balance_due` | `NUMERIC(12, 2)` | — | No |
| `customer_phone` | `VARCHAR(40)` | — | Yes |
| `delivery_address` | `VARCHAR(300)` | — | Yes |
| `delivery_fee` | `NUMERIC(12, 2)` | — | No |
| `payment_method` | `VARCHAR(20)` | — | No |
| `subtotal` | `NUMERIC(12, 2)` | — | No |
| `tax` | `NUMERIC(12, 2)` | — | No |
| `discount` | `NUMERIC(12, 2)` | — | No |
| `total` | `NUMERIC(12, 2)` | — | No |
| `amount_received` | `NUMERIC(12, 2)` | — | No |
| `change_due` | `NUMERIC(12, 2)` | — | No |
| `created_at` | `DATETIME` | — | No |

### sale_items

| Column | Type | Key or reference | Nullable |
| --- | --- | --- | --- |
| `sale_unit` | `VARCHAR(12)` | — | No |
| `unit_label` | `VARCHAR(60)` | — | No |
| `unit_factor` | `INTEGER` | — | No |
| `pack_factor` | `INTEGER` | — | No |
| `sold_expiry` | `DATE` | — | Yes |
| `id` | `INTEGER` | PK | No |
| `sale_id` | `INTEGER` | FK → `sales.id` | No |
| `medicine_id` | `INTEGER` | FK → `medicines.id` | Yes |
| `medicine_name` | `VARCHAR(180)` | — | No |
| `barcode` | `VARCHAR(80)` | — | No |
| `unit_price` | `NUMERIC(12, 2)` | — | No |
| `unit_cost` | `NUMERIC(12, 2)` | — | Yes |
| `quantity` | `INTEGER` | — | No |
| `line_total` | `NUMERIC(12, 2)` | — | No |

### customer_opening_payments

| Column | Type | Key or reference | Nullable |
| --- | --- | --- | --- |
| `id` | `INTEGER` | PK | No |
| `pharmacy_id` | `VARCHAR` | — | No |
| `customer_id` | `INTEGER` | FK → `customers.id` | No |
| `user_id` | `INTEGER` | FK → `users.id` | No |
| `shift_id` | `INTEGER` | FK → `shifts.id` | Yes |
| `request_id` | `VARCHAR(36)` | — | No |
| `amount` | `NUMERIC(12, 2)` | — | No |
| `created_at` | `DATETIME` | — | No |

### account_cash

| Column | Type | Key or reference | Nullable |
| --- | --- | --- | --- |
| `id` | `INTEGER` | PK | No |
| `pharmacy_id` | `VARCHAR` | — | No |
| `sale_id` | `INTEGER` | FK → `sales.id` | No |
| `user_id` | `INTEGER` | FK → `users.id` | No |
| `shift_id` | `INTEGER` | FK → `shifts.id` | Yes |
| `return_id` | `INTEGER` | FK → `invoice_returns.id` | Yes |
| `request_id` | `VARCHAR(36)` | — | Yes |
| `amount` | `NUMERIC(12, 2)` | — | No |
| `created_at` | `DATETIME` | — | No |

### warehouses

| Column | Type | Key or reference | Nullable |
| --- | --- | --- | --- |
| `active` | `BOOLEAN` | — | No |
| `id` | `INTEGER` | PK | No |
| `pharmacy_id` | `VARCHAR` | — | No |
| `name` | `VARCHAR(100)` | — | No |
| `contact` | `VARCHAR(100)` | — | Yes |
| `address` | `VARCHAR(200)` | — | Yes |

### suppliers

| Column | Type | Key or reference | Nullable |
| --- | --- | --- | --- |
| `active` | `BOOLEAN` | — | No |
| `id` | `INTEGER` | PK | No |
| `pharmacy_id` | `VARCHAR` | — | No |
| `name` | `VARCHAR(100)` | — | No |
| `contact` | `VARCHAR(100)` | — | Yes |
| `address` | `VARCHAR(200)` | — | Yes |

### purchases

| Column | Type | Key or reference | Nullable |
| --- | --- | --- | --- |
| `id` | `INTEGER` | PK | No |
| `pharmacy_id` | `VARCHAR` | — | No |
| `supplier_id` | `INTEGER` | FK → `suppliers.id` | No |
| `warehouse_id` | `INTEGER` | FK → `warehouses.id` | No |
| `user_id` | `INTEGER` | FK → `users.id` | No |
| `reference` | `VARCHAR` | — | No |
| `invoice_date` | `DATE` | — | Yes |
| `paid` | `NUMERIC(14, 2)` | — | Yes |
| `prior_balance` | `NUMERIC(18, 2)` | — | Yes |
| `supplier_name` | `VARCHAR(100)` | — | Yes |
| `supplier_contact` | `VARCHAR(100)` | — | Yes |
| `warehouse_name` | `VARCHAR(100)` | — | Yes |
| `method` | `VARCHAR` | — | No |
| `total` | `NUMERIC(14, 2)` | — | No |
| `created_at` | `DATETIME` | — | No |

### supplier_entries

| Column | Type | Key or reference | Nullable |
| --- | --- | --- | --- |
| `id` | `INTEGER` | PK | No |
| `pharmacy_id` | `VARCHAR` | — | No |
| `supplier_id` | `INTEGER` | FK → `suppliers.id` | No |
| `user_id` | `INTEGER` | FK → `users.id` | No |
| `purchase_id` | `INTEGER` | FK → `purchases.id` | Yes |
| `request_id` | `VARCHAR(36)` | — | Yes |
| `kind` | `VARCHAR(16)` | — | No |
| `method` | `VARCHAR(16)` | — | No |
| `reference` | `VARCHAR(160)` | — | No |
| `return_total` | `NUMERIC(14, 2)` | — | Yes |
| `change` | `NUMERIC(14, 2)` | — | No |
| `created_at` | `DATETIME` | — | No |

### purchase_lots

| Column | Type | Key or reference | Nullable |
| --- | --- | --- | --- |
| `id` | `INTEGER` | PK | No |
| `opening_warehouse_id` | `INTEGER` | FK → `warehouses.id` | Yes |
| `purchase_id` | `INTEGER` | FK → `purchases.id` | Yes |
| `medicine_id` | `INTEGER` | FK → `medicines.id` | No |
| `invoice_name` | `VARCHAR(500)` | — | Yes |
| `invoice_barcode` | `VARCHAR(120)` | — | Yes |
| `batch` | `VARCHAR` | — | No |
| `expires` | `DATE` | — | No |
| `quantity` | `INTEGER` | — | No |
| `remaining` | `INTEGER` | — | No |
| `cost` | `NUMERIC(12, 2)` | — | Yes |
| `retail_price` | `NUMERIC(12, 2)` | — | Yes |
| `pharmacy_price` | `NUMERIC(12, 2)` | — | Yes |
| `discount_percent` | `NUMERIC(5, 2)` | — | Yes |
| `vat_percent` | `NUMERIC(5, 2)` | — | Yes |
| `vat_amount` | `NUMERIC(12, 2)` | — | Yes |

### counter_transfers

| Column | Type | Key or reference | Nullable |
| --- | --- | --- | --- |
| `id` | `INTEGER` | PK | No |
| `request_id` | `VARCHAR` | — | No |
| `lot_id` | `INTEGER` | FK → `purchase_lots.id` | No |
| `user_id` | `INTEGER` | FK → `users.id` | No |
| `quantity` | `INTEGER` | — | No |
| `created_at` | `DATETIME` | — | No |

### invoice_returns

| Column | Type | Key or reference | Nullable |
| --- | --- | --- | --- |
| `id` | `INTEGER` | PK | No |
| `request_id` | `VARCHAR` | — | No |
| `fingerprint` | `VARCHAR(64)` | — | No |
| `pharmacy_id` | `VARCHAR` | — | No |
| `sale_id` | `INTEGER` | FK → `sales.id` | Yes |
| `purchase_id` | `INTEGER` | FK → `purchases.id` | Yes |
| `user_id` | `INTEGER` | FK → `users.id` | No |
| `shift_id` | `INTEGER` | FK → `shifts.id` | Yes |
| `method` | `VARCHAR` | — | No |
| `total` | `NUMERIC(14, 2)` | — | No |
| `net` | `NUMERIC(14, 2)` | — | No |
| `cost_recovered` | `NUMERIC(14, 2)` | — | Yes |
| `manual_profit_reversal` | `NUMERIC(14, 2)` | — | Yes |
| `reason` | `VARCHAR(200)` | — | No |
| `created_at` | `DATETIME` | — | No |

### invoice_return_lines

| Column | Type | Key or reference | Nullable |
| --- | --- | --- | --- |
| `id` | `INTEGER` | PK | No |
| `return_id` | `INTEGER` | FK → `invoice_returns.id` | No |
| `sale_item_id` | `INTEGER` | FK → `sale_items.id` | Yes |
| `lot_id` | `INTEGER` | FK → `purchase_lots.id` | Yes |
| `quantity` | `INTEGER` | — | No |
| `counter_quantity` | `INTEGER` | — | No |
| `expires` | `DATE` | — | Yes |
| `amount` | `NUMERIC(14, 2)` | — | No |

### stocktakes

| Column | Type | Key or reference | Nullable |
| --- | --- | --- | --- |
| `id` | `INTEGER` | PK | No |
| `request_id` | `VARCHAR` | — | No |
| `fingerprint` | `VARCHAR(64)` | — | No |
| `pharmacy_id` | `VARCHAR` | — | No |
| `user_id` | `INTEGER` | FK → `users.id` | No |
| `medicine_id` | `INTEGER` | FK → `medicines.id` | No |
| `warehouse_id` | `INTEGER` | FK → `warehouses.id` | Yes |
| `lot_id` | `INTEGER` | FK → `purchase_lots.id` | Yes |
| `expires` | `DATE` | — | Yes |
| `before` | `INTEGER` | — | No |
| `loose_before` | `INTEGER` | — | No |
| `loose_counted` | `INTEGER` | — | No |
| `loose_label` | `VARCHAR(40)` | — | No |
| `counted` | `INTEGER` | — | No |
| `note` | `VARCHAR(200)` | — | No |
| `created_at` | `DATETIME` | — | No |

### Opening import marker

[Opening catalog import](../../src/backend/app/repositories/opening_catalog.py) creates `inventory_catalog_imports` directly in SQLite when the catalog is preloaded. Its composite primary key is (`pharmacy_id TEXT`, `revision TEXT`). Both columns are required. This technical table records which revision has been processed for each pharmacy and sits outside the 21 ORM mappings.
