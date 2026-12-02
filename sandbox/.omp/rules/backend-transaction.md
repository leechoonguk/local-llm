---
description: Backend transactions — session.begin() placement rules
globs:
      - backend/app/services/*.py
      - backend/app/repositories/*.py
      - backend/app/routers/*.py
      - backend/app/dependencies/*.py
alwaysApply: false
---

# Backend Transactions

## Rules

1. **`session.begin()` only in service classes** — never in
   routers/repositories/dependencies/batch (checked by `transaction/service-only.yml`,
   scans non-service dirs including `app/batch/`). The rule matches a bare
   `session.begin()`, `self.session.begin()`, **and any aliased holder**
   (`svc.session.begin()`): reaching the transaction through a service handle is
   the same violation.
2. **Within services, only in `create`/`update`/`delete` methods** — never in
   read methods (`get`/`list`/`find_*`) (checked by
   `domain/service-transaction-write-only.yml`)
3. **`async with self.session.begin():`** — auto commit/rollback, never manual
   `session.commit()` (checked by `transaction-manual/manual-commit-forbidden.yml`,
   scans all of `app/` whoever holds the session). A bench subject wrote a
   repository delete followed by `await self.session.commit()` and the two rules
   above let it through — the manual form is now its own violation. `rollback()`
   is matched by nothing: the two detach-after-lookup paths
   (`dependencies/auth.py`, `services/user.py`) call it deliberately, with a comment.
   The other half is checked too (`transaction-manual/write-without-transaction.yml`):
   a `create`/`update`/`delete` that calls a repository mutator (`self.<x>_repository`
   or a short `self.repo`) with no
   `session.begin()` around it commits nothing — the repository only flushes, so
   the row is gone when the request's session closes. A test that opens the
   transaction itself, or reads back in the same session, hides it.
   A write method opens its transaction before it touches the session
   (`transaction-manual/read-before-transaction.yml`): a read autobegins a
   transaction, so a lookup placed above `async with self.session.begin():`
   makes that `begin()` raise `A transaction is already begun on this Session`
   on every call. The existence or uniqueness lookup is the first statement
   inside the block. The same error from a method that opens its transaction
   first means the caller used the session before it — a test gives each call
   its own `async with factory() as session:`, as each request gets its own.
   A failed test names the read it found above the transaction, or the caller
   it came through (`backend/tests/session_notes.py`).

## Why

- Services own the transaction boundary — repositories are stateless
  (they receive the session and operate within the caller's transaction)
- Read methods don't need a transaction — a plain query is fine
- `async with` guarantees rollback on exception (e.g. `NotFoundError`)

## Example

```python
async def create_item(self, data: ItemCreateRequest, created_by: str) -> Item:
    internal = ItemCreateInternal(**data.model_dump(), created_by=created_by)
    async with self.session.begin():
        return await self.item_repository.create(internal)

async def get_item(self, item_id: UUID) -> Item:
    item = await self.item_repository.get(item_id)  # no session.begin()
    if item is None:
        raise NotFoundError(item_id)
    return item
```

## Never Do These

- `session.begin()` in routers/repositories/dependencies
- `session.begin()` in service read methods
- Manual `session.commit()`/`session.rollback()` — use `async with`
