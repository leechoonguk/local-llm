---
name: ledger
description: Adopt a seeded provider operation into a local table as its own nightly sync job - measure the whole feed, build the layers, add the job and its Feed, and prove it with row counts from a live pass. Then, when a table is a function of the ledgers rather than a feed, add it as a derivation of the derive job. Use when the user asks to sync an external feed into a table, add a sync/batch job for a provider operation, extend an existing ledger, or add a table derived from the ledgers.
enforced-by:
  - check-backend-ledger
---

# Provider Feed → Ledger → Derived Table

`integration` ends where this begins: the provider, the operation and its fields
are seeded rows, and one recorded fixture proves the response shape. This skill
is the order the *ledger* work has to happen in — a table, a job whose `FEED`
walks the operation, its schedule row — and the traps that were measured on the
way.

The paths below are written `<provider>`/`<domain>`/`<table>`; the worked
example is the `library` domain fed by the `library-union-portal` provider
(`search-library-title` → `library_ledger_title`, and so on).

The deliverable is **numbers from a live pass**, not a green suite. A suite
scripts the provider; only a real run meets the data.

## Workflow

### 1. Start from configuration that exists

```bash
make db-query q="SELECT o.code, o.method, o.path_template, p.code AS provider
  FROM integration_operation o JOIN integration_provider p ON p.id = o.provider_id"
make db-query q="SELECT f.direction, f.key, f.wire_path, f.value_type, f.required
  FROM integration_field f JOIN integration_operation o ON o.id = f.operation_id
  WHERE o.code = '<operation>' ORDER BY f.direction, f.ordinal"
```

The RESPONSE `key` list is the ledger's column list — one concept, one key, from
the wire through the table. A column the seed does not name is a column the sync
cannot fill. If the operation is not seeded, stop and run the `integration`
skill first: `check-backend-ledger` refuses a job whose `PROVIDER_CODE` or
`Feed` operation no migration inserts. The same check asks the reverse - every
seeded operation that pages must be the `Feed` of some job of its provider - so
a red `make verify` naming an operation is this skill's starting point, and
lists what is missing (`backend-ledger.md`, "An Integration Target Is A Ledger").

**The REQUEST list decides how the feed is walked.** Two paging families exist
here (`paging_family` in `core/integration.py`):

| Family | Inputs | Window |
|---|---|---|
| RANGE | `range_start`, `range_end` | a row interval, `PAGE_SIZE` wide |
| PAGE | `page_no`, `num_of_rows` | a page number, `PAGE_SIZE` rows |

An operation with **no** paging inputs is not a feed: its pass would be one call
per record. That shape was built and deleted once - see rule://backend-ledger,
"One Call Per Record Is Not A Feed" - because 1.09M records at one call each is
25 days against 66 minutes for the same records published in bulk.

The library union portal's three operations are all PAGE. The walk
(`IntegrationOperationService.walk_operation`) reads the family off the seeded
inputs and computes the windows, so a job never names a family — but the jobs
of one provider share its `PAGE_SIZE` and its `END_CODES`, and a feed whose
family differs from its siblings' is a different portal's.

### 2. Measure the page ceiling **before** the walk

A PAGE feed has a maximum `num_of_rows`, and on some gateways exceeding it is
not an error:

```
num_of_rows=100 → 100 rows      num_of_rows=501  → 0 rows, HTTP 200
num_of_rows=500 → 500 rows      num_of_rows=1000 → 0 rows, HTTP 200
```

Measured on one gateway. **An over-wide window answers with the same shape as
the end of the feed**, so a job configured at 1000 would import nothing and stop
on its "short" first page. Bisect the ceiling and make it the job's `PAGE_SIZE`
(the library union portal documents 500 and refuses a wider page with
`resultCode 10`). The floor is the guard behind the ceiling:
`LedgerStage.replace` refuses an empty pass whatever the ledger holds, so the
misconfigured night fails loudly instead of reporting success.

