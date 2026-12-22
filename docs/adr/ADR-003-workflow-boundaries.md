# ADR-003 · Request-scoped workflows and repository queries

**Status** Implemented on the maintenance branch. This decision clarifies [ADR-001](ADR-001-layered-architecture.md) and preserves [ADR-002](ADR-002-technology-stack.md).

## Context

In 53704b9, checkout already had an atomic writer. Other HTTP handlers acquired locks, performed arithmetic and committed records. Some routers depended on aliases in another router. A change to a receipt or customer endpoint could cause imports across unrelated operations. Splitting a workflow into independently committing writes would allow an invoice to survive a failed stock update.

## Decision

Keep FastAPI and the existing SQLAlchemy session lifetime. HTTP dependencies validate identity, permission and input. A route may construct an existing service with a concrete repository. Application code receives validated values and the current operator. It has no dependency on FastAPI. Shared commands live in [commands](../../src/backend/app/commands/). Permission checks specific to a resource or to a selected operation also run inside its workflow.

Use protocol injection for the existing service classes. Use domain-specific query functions for single database adapters. Query functions accept the caller's session and explicit scope. They own SQL, ordering, SQLite write-first locks and database-specific upserts. A request session is the unit of work. Services may stage ORM objects, flush generated IDs, refresh results and finish the transaction. They do not compose SQL expressions.

[posting](../../src/backend/app/services/transactions.py) commits after the final staged write and rolls back errors inside its scope. It maps integrity conflicts to the workflow's existing 409 response. A validation error before entering that scope exits the request and session cleanup discards pending changes. A non-HTTP caller must close or roll back its own failed session. Authentication may already have started the transaction. Opening a second top-level transaction would be incorrect.

[SQLAlchemySaleRepository.create_atomic](../../src/backend/app/repositories/sale_repository.py) remains the single writer for a sale, stock and initial account cash. Its caller checks retry identity and never commits a second time. A helper such as [post_account_cash](../../src/backend/app/repositories/account_cash.py) participates without committing. Independent operations like staff creation retain their existing repository commit.

## Alternatives considered

* A generic CRUD repository would hide conditions such as remaining quantity, expiry and pharmacy scope.
* A second session for each participant could observe stale balances and allow partial commits.
* A store shared across React screens would change draft ownership and require new synchronization behavior.

## Consequences

Services that coordinate ORM objects need a transactional fixture for database integration tests. Value calculations, return selection, pack conversion and payment validation have smaller direct test surfaces. The [boundary test](../../src/backend/tests/test_layer_boundaries.py) checks dependency direction and common query patterns. It supplements review of locks, scope and error handling. The [component diagram](../diagrams/exports/component-architecture.png) shows the process boundaries.
