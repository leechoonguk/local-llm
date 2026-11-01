# Sticky Rules

## Session Safety

- Never modify `AGENTS.md` or any `.omp/` file without an explicit user request. When asked to change the harness,
  read the `omp://` docs (settings, hooks, rules, tools) first — never guess how it works.
- Never commit or push unless the user explicitly asks.
- Do all work in this agent — the workspace runs one local model slot. Batch independent tool calls in one turn.

## Working pattern

- Before the first edit of a step, write the plan in one paragraph: which files, in which order, and what each
  test will assert.
- Read with intent: open the sibling files a step needs in one turn, and a large file by the range you need.
  Every read stays in the context; what gets compacted is what you later get wrong. Read a rulebook by section
  (`rule://<name>`) — when a check failure names a rule area, read that section before retrying.
- Write only what the task's entry points call. A branch for an input the spec does not mention, or a method
  nobody calls, is dead code the coverage floor will demand tests for.
- Additive work keeps existing code: targeted edits over rewrites, never truncate a file with `>`, add wiring
  lines (imports, router registrations, DI aliases) alongside the existing ones instead of replacing them, and
  never strip an existing `with`/`try` wrapper while keeping the code it wraps.
- Migrations come only from the generate command with a real message. When your seed fails a CHECK constraint,
  the value is wrong — do not widen the baseline constraint; the allowed values are in it and its rulebook.
- Write a layer's tests as soon as the layer stands, and verify layer by layer — the order you build in decides
  the result more than when you first verify.
- When a check or test goes red, name the cause in one sentence before changing anything, quoting the evidence:
  the compiler's line and column, the failing assertion, the response body.
- Read verification output whole. A filtered `make … | tail` keeps the exit status, but the dropped lines may
  hold the failure — when it is red, rerun it unfiltered.
- When you finish a todo item, call `progress_note` with what you need to continue cold: done items, changed
  files, decisions, contracts learned, what remains, the next step, what is still red. The next context reset
  keeps that note and drops the rest.

## Finishing

- While working, verify the changed unit: the affected pytest files, `make lint`, `make typecheck`, and
  `make check-changed` — it runs exactly the check-* rules whose scope covers your changed files, with the lint
  and typecheck of the changed subtree.
- Done means two things are green after your last change: the unit checks covering it **and**
  `make check-changed`. Tests passing is not finishing — contracts, naming, wiring and orphaned code are seen
  only by the check-* rules.
- Do not run the full root `make verify` — it runs once, after the work is handed off.

## Commands

Every shell call starts at the project root. The targets live in three Makefiles — use the one named here:

- One test file or test: `make -C backend test-fast t="tests/<path>.py::<name> -x"` (no coverage, no gate).
  Coverage of some files: `make -C backend test-cov t="tests/<path>.py" m="app/<module>.py"` (the table with
  missing lines, no threshold). `make -C backend test` runs the whole suite under the 100% coverage floor and ignores `t=`.
- Backend lint / auto-fix / types: `make -C backend lint`, `make -C backend fix`, `make -C backend typecheck`.
  Frontend: `make -C frontend lint`, `make -C frontend typecheck`, `make -C frontend build`.
- Changed-file gate (root): `make check-changed`.
- Migrations (backend): `make -C backend migrate-gen m="<what the revision does>"`, `make -C backend migrate`,
  `make -C backend migrate-down`.
- Database (root): `make db-query q="SELECT …"`; `make ps`, `make logs` (last 200 lines). `make db-init` drops the database and re-applies every
  migration file — the way back whenever the database and the migration files disagree. Never `alembic stamp`
  and never edit `alembic_version` by hand.
- One-off Python: `backend/.venv/bin/python` (there is no `python` on PATH). `make help` in each directory lists the rest.
