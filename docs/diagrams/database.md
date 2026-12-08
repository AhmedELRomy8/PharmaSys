# PharmaSys database

The desktop and development API share the SQLite schema. Checkout and shifts live in [models.py](../../src/backend/app/models.py). Supplier receiving, reserve stock, cash movements and handover reviews live in [operations_models.py](../../src/backend/app/operations_models.py).

```mermaid
erDiagram
    users ||--o{ sales : records
    users ||--o{ shifts : works
    sales ||--|{ sale_items : contains
    medicines ||--o{ sale_items : supplies
    suppliers ||--o{ purchases : invoices
    warehouses ||--o{ purchases : receives
    users ||--o{ purchases : records
    purchases ||--|{ purchase_lots : contains
    medicines ||--o{ purchase_lots : identifies
    purchase_lots ||--o{ counter_transfers : releases
    users ||--o{ counter_transfers : moves
    users ||--o{ treasury_entries : posts
    shifts ||--o| handover_reviews : closes
    users ||--o{ handover_reviews : reviews
    supplier_packs {
        string pharmacy_id PK
        string barcode PK
        string name
        string manufacturer
    }
    users {
        int id PK
        string pharmacy_id
        string email UK
        string role
        boolean is_active
    }
    medicines {
        int id PK
        string pharmacy_id
        string barcode
        decimal unit_price
        decimal unit_cost
        int stock_quantity
        date expiry_date
        boolean is_active
    }
    sales {
        int id PK
        int cashier_id FK
        string pharmacy_id
        string invoice_number UK
        string payment_method
        decimal total
        datetime created_at
    }
    sale_items {
        int id PK
        int sale_id FK
        int medicine_id FK
        int quantity
        decimal unit_price
        decimal unit_cost
        decimal line_total
    }
    shifts {
        int id PK
        int user_id FK
        string pharmacy_id
        datetime started_at
        datetime ended_at
        decimal opening_cash
        decimal closing_cash
    }
```

- A barcode is unique within a pharmacy. The catalog can discontinue a medicine while keeping the original invoice lines.
- A sale must contain at least one item. The repository writes its header, lines and stock changes in one transaction. Each line snapshots price and cost at checkout. A missing cost stays unknown in profit reports.
- A partial unique index permits one open shift per pharmacy and user. The drawer report matches invoices by pharmacy, cashier and shift times, with cash payments contributing to expected drawer cash.
- The current database stores the pharmacy identifier directly on records. Pharmacy onboarding and a separate tenant directory belong to the planned hosted deployment.