A portal that refuses out loud past its cap is the easy case; the silent one is
why this trap belongs to the page family in particular.

A **screen** feed (`transport = HTML_FORM`) has the opposite shape: measured on
the first screen feed, limit 100 / 1,000 / 5,000 / 10,000 all answered that many
rows and every call took 16-27 s whatever the width - the screen counts the
whole window before it draws a page, so the cost is per call, not per row. The
widest *measured* width is the job's (`PAGE_SIZE = 10000`, 109 windows, ~40
min); a wider one is not assumed. Its end is the placeholder page the row
selector excludes (an empty page), and its printed total is `0` from page 2 -
one more feed nothing reads `total_count` for.

**Do not write under `backend/` while a live pass runs.** The dev server reloads
on any file there - a probe script saved beside `app/` interrupted a pass at
window 7 of 109 (`INTERRUPTED`). Rules, hooks and decks are outside
it; edit those while the night runs.

**Also measure how many calls an hour buys.** One portal allowed 100 unfiltered
calls per hour against a 1,072-window feed.

**A walk that ends on a refusal has not measured the end.** The measuring walk
of that feed stopped at 194 calls on the hourly quota code, and the first
write-up called 194,000 "the whole feed" - it was the quota. The provider's
`total_count` said 1,071,979 the whole time - and some operations report a
fixed `1`, which is why nothing reads `total_count`: the walk ends on a *short
page* and on nothing else. A quota answer (a seeded `quota_codes` entry and its
sit-out) is neither an end nor a failure: the walk rotates to the next key of
the pool (`integration_secret.rotation_group`) and, with every key spent, sleeps
until the earliest `retry_at` and asks for the same window again. At 100 calls
an hour per key, a 2,258-window portal is 6 h 05 m with three keys, all of it
inside one run. The walk that measured the widths spent the quota, so the first
live run waited an hour on window 1 - which is the right behaviour.

**Do not turn the sync into a date filter to dodge the quota.** A change-date
filter reads what changed (measured: 5,800 rows against 1,071,979), and a portal
may refuse dates older than a few days. A sync is everything; the quota is paid
in runs.

**Per-window latency is a feed's own number, not the provider's.** Measured
over one portal's night it spanned 50x, 0.2 s to 10.4 s per window, on one host
and one key pool - so the window count alone does not say what a feed costs.
Size a nightly slot, or a quota estimate, from this feed's own walk, and write
it into the job's docstring once walked.

### 2b. Divide before you build

The window width is the **operation's** (`integration_operation.page_size`), not the
job's: measured, one gateway's narrowest service (100) was making its
widest (500) walk 10,878 windows instead of 2,176, and because a window there
costs more the deeper it is (363 ms at pages 1-200, 1,441 ms at page 1,400) that
integrates to 13 hours against 66 minutes for the same rows.

