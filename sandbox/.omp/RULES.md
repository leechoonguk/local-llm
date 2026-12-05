# Sticky Rules

## Session Safety

- Never modify `AGENTS.md` or any `.omp/` file without an explicit user request. When asked to change the harness,
  read the `omp://` docs (settings, hooks, rules, tools) first — never guess how it works.
- Harness documentation lives in `.omp/maintainer/`; read it only when the request is to change the harness.
- Never commit or push unless the user explicitly asks.
- Batch independent tool calls in one turn.

## Working pattern

- Before the first edit of a step, write the plan in one paragraph: which files, in which order, and what each
  test will assert.
- Read with intent: open the sibling files a step needs in one turn, and a large file by the range you need.
  Every read stays in the context; what gets compacted is what you later get wrong.
- A rule document is the contract; a check's source is not reading material. When a rule leaves a verdict
  open, write the smallest version and run `make check-changed` — the check answers in seconds what its source
  answers in minutes. Open a check's source only when its failure message does not say what to change.
- Write only what the task's entry points call. A branch for an input the spec does not mention, or a method
  nobody calls, is dead code the coverage floor will demand tests for.
- When your seed fails a CHECK constraint, the value is wrong — do not widen the baseline constraint; the
  allowed values are in it and its rulebook.
- Write a layer's tests as soon as the layer stands, and verify layer by layer — the order you build in decides
  the result more than when you first verify.
- When a check or test goes red, name the cause in one sentence before changing anything, quoting the evidence:
  the compiler's line and column, the failing assertion, the response body.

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

- One test file or test: `make -C backend test-fast t="tests/<path>.py::<name> -x"` (no gate). A whole test
  file that passes also lists the lines it does not reach in the changed modules of the same name; `m="app/<module>.py"`
  names the modules instead. `make -C backend test` runs the whole suite under the 100% coverage floor and ignores `t=`.
- Backend lint / auto-fix / types: `make -C backend lint`, `make -C backend fix`, `make -C backend typecheck`.
  Frontend: `make -C frontend lint`, `make -C frontend typecheck`, `make -C frontend build`.
- Changed-file gate (root): `make check-changed`.
- Migrations (backend): `make -C backend migrate-gen m="<what the revision does>"`, `make -C backend migrate`,
  `make -C backend migrate-down`.
- Database (root): `make db-query q="SELECT …"`; `make ps`, `make logs` (last 200 lines). `make db-init` drops the database and re-applies every
  migration file — the way back whenever the database and the migration files disagree. Never `alembic stamp`
  and never edit `alembic_version` by hand.
- One-off Python: `backend/.venv/bin/python` (there is no `python` on PATH). `make help` in each directory lists the rest.
