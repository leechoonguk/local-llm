---
description: Product areas — each navigation group declares one screen pattern (`pattern:` in NAV_GROUPS), and every domain in the group carries that pattern's legs
globs:
      - frontend/src/layouts/dashboard/config-navigation.tsx
      - frontend/src/sections/**/*.tsx
      - frontend/src/lib/api/endpoints.ts
      - frontend/src/lib/api/hooks/*.ts
      - backend/app/routers/*.py
      - .omp/hooks/lib/hook-product-areas.ts
alwaysApply: false
---

# Product Areas

## Why An Area, And Not Just A Screen Type

`frontend-screens.md` classifies a screen by its **file**: a `*List.tsx` is a
list, a `*DerivedList.tsx` is read-only, a `*FormDialog.tsx` is a form. That
answers "is this file built like its kind" and cannot answer "is this domain
built like the thing it *is*".

Measured on this repository: `IntegrationList` and `BatchList` are the same
archetype — a configuration row whose real work happens elsewhere — and every
file-level check passed while the integration domain was missing the archetype's
third leg entirely. `integration_call` is written on every external call
(`IntegrationCallRepository.create`), there was **no endpoint that reads it** and
no screen that shows it, so "what did we send last night" was unanswerable from
the product. Nothing was red, because no check knew the two domains were the
same kind of thing.

So the unit here is the **area**: the navigation's own grouping, which is the
product's statement of what belongs together, paired with one pattern per area.

## The Areas

`NAV_GROUPS` in `config-navigation.tsx` is the single source — the same list
`check-frontend-routing` already compares against the path registry. It states
membership (which items stand under which `subheaderKey`), each group's
**pattern** (`pattern: 'record' | 'operations' | 'derived'` on the group), and
each operations domain's **execution log** (`executionLog:` on the item).
`.omp/hooks/lib/hook-product-areas.ts` only *reads* it: a pattern mapping kept
in a hook is a second list that agrees with the navigation until someone adds a
group, and a hook that names a nav group (`'group.<x>'`) is refused by
`check-omp-hooks` (`hook-domain-literals`). The patterns, by the group that
declares each:

| Area (nav group) | Pattern |
|---|---|
| `group.user` (사용자) | **record** — the row *is* the record |
| `group.batch` (배치) | **operations** — the row is configuration; the work is elsewhere |
| `group.agent` (에이전트) | **operations** — the row is configuration; the work is elsewhere |
| `group.library` (도서관) | **derived** — nothing is written from this side |

Which domains stand in an area is that group's `items:` — read it there. A
membership list copied into this file is the second list the paragraph above
refuses, and it goes stale the first time a domain is added.

A named group with no `pattern:` — or with a word that is not one of the three —
fails the check: an area nobody assigned a pattern to is an area whose screens
answer to nothing.
`dashboard` is its own screen type (`frontend-screens.md`, Dashboard) and sits in
the ungrouped head of the navigation; a nav item whose section directory has no
list screen — the library chat — is exempt for the same reason.

## Pattern: record (사용자)

The record is the row, so:

- every field of `<Domain>CreateRequest` is an `editable: true` column and `+`
  opens a draft row (owned by `check-frontend-domain`);
- there is **no** `<Domain>FormDialog.tsx` — a dialog would ask for what the row
  already holds;
- the row is not a door: a row that opens a record when clicked cannot also be
  the row that record is typed into.

## Pattern: operations (배치, 에이전트)

A configuration row whose effect is elsewhere. Three legs, and the third is the
one that was missing:

1. **The configuration** — a list whose scalars are edited in the row
   (`editable: true`), and a create dialog, because an identity chosen once
   (`code`) cannot be a cell the server would ignore.
2. **An exercise verb** — a `POST` on the row that makes it happen now:
   `POST /batch/{batch_id}/run`,
   `POST /integration/{integration_id}/operations/{operation_code}/execute`.
   A configuration nobody can try is a configuration nobody can trust.
3. **An execution log** — a `GET` that reads what the exercises did, and a
   read-only surface that shows it, **entered from the row**:
   `GET /batch/{batch_id}/runs` → `BatchRunsDialog`,
   `GET /integration/{integration_id}/calls` → the detail dialog's calls tab.
   The log's child collection is declared on the domain's nav item
   (`executionLog: 'runs'`), because the word differs by domain (`runs`,
   `calls`, `uses`) while the leg does not; the query hook that reads it is
   derived from it (`use<Domain><Row>List` — `useBatchRunList`).

The row is the door to that log surface, and the area therefore carries **no
view/history button**: one intent, one control (`frontend-screens.md`, the door
and its guards).

## Pattern: derived (도서관)

Every list in the area is a `*DerivedList.tsx`: the rows are rebuilt nightly
from the ledgers, so this side reads them and writes nothing. The forbidden
half — mutations, form dialogs, row actions — is owned by
`check-frontend-screens`; what this check adds is that a **derived-area list may not be
a plain `*List.tsx`**, which is how a writable screen would appear in a read-only
area without any file looking wrong.

## Adding A Domain

1. Put it in a nav group — that is the area, and the group's `pattern:` is the
   pattern. A new group declares its `pattern:` in the same change.
2. Carry that pattern's legs. For `operations`, set `executionLog:` on its nav
   item in the same change; a domain in the area with no declared log fails,
   because the third leg is exactly what a file-level check cannot see.
3. A nav item whose path names no section folder with a list screen is its own
   screen type — a board or a conversation over data another domain owns. The
   pattern has nothing to bind to there, so the item carries no legs: no
   `executionLog:`, no exercise verb of its own, and the check passes it.
4. Run `make check-product-areas`.

## Never Do These

- Add a nav group without a `pattern:`, or map groups to patterns anywhere but
  `NAV_GROUPS`.
- Put an operations domain in the navigation with no exercise verb or no log
  read — the configuration then has no evidence it ever ran.
- Keep a view/history button beside a row that is already the door to the same
  surface.
- Give a derived-area screen a writable list file.