A feed's pass length is its record count over the records a call answers, and that
division is the first thing measured - before a table, a job or a seed exists.
Measured: the same 1.09M records cost 109 calls through a list screen, 2,176
through the bulk API, and 1,088,673 through the detail screen - 48 minutes,
66 minutes and 25 days for the same rows. A screen is read only for what nothing
publishes in bulk, and a host's rate is measured by ramping until it stops
answering (the `integration` skill's step 1b).

**Standing decision from that arithmetic: a ledger is fed by the portal's API
whenever one publishes the records, never by its screens** - the API pass takes
about an hour where the screens would take weeks for the same records. The
screen transport stays in the codebase with no operation using it
(rule://backend-integration-configuration).

### 3. Measure the **whole** feed before choosing a column type

Not the first page. Walk it and take the maxima:

```python
# backend/.venv/bin/python — IntegrationOperationService is the seam the job uses
widths = collections.Counter(); total = 0; page = 1
while True:
    result, _ = await svc.execute_operation(PROVIDER, OPERATION,
        {"page_no": page, "num_of_rows": 500}, actor="probe")
    rows = result.canonical_payload
    rows = rows if isinstance(rows, list) else [rows]
    total += len(rows)
    for r in rows:
        for k, v in r.items():
            if isinstance(v, str): widths[k] = max(widths[k], len(v))
    if len(rows) < 500: break
    page += 1
```

Measured on a 43,609-row registry feed, and this is the trap:

| Range measured | alias list | scientific name | English name |
|---|---|---|---|
| first 3,000 rows | 94 | 225 | 242 |
| whole feed (43,609 rows) | **1130** | 311 | 272 |

`String(200)` was chosen from the first sample and rejected a record on the first
live pass; `String(1000)` was chosen from the first 3,000 and was exceeded deeper
in. **A rejected INSERT fails the whole page, not the row** — the window is one
transaction — so a bound that is one character short costs the night's run.

- A column that holds free text or a *list* the provider joins into one string
  (a title, an author list, aliases) is `Text` — as `library_ledger_title`'s
  `title`, `author` and `publisher` are. Its length is an editorial choice
  nobody publishes, and `Text` stores identically to `VARCHAR` in Postgres, so
  the bound buys nothing but the outage.
- A column that holds a code, a flag or a date text keeps its bound (`isbn`,
  `subject_code`, `language_code`): there the bound is the contract, and a
  violation is a contract change worth failing on.
- A column that holds a **measurement** is numeric, and the parser strips what
  the portal writes into it: `1,000.000` (thousands separators) raises
  `InvalidOperation` in a bare `Decimal(text)` and would refuse the 500-record
  page one comma arrived in.
- Write the measurement into the model beside the column, with its date and row
  count. The next reader needs the number, not the conclusion.

Also record the total: the floor (`DEFAULT_FLOOR`, half the live rows) is
judged against it, and a feed that legitimately halves is news the model's
docstring should have predicted.

### 4. Build the layers by copying the nearest ledger

**Every key the operation answers is read or declined.** `check-backend-ledger`
diffs `from_record`'s `record.get(...)` keys against the seeded `RESPONSE_ROWS`
both ways; a key the ledger drops on purpose goes in `UNSTORED_KEYS` with its
reason. A typo in a key is otherwise a column that is NULL forever under a green
gate.

**When the operation answers more than ~50 columns, generate them from the seed
rather than typing them.** `integration_field` already holds the canonical key
list; a generator that emits the model and the schema from it cannot disagree
with the contract, and a hand-typed 193-column model would.

**A feed whose measurements are numbered on the wire (`AMT_NUM1..157`) reads like
the repeating group `backend-table-design.md` sends to a child table.** Argue it
with numbers, in the model's docstring, before choosing wide: when each column
is a different quantity with its own unit, the wide row is the record; as rows,
one such feed was 319,060 records x ~70 filled measurements ≈ 22M rows upserted
one by one every night. Wide won there; a feed with genuinely repeated values of
one meaning would not.

`models/library/ledger_title.py` and its siblings are the worked example.
The natural key is whatever the provider identifies a record by — one column
(`isbn` on the title ledger), a pair (`(isbn, branch_code)` on the holdings
ledger, `(isbn, period)` on the loan-statistics ledger), or a number a screen
keeps only in a link (read out of the link by the provider's record base; a row
whose link has no number is dropped like any keyless record) — and it is
`unique`, because the stage dedupes the pass on it and mints the row's `id`
from it (`uuid5`) and nothing else. The service exposes one method,
`replace_<table>_ledger(pages, synced_by, *, floor)` (`replace_title_ledger`),
that stages every page of the walk into a TEMP table and writes it over the
ledger — every row deleted, every staged row inserted, one transaction
(`core/ledger.py`, `LedgerStage.replace`); the ids survive a pass because they
come from the key, so a bookmark joined by natural key stays valid. A key the
feed sends twice is staged once — the latest reading when the feed carries
revisions (`newest="source_updated_at"`: one key, several revision stamps), the
first otherwise. A list the portal joins with commas stays one column on the
ledger: the ledger keeps the wire's shape, and the split into rows is a
*derived* table the derive job rebuilds off the ledger, never the pass — not a
`Feed`; it is the second half of this skill (*Derived tables*, below;
rule://backend-ledger "A Derived Table Is A Function Of The Ledgers").

**When the domain gains its second table, the layers become folders.** Three
checks say so, in this order:

```
check-backend-repository-files  repositories/: <domain> owns 2 files → repositories/<domain>/
check-backend-model-files       models/: same
check-backend-domain            <domain>_ledger_<table>: services layer exists but no model file
```

Move `models/`, `repositories/`, `schemas/`, `services/` **and** the mirrored
tests into `<domain>/`, then repoint every import. A folder domain needs no root
entity: `LibraryLedgerTitle*` and `LibraryLedgerHolding*` with no `Library*` is
a complete answer (`backend-domain.md`).

Shared decoding - a portal's timestamp convention, its empty-string handling -
is a **type**, not a function: `schemas/library_portal.py` declares
`LibraryPortalText` and `LibraryPortalDatetime` (`Annotated[...,
BeforeValidator]`), the ledger's `*Mutable` model inherits
`LibraryPortalRecord`, and `from_record` hands `record.get("<key>")` over raw -
the field's type normalises it. The schema layer's public surface is its
Pydantic classes plus `to_read`/`to_read_list` (`check-backend-domain`), and a
type is a class; a shared helper *function* would have to live in `core/`,
which knows processes and not portals. There is no `utils/`, and opening one
would create a home no check governs.

**Name that module after the publisher, not the gateway or the domain.**
`schemas/<publisher>_portal.py`, because what it knows is how that publisher
writes a record, and that holds whichever gateway the record came through;
named after the domain it reads as a fact about the ledger and has to be
renamed the first time another domain of the same publisher arrives. A list a
portal joins with commas is not wire decoding but a derivation's split, and
lives in that derivation's service.

### 5. The job, its feed, and the schedule row

**One job walks one feed, and is named after the ledger it fills.** Copy the
nearest sibling (`app/batch/sync_library_ledger_title.py`) to
`app/batch/sync_<table>.py` and change its facts: `PROVIDER_CODE`, `PAGE_SIZE`,
`END_CODES`, `SYNCED_BY` (`batch:sync_<table>`) and the one
`FEED = Feed(operation_code, Service, Service.replace_<table>_ledger)`. The
body is the call to `sync_ledger`. The job walks the feed whole, every night:
a feed moves under a walk (rows inserted overnight before the cursor), and a
pass that reads everything and replaces the ledger as a set has no cursor for it
to move under. There is no checkpoint, no resume and no `total_count`.

Then the registrations, in the same change:

- `core/scheduler.py`: `BATCH_JOBS["<job_code>"] = <job_code>` — the key is the
  function's own name — and `JOB_PROVIDERS["<job_code>"] = "<provider-code>"`,
  so the jobs of one provider take turns.
- A migration seeding one `batch_schedule` row. A job in no database runs in no
  environment; `check-backend-ledger` fails a code no revision seeds.
- The derive job's `DEPENDENCIES` (`derive_library_tables`), when a derivation
  reads the new ledger.

Each pass is one `batch_step` per window (calls, rows received). Space the cron
from its siblings when they share a credential: two jobs reading one portal at
02:00 would make one of them fail every night for a reason neither can report.

### 6. Tests, then the live pass

Three files, and they answer different questions:

| File | Proves |
|---|---|
| `tests/core/test_<convention>.py` | the wire readings (timezone, sparse columns) |
| `tests/services/<domain>/test_<table>.py` | the replace: the ledger equals the pass, a row the feed stopped sending is dropped (a pass under the floor is refused until the caller passes `floor=0`; an empty pass is refused at any floor), a keyless record is skipped |
| `tests/batch/test_<job_code>.py` | one step per window, the floor is caught, the run contract |

The batch test scripts `IntegrationOperationService.execute_operation` against an
in-memory engine (`tests/batch/scripted.py`, `tests/batch/ledger_job.py`) — the
job's contract is which windows it asks for and what it does with the answers,
never the network.

**Copying a sibling's test file copies its measured facts.** Grep the copy for
numbers (`53k rows`, a date, a row count) and replace every one with this feed's
own, or delete the claim. A fabricated measurement in a docstring outlives the
person who copied it.

**The proof pass walks the new feed.** Run it through the API
(`POST /batch/{id}/run` on the new job's schedule row) so the run and its steps
are recorded. When that is not possible - the provider's jobs are serial and a
sibling is mid-walk - walk the one feed with a throwaway script under
`backend/tests/` that calls `IntegrationOperationService.walk_operation` and
hands the pages to the ledger service's own `replace_…`, then delete the
script. The stage table is a session-temporary one, so the script must pin the
session to a single connection (`AsyncSession(bind=await engine.connect())`); a
pooled session loses the stage at the first commit.

Then run it for real, and report the numbers:

```
first pass:   received: 43609  written: 43609   (88 calls, 129s)
second pass:  received: 43609  written: 43609   count(*) = 43609, max(version) = 1
              same id on every row as the night before (join on the key)
stored:       max(length(<widest text column>)) = 1130
```

`written = count(*)` after the second pass, with every `id` the same as the
first night's, is the overwrite contract: the ledger *is* the pass, and the id
is the key's, not the night's. A second pass whose `count(*)` differs from
`written`, or that hands a row a new id, means a stage skipped or minted
wrong — not that the portal changed something (nothing here can tell).

### 7. Gate

```bash
make verify
```

## Derived tables

A table no operation answers but that is read off the ledgers - a slice, a
split, an aggregate, a filtered tree, or a whole copy that exists so its edges
can live on it (rule://backend-relations) - is a **derivation**, and the order
is the feed's order in miniature. The contract is rule://backend-ledger; this is
the sequence.

### 1. Measure what the table keeps and drops, on the live ledgers

Ask the question the table answers as SQL against the ledgers (`make db-query
q="..."`; a name join over millions of rows wants the aggregate first, or it
runs for hours), and write the counts down with the date: how many ledger rows
the derivation keeps, how many it drops and why (`library_holding`: a holding
whose ISBN the title ledger does not carry has nothing to describe and is
dropped - count them), and for every edge the table will carry, what share of
its rows resolves. Those numbers are the model docstring and the edge comments;
a derivation without them is a guess with a table.

### 2. The model, without the `ledger_` prefix

`models/<domain>/<table>.py`, `__tablename__ = "<domain>_<table>"`
(`models/library/title.py`, `library_title`), `NATURAL_KEY` on the model
(nothing but the derive job writes it, so no request schema states the
columns). Columns: the ledger's own where the table is a copy or a slice - copy
the block from the ledger model, then the computed ones (`branch_count`,
`latest_period`) with a comment saying what computes them. Edges here, never on
the ledger, `viewonly=True` with a `primaryjoin` and the measured coverage
beside them (`LibraryTitle.holdings`). Register it in `alembic/env.py` and
`tests/conftest.py` beside the others, then `make migrate-gen m="add <domain>
<table> derived table"` - one table per revision, applied at once
(`make migrate`), `make check-backend-migrations`.

### 3. The service, one method

`services/<domain>/<table>.py`: `rebuild_<table>(self, synced_by: str) -> int`
(`LibraryTitleService.rebuild_title`). Copy the nearest derivation by *shape* -
a copy with a column lent from a second ledger (`services/library/holding.py`),
an aggregate over several ledgers (`services/library/title.py`).
`SYNCED_COLUMNS = synced_columns(Model, NATURAL_KEY)`; the ledger columns it
reads are those minus the computed ones; `scan_table` the ledgers in keyed
pages, `stage.add` the rows the predicate keeps, `stage.replace(synced_by,
floor=None)`. It imports ledger models and its own; `check-backend-ledger`
refuses another derived model in the import list.

### 4. The registration, in read order

`Derivation(<Svc>, <Svc>.rebuild_<table>)` in `DERIVATIONS` of
`app/batch/derive_<domain>_tables.py`, placed **after every table its edges
point at** - a reader after the run finds every target rebuilt no later than
its source (`derive_library_tables` rebuilds the holdings before the titles,
because `LibraryTitle.holdings` points at them). `make check-backend-ledger`
proves the shape and the signature.

### 5. Tests, then the live run

`tests/services/<domain>/test_<table>.py`: the rebuild keeps what it should and
a rerun replaces (same count twice), and one test per edge that a consumer
observes - a resolved row, an unresolved one, a list where the data has
several. Where the table filters, every condition the requirement states has
its own ledger row in the fixture: a row that only that condition drops, and
where a sum decides, a row each term carries alone (the other terms zero or
NULL). Where the requirement lists several ways to meet one condition, each way
has its own case - "no row at all" is one of them, and a fixture whose every
key has a row in every ledger never runs it. The expected count is read off the requirement, never off what the
rebuild returned - six rebuilds that kept or dropped the wrong rows passed
their own tests, five of them for want of that one row. `make -C backend test-fast t="tests/services/<domain>/test_<table>.py
tests/batch/test_derive_<domain>_tables.py"` (the job test counts every
derivation's rows; it grows by the new table's fixture row).

Then the run: `POST /batch/{id}/run` on `derive_<domain>_tables` through the API
with an actor's token, poll the run to `SUCCEEDED`, and read the counts back
off the table - rows, and the edge coverage from step 1 re-measured on the
derived tables. Those are the deliverable.

### 6. Gate

`make verify` at the root, then `make build` in `decks/` if a rule or hook
moved.

## Never Do These

- Write a derived table inside a ledger's pass, or scan another derived table
  in a derivation.
- Add an edge to a derived table without the measured coverage beside it.

- **Take the first page's widths as the contract.** Two bounds were chosen that
  way and both were exceeded further down the feed.
- **Hand-write a revision.** `make -C backend migrate-gen m="<real message>"`,
  then edit the generated body.
- **Leave a dead intermediate revision unpushed.** Widening 200 → 1000 → `Text`
  is one decision; unpushed, it collapses into one revision. Schema history
  should not record a bound that was never right.
- **Report a passing suite as proof.** The suite scripts the provider. Row
  counts from a live pass are the evidence.
- **`migrate-down` past the ledger's `create_table` to revise an earlier
  unpushed revision.** The downgrade drops the table, and the rows a day of
  quota paid for go with it - measured: 1,072,054 rows, seven hours
  of three keys, gone to re-seed a quota code two revisions back. Revise the
  earlier revision, then re-apply it with a *new* revision that carries the
  same change forward, or accept the reload before typing the command.
- **Drive a live pass by calling the job function.** No `batch_run`, no
  `batch_step`: a restart in the middle of the night leaves no trace to read
  the morning after. `POST /batch/{id}/run` is the path that records, and the
  one the scheduler uses.
- **Name a provider or operation code the migrations do not seed.** It
  type-checks, its tests pass, and it fails once a night at 03:00 —
  `check-backend-ledger` refuses it, because everything else stayed green.
  (`search-library-titles` for `search-library-title` is exactly the typo it
  catches.)
- **Put a feed of another paging family, width or end code under a provider's
  `PAGE_SIZE`/`END_CODES`.** A feed that needs others is another portal's, and
  `check-backend-ledger` refuses the mix.
- **Add a cursor, a checkpoint or a `total_count` back.** Every one of them was
  built once and measured wrong (a moving feed, a fixed `1`, a stale anchor);
  the pass is the whole feed, and the retired names are refused by
  `check-backend-ledger`.
