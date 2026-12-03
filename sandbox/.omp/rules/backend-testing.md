---
description: Backend testing — API/service/batch test standards, 100% coverage gate
globs:
      - backend/tests/**/*.py
      - backend/pyproject.toml
      - backend/app/batch/*.py
alwaysApply: false
---

# Backend Testing

## Purpose

Every backend behavior — API endpoints, service layer, batch jobs — must be
covered by tests, and the suite must hold **100% line coverage** of `app/`.
The coverage gate is enforced by `make test` (`--cov-fail-under=100`).

## Coverage Gate

- `backend/pyproject.toml` sets `addopts = "--cov=app --cov-report=term-missing --cov-fail-under=100"`
- `make test` fails when total coverage < 100%
- Excluded from coverage (no testable logic):
  - `app/main.py` — FastAPI entry point
  - `app/core/database.py` — engine construction
  - `if __name__ == "__main__":` blocks — `# pragma: no cover`
- A new module must reach 100% before `make verify` passes

## Test Folder Structure

Tests are organized by layer, mirroring what they exercise. Repository and
service tests are split **per source module**:

```
backend/tests/
├── conftest.py              # shared fixtures (client, auth_headers, engine, factory)
├── api/                     # HTTP API tests (routers)
│   ├── test_<domain>.py     # one per CRUD domain — 10 standard cases
│   └── test_auth.py         # auth standard (login, /auth/me, 401 paths)
├── batch/                   # batch job tests
│   └── test_<job_code>.py   # mirrors app/batch/<job_code>.py (e.g. test_sync_library_ledger_title.py)
├── repositories/            # repository unit tests — one file per source module
│   └── test_batch.py  test_user.py
├── services/                # service unit tests — one file per source module
│   ├── test_batch.py  test_user.py
│   └── integration/         # multi-file domain — mirrors app/services/integration/
└── core/                    # core unit tests
    ├── test_exceptions.py   # domain exceptions + handler registration
    ├── test_security.py     # password hashing + JWT
    └── test_settings.py     # Settings model defaults/validation
```

| Folder | Covers | File naming |
|---|---|---|
| `tests/api/` | HTTP endpoints via TestClient | `test_<domain>.py`, `test_auth.py` |
| `tests/batch/` | `app/batch/*` jobs against in-memory engine | `test_<module>.py` (mirrors source module) |
| `tests/repositories/` | repositories directly | `test_<module>.py` (mirrors `app/repositories/`) |
| `tests/services/` | services directly (success + domain exceptions) | `test_<module>.py` (mirrors `app/services/`) |
| `tests/core/` | core modules (exceptions/security/settings) | `test_<module>.py` (mirrors `app/core/`) |

The file name is the module's own name — `services/batch/schedule.py` is
tested by `tests/services/batch/test_schedule.py`, not by a descriptive
name such as `test_batch_schedule_service.py`. A module split across
files keeps the prefix: `test_<module>_<aspect>.py` (`test_operation_walk.py`).
`check-backend-tests` flags a repository/service test file that names no module
in its folder, even before the domain has a router.

Each subdirectory has an `__init__.py` — pytest needs unique module basenames
across directories (`test_batch.py` exists in api/, repositories/, services/).
A new test folder gets its `__init__.py` with its first test file; `check-backend-tests`
flags a folder without one. When pytest reports `import file mismatch`, the missing
`__init__.py` is the fix — the test file keeps the name its module gives it.

## API Test Standard (`tests/api/test_<domain>.py`)

Every CRUD domain test file follows the same pattern:

1. **Create** — `POST /<domain>/` → 201, body has `id`
2. **List** — `GET /<domain>/` → 200, contains created names
3. **Get** — `GET /<domain>/{id}` → 200
4. **Get 404** — `GET /<domain>/00000000-0000-0000-0000-000000000000` → 404
5. **Update** — `PATCH /<domain>/{id}` → 200, field changed (verb follows the update schema — rule://backend-api-http)
6. **Update 404** — `PATCH /<domain>/00000000-...` → 404
7. **Delete** — `DELETE /<domain>/{id}` → 200 `{"ok": true}`, then GET → 404
8. **Delete 404** — `DELETE /<domain>/00000000-...` → 404
9. **Create 422** — `POST /<domain>/` with a missing required field → 422
10. **Unauthorized** — `GET /<domain>/` without a token → 401

Fixtures: `client` (in-memory SQLite) + `auth_headers` (Bearer token).

**The ten cases are the one-table standard.** A domain that owns several model
files is not a one-resource CRUD API, so the ten test-name patterns and the
per-table repository test file do not describe it — its behavioral contract
does. Which standard applies is decided structurally, by how many model files
the domain owns (`aggregateDomains()` in `lib/backend-domain-structure.ts`),
never by a domain name in a hook.

`integration` is the current multi-file domain: its API, service, and core
tests are governed by `backend-integration-configuration.md` and validated by
`check-backend-integration-configuration.ts`.

## Auth Test Standard (`tests/api/test_auth.py`)

- login success → 200 + `access_token`
- login wrong password → 401
- login unknown user → 401
- `/auth/me` with valid token → 200
- `/auth/me` without token → 401
- `/auth/me` with invalid JWT → 401
- `/auth/me` with valid JWT but missing user → 401
- `/auth/me` with non-UUID subject → 401 (ValueError path)

## Batch Job Test Standard (`tests/batch/test_<module>.py`)

- One file per source module: `app/batch/purge_expired_refreshes.py` →
  `tests/batch/test_purge_expired_refreshes.py` (the job code names all three)
- Swap `app.batch.<name>.engine` for an in-memory engine (fixture)
- Seed rows, backdate `created_at` via `__table__.update()`
- Assert the job's count/status return
- Cover the `except NotFoundError` skip path (monkeypatch `delete_batch`)

## Repository Test Standard (`tests/repositories/test_<module>.py`)

One file per source module in `app/repositories/` — CRUD +
domain-specific lookups (`get_by_username`/`get_by_email` for user). Uses the
shared `engine`/`factory` fixtures from conftest.

The CRUD test runs the five operations in one sequence and ends on the two
misses the service turns into 404: an update of an id that is not there
answers `None` (sent with `updated_by` alone - every other field of the
update schema is optional), and a second delete answers `False`.

**Own order.** A list's own order is the default it hands `ordered(...)` - what
the caller gets when it names no sort. When that default chooses which rows
lead, the repository test asserts it: seed two rows on either side of the
choice, call the list without `sort`, and assert which row comes back first.
Two defaults choose: a descending term (`created_at.desc()` - newest first),
and a boolean column - the database sorts false before true, so the bare column
or `.asc()` leads with the rows where the flag is false, and `.desc()` leads
with the rows where it is true. The expected order is read from the
requirement, never from the query: a test written from the query passes
whichever way the query points. So compare first - put the requirement's
sentence next to what the query returns - and when they disagree, the query is
what changes; the test then asserts the order the requirement states. A
requirement that states no order for the list leaves the query as it is, and
the test asserts the order it has.

The assertion pins positions: `rows[0]` (or a slice), a row taken from the
result (`first = rows[0]`), or the whole result compared with a list of two or
more (`[row.id for row in rows] == [first.id, second.id]`). A count, a set, or
a `sorted(...)` copy says nothing about order, and neither does the position
of a result that holds one row - a filtered call that returns a single row
asserts the filter. A term further down the default
chooses only among rows that tie on the terms before it, so the two seeded rows
tie on those. An order built in a private method is asserted through the public
method that calls it.

Nothing else catches a reversed default. The query runs either way, every
count and membership assertion holds, and coverage is complete. Plain
ascending columns (`code, id`) choose nothing and owe no such test.

## Service Test Standard (`tests/services/test_<module>.py`)

One file per source module in `app/services/`. Every public method of the
service class must be called directly — HTTP tests alone cannot cover
service-layer contracts (NotFoundError raising, transaction boundaries,
ConflictError on duplicates, AuthenticationError on bad credentials).

| Service | Methods to cover |
|---|---|
| `BatchScheduleService` | get, list, create, update, delete |
| `UserService` | get, get_by_username, authenticate, list, create, update, delete |

Each method is tested for:
- **success path** — returns the expected entity/list
- **error path** — raises the domain exception (`NotFoundError`, `ConflictError`,
  `AuthenticationError`) when the precondition fails

Each request step runs in its **own session** (mirroring the router's
`get_session()` lifecycle) — a read autobegins a transaction, and the next
write's `session.begin()` would collide on the same session.

The CRUD case of a service test shows the three things a copied domain gets
wrong while its own test stays green (measured: domains whose own tests
passed still shipped a default left off, a response field left off, or an
update that blanked what it was not sent — a different cause almost every
time, so no single check names them):

- **create with only the required fields**, and assert a default the request
  did not send — a default declared on the request but not on the column, or
  the reverse, shows here and nowhere else
- **read through the response conversion** (`to_read`, `to_read_list`) in a
  fresh session — a column the read response forgot or typed differently
  fails in the conversion, not in the service
- **update one field**, and assert that another still holds what it held and
  that `updated_by` is the actor — an update that writes the unsent fields as
  `None` passes any test that reads back only the field it sent

A ledger's service test (`tests/services/<domain>/test_ledger_<table>.py`)
shows what a pass does instead: a second pass is the ledger, a row the feed
stopped sending is dropped — refused under the floor until the caller passes
`floor=0`, and an empty pass refused at any floor — and a keyless record is
skipped. Records are written in the canonical keys the operation's fields map
to, the ones `from_record` reads; a record in the wire's keys stages nothing
and the pass is refused as empty.

Machine-checked by `check-backend-tests.ts` (check 8 — every service module
has a test file and every **public** method is referenced there). A `_`-prefixed
helper is exempt: it is not the service's surface, its contract belongs to the
public method that calls it, and the 100% coverage gate already proves its lines
run. Requiring its name in a test would pin the implementation detail the prefix
exists to hide.

## Core Test Standard (`tests/core/`)

Every module in `app/core/` must have a matching `tests/core/test_<module>.py`
— core logic (exception handlers, JWT, settings) is infrastructure that HTTP
tests exercise only indirectly:

| Module | Test file | Covers |
|---|---|---|
| `exceptions.py` | `test_exceptions.py` | exception attributes, `setup_exception_handler` 404/409/401 |
| `security.py` | `test_security.py` | password hash roundtrip/salt, JWT encode/decode/expiry/tamper |
| `settings.py` | `test_settings.py` | defaults, overrides, required fields, extra ignored |

Machine-checked by `check-backend-tests.ts` (check 9 — every core module has
a test file).

## Conftest Contract

`tests/conftest.py`:

- `settings.env = "test"` — disables the scheduler
- `client` fixture swaps `app.dependencies.core.async_session_factory` to an
  in-memory SQLite engine — the **real** `get_session()` dependency runs
  (request lifecycle exercised, no dependency override)
- `auth_headers` fixture creates a user + logs in, returns Bearer headers
- Every model imported (`from app.models.<name> import <Name>`) so
  `Base.metadata.create_all()` builds all tables
- `isolate_settings_environment` — an **autouse** fixture that deletes every
  `Settings` field name from `os.environ` (upper and lower case), derived from
  `Settings.model_fields`

**Why hermetic environment matters.** `Settings(_env_file=None, …)` bypasses the
`.env` file but not the process environment: pydantic-settings reads `os.environ`
first. A shell or CI job that exported the root `.env` (`REDIS_URL`,
`ITEMS_PER_USER`, …) changed what the settings tests observed — the same commit
was green in one terminal and red in another, which was measured, not imagined.
Deriving the names from the model means a new field cannot reintroduce the leak.

## Never Do These

- Ship a new module without 100% coverage — `make test` fails
- Write a docstring that only rearranges the test's own name
- Leave a test module or test function without a docstring
- Use `# pragma: no cover` on logic — only on `__main__` entry points
- Test with a dependency override instead of the real `get_session()`
- Skip the 404/401 error paths — they are part of the contract
- Leave `find_expired`/`get_by_username` untested because "HTTP doesn't call them"
- Assert on settings defaults without the autouse env-isolation fixture — the
  process environment decides the result, not the code
- Assert the position of rows a query returned without an `ORDER BY` the test
  controls — primary keys are `uuid4`, so creation order is not row order and
  the test passes or fails by chance (a self-written list test went red only in
  the grading run, twice). Order by a column the test sets, or compare as sets
- Fit an assertion to a library's internals (a compiled graph's nodes, a
  closure, a middleware attribute) or to the subject's source text — neither is
  the contract, and a library's compiled object does not give back what our
  code handed it. Assert at our own call: drive the code through its test
  double and read what the double was offered, or wrap the name the module
  under test calls (`monkeypatch.setattr(<module>, "<name>", ...)` with a
  function that records its arguments and calls the real one) and assert on
  what was recorded. `early-checks` says so on the third look inside an
  installed package, and every twelfth after
- Add a router endpoint without a test hitting that path — `check-backend-tests`
  flags any `@router.<method>` without a matching path reference in the api test
- Add a batch job function without a test in `tests/batch/test_<module>.py` — the
  scheduler is disabled under `settings.env == "test"`, so an untested job
  fails silently in production
- Add a service method without a test in its `tests/services/test_<module>.py` —
  `check-backend-tests` flags any public service method not referenced there
- Add a repository/service module without `tests/<layer>/test_<module>.py` —
  the per-module split is part of the standard
- Add a core module without `tests/core/test_<module>.py` — core logic is
  infrastructure that HTTP tests exercise only indirectly
- Put an API test in `tests/repositories/` or a unit test in `tests/api/` — the
  folder structure is part of the standard

## Docstrings

A test names a contract; the docstring says **why that contract exists** - what
breaks without it, or which failure mode it closes. The name already says what
is exercised, so a docstring that rearranges the name is noise.

- **Module docstring, always** - one line naming the surface under test.
- **Function docstring, always** - the reason the case is a contract. When the
  test is one of several around the same behaviour, say what *this* one adds
  (the wrong direction, the second cutoff, the duplicate delete).
- **Never restate the name** - `"""Test create user."""` on `test_create_user`
  adds nothing. `check-backend-tests` fails when a summary contains no word
  beyond the function name and filler.
- **A test-local closure is private** - a handler defined inside a test needs no
  docstring of its own; the test's docstring covers it.

Presence is owned by the toolchain (`ruff`'s `pydocstyle` `D` rules in
`pyproject.toml`, selected for `tests/**`), substance by
`check-backend-tests.ts`. Neither can be satisfied by the other.

## Missing-Test Detection (check-backend-tests)

The hook detects missing tests structurally, beyond the coverage gate:

| Check | Detects |
|---|---|
| Folder structure | `tests/api/`, `tests/batch/`, `tests/repositories/`, `tests/services/`, `tests/core/` missing |
| Model → api test file | a domain with no `tests/api/test_<name>.py` |
| 10 standard API cases | an api test file missing create/list/get/update/delete (+404, +422, +401) |
| Status assertions | an api test file with no `status_code == 201/401/404/422` assertion — the standard cases are matched by name, so a case whose assertion is gutted (401 quietly becoming 200) would otherwise still count |
| Router endpoint → test path | an `@router.<method>` with no matching path in the api test |
| Batch job → test | a **public** `async def` in `app/batch/*.py` not referenced by `tests/batch/test_<module>.py` (a `_` helper is covered through the job that calls it) |
| Repository module → test | a module in `app/repositories/*.py` with no `tests/repositories/test_<module>.py` |
| Own order → assertion | a repository list whose default order is descending or leads with a boolean, with no test in `tests/repositories/test_<module>.py` (or a `test_<module>_<aspect>.py` split) asserting the order of the unsorted call (an index, a slice, a row taken from the result, or a comparison against a list of two or more) |
| Service module → test | a module in `app/services/*.py` with no `tests/services/test_<module>.py` |
| Service method → test | a public method in `app/services/*.py` not referenced by its `tests/services/test_<module>.py` |
| Core module → test | a module in `app/core/*.py` with no `tests/core/test_<module>.py` |
| Auth standard | `tests/api/test_auth.py` missing any of the 8 auth cases |
| conftest contract | dependency override instead of real `get_session()` |
