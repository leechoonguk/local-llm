---
description: Rule conventions — how to write .omp/rules files, frontmatter, content structure, naming
globs:
      - .omp/rules/*.md
      - .omp/maintainer/*.md
alwaysApply: false
---

# Rule File Conventions

## OMP Runtime Behavior

Rules load **dynamically** — never import them into `AGENTS.md`. OMP buckets
`.omp/rules/*.md` at session start:

| Bucket | OMP condition | Loading |
|---|---|---|
| Rulebook | `description` present; not accepted as TTSR; not always-apply | Name + `globs` + description listed in the system prompt; content read on demand via `rule://<name>` |
| Always-apply | `alwaysApply: true`; not accepted as TTSR | Full content injected into every session |
| TTSR | Accepted `condition` or `astCondition` | Activated only while the text/tool stream matches the trigger |

**TTSR globs trap**: on a TTSR rule, `globs` is a **runtime path gate** — the
match context must include at least one file path. `bash` tool calls never
carry file paths, so a globbed TTSR rule **never triggers on shell commands**
(`make migrate`, `alembic`, …). For workflow rules triggered by bash, omit
`globs` entirely and rely on `condition` alone.

## Maintainer Documents

`.omp/rules/` is what the working model is listed: one line per rule in every
session's system prompt. A document whose subject is the harness itself — hook
and rule authoring, the skills catalog, deck sync, the Makefile contracts —
serves nobody who is working on the application, because the application work
never touches `.omp/`. Those documents live in `.omp/maintainer/`, which OMP
does not discover: no rulebook line, no `rule://` name. They are read by path
(`.omp/maintainer/<name>.md`), and only when the request is to change the
harness.

| | `.omp/rules/` | `.omp/maintainer/` |
|---|---|---|
| Subject | the application's standards | the harness |
| Listed to the model | yes (name + description) | no |
| Read as | `rule://<name>` | `.omp/maintainer/<name>.md` |
| A failing check points at it as | `Rule: rule://<name>` | `Harness doc: .omp/maintainer/<name>.md` |
| TTSR `condition` | allowed | never — nothing loads it, so a trigger stays in `.omp/rules/` |

Everything else is the same contract: the same frontmatter, the same naming
prefixes, a row in the `omp-hooks.md` mapping table, a deck mention and a sync
hash, and every authoring check of `check-omp-rules`. A file name lives in one
of the two directories, never both.

**Every scope stream carries a liveness sample.** A TTSR rule's body declares,
per glob (one sample covers its edit/write pair) and per bare stream:

    <!-- fires-on tool:bash: make migrate-gen m="add notice table" -->
    <!-- fires-on backend/app/routers/*.py: x: T = Depends(get_x) -->

`check-omp-rules` tests the condition against each sample. This is the proof-pin
pattern the guards use, applied to triggers: dead streams cannot be detected
mechanically in general (a forbidden-token rule *should* match nothing in the
tree), but an author who cannot write a sample for a stream has just discovered
that the condition can never fire there. Measured: an edit narrowed
`condition` to command shapes (`alembic\s+revision`) while adding
`tool:write(backend/alembic/versions/*.py)` — a stream carrying paths and file
content that the regex could not match. Every existing frontmatter check passed;
the sample requirement is what would have stopped it.

**Quoted conditions must tolerate JSON escaping.** Tool arguments may reach the
stream serialized — measured: `pi.on("tool_result"` fired the
crash-guard while `pi.on(\"tool_result\"` did not, until the condition gained
`\\?` before each quote. Any condition containing `"` or `'` needs the same.
(omp's own TTSR authoring guide states this.) `check-omp-rules` runs the proof
itself: each glob's sample goes through `omp ttsr test --rule` (the real engine
— glob routing, source selection, and the serialized variant when the condition
carries a quote), cached by rule-content hash in `.omp/state/` so an unchanged
rule costs zero engine calls (~0.3s per call cold, measured). A failure prints
the exact repro command. Hosts without the omp CLI fall back to the regex floor.

**How-to sections follow the proven ordered-verified structure.** Measured on
one session: a fullstack task went from a capped-out timeout (one failing
check left) to a self-terminated green when the domain
rule's artifact list became this structure — the three late-red classes
(unapplied migration, wrong exemplar for a unique field, wiring) reproduced
zero times. `check-omp-rules` enforces the mechanical half:

- **Ordered steps**, not an artifact list — say *when*, not only *what*.
- **Each step names its own verification** (a make target, pytest, or the
  owning `rule://`) — never one pile of checking at the end.
- **Choices are made by property, not by name or habit** — the documentation
  face of "Measure The Domain, Never Name It" (e.g. a unique field selects the
  unique-domain exemplar; a screen's *type* selects which screen to copy).
- **Apply what you generate immediately** — an unapplied artifact makes every
  later verification fail on it instead of on the actual work.
- **No task hints** — a rule teaches the general principle; task briefs point
  here instead of carrying answers.

**A rulebook entry delivers nothing but its description line.** `globs` are not
used to select rulebook content: editing a matching file injects no body, so a
rulebook rule is the *documentation* of an invariant that a hook enforces
mechanically. When an invariant must reach the model at the moment it is about
to be broken, that is a TTSR trigger — not a longer rulebook entry.

**The harness carries no dated history.** A rule states an invariant; a hook
comment states the reason a constant or branch exists. The dated incident that
produced either is history, and history lives in `decks/harness-history`
for the harness's own lessons — or, for a domain measurement, beside the code
as a dated docstring one-liner
(rule://backend-ledger, "A Refused Branch Leaves Its Measurement").
`check-omp-rules` refuses a `YYYY-MM-DD` anywhere under `.omp/` (rules, maintainer, hooks,
skills, extensions, ast-grep); a line that must show a dated *format* or a
wire-data date marks itself `history-ok`. A rule that carries every past
number stops reading as a contract.

A rulebook over 300 lines is read by section: `strict-rule-sections` refuses an unranged
`read`/`rule://`/`cat` of it and hands back its `## ` index with line ranges, so the next read
names the range (`.omp/rules/<name>.md:N-M`). A maintainer document over 300 lines is read the same way.

**Body size is a per-read tax, not a per-session one.** A rulebook body costs
nothing until something reads it, and then it costs all of it: measured over 87
sessions, guidance reads are **whole-file** (121 whole vs 12 paged), while the
254 paged reads were the author moving around a rule being edited. The whole
set of rules over 8 KB cost 214k tokens of guidance reads across those sessions
— **2.5k per session, 1.2% of a 200k window** — so splitting a long rule buys
little and costs a rulebook entry, a mapping row in `omp-hooks.md` and a deck
mention per new file. Split when one rule alone passes ~1k tokens per session
of guidance reads (today's worst, `omp-hooks.md` at 43 KB, is 0.93k); until
then, length is paid by whoever asks for it.

## TTSR Trigger Rules

A TTSR trigger is a small rule whose whole body is injected mid-stream, so it is
written to be read once, under interruption: state the construct, the
replacement, the enforcing hook, and `rule://<full-rule>` for the rest.

| Frontmatter | Required | Why |
|---|---|---|
| `condition` | yes | Regex, **quoted string** (a YAML list registers at runtime but reads as a rulebook rule to `check-omp-rules`, so the two disagree) |
| `scope` | yes | The default watches assistant prose and every tool argument — a code-token trigger would fire on *writing about* the token. Code triggers cover every file-writing tool with the same glob — `tool:edit(<glob>), tool:write(<glob>)`; a workflow trigger states `text, tool` on purpose |
| `interruptMode` | yes | Otherwise the machine-global default decides whether an edit is aborted |
| `globs` | no | Redundant once `scope` carries path globs, and fatal for bash-triggered rules (see the globs trap above) |

**Match the construct, not the word.** `# No session.begin() here` and
`no need for HTTPException in routers` are comments that exist to explain a ban;
an interrupting rule that fires on them is worse than no rule. Require the call,
the import, or the statement shape (`async with [\w.]*session\.begin\(`).

**Prove it before trusting it.** `omp ttsr test --source tool --tool edit --path
<file> '<snippet>'` must fire on the violating construct and stay quiet on the
comment, on the legal location, and on prose; `omp ttsr scan <dir>` must report
zero matches against the current tree, or every legitimate rewrite of those
lines interrupts a turn. AST conditions are **not** usable here: matching is
logged but delivery to the model is unreliable, and `repeatMode: once` then
suppresses the rule for the rest of the session.

**Register the trigger.** Add a mapping row in `omp-hooks.md` pointing at the
post hook that already owns the invariant. A trigger adds no validation domain:
it delivers early what the hook proves late.

## Project Rule File Policy

The following structure is repository governance layered over OMP's runtime;
OMP itself permits optional `globs` and does not require this exact layout.
`RULES.md` (top level of `.omp/`, not `rules/`) is this project's sticky rule;
do not duplicate it under `.omp/rules/`.


## Rule File Structure

Every rule file in `.omp/rules/` follows this exact format:

```
---
description: <short description>
globs:
      - <relative path patterns>
alwaysApply: false
---

# <Title>

<content sections follow>
```

### Frontmatter

| Field | Project requirement | Format | OMP runtime note |
|---|---|---|---|
| `description` | Yes | Sentence fragment | Required for rulebook visibility |
| `globs` | Yes for this repository's rulebook rules | Indented list | Optional metadata in OMP; runtime path gate only for TTSR |
| `alwaysApply` | Yes, set to `false` | `false` | OMP supports `true`; this repository reserves sticky guidance for `.omp/RULES.md` |

**Indentation:** globs use 6-space indent from the `globs:` line.

**Naming:** Frontmatter `description` value is matched against rule filenames. The file `backend-domain.md` has `description: Backend domain conventions — …`.

### Content Sections

Rules use Markdown with these section conventions:

| Section | Purpose | Pattern |
|---|---|---|
| `# <Title>` | Main topic | Matches rule name: `backend-domain.md` → `# Backend Domain` |
| `## Adding a New <Domain>` | How-to | Numbered steps or code blocks |
| `## <Topic> Conventions` | Rules | Bullet lists |
| `## Never Do These` | Anti-patterns | Negative bullet list |
| `## <Topic> Pattern` | Examples | Code blocks with language hint |

### Section Ordering

1. **Overview** — brief context (optional, inline after title)
2. **Conventions / Rules** — the actual rules (bulleted list)
3. **Pattern / Example** — code snippets or diagrams
4. **Adding a New …** — procedural how-to (numbered)
5. **Never Do These** — anti-patterns (negative bullets)

### Content Formats

- **Tables**: For API specs, Makefile targets, class schemas. Header: `| Header | Header |` → separator: `|---|---|`.
- **Code blocks**: With language (`bash`, `python`, `tsx`, `yaml`). Include path comments like `// frontend/src/App.tsx`.
- **Bullet lists**: Single-dash `- ` prefix. Sub-items use `- ` with no indent (flat lists).
- **Inline code**: Backtick-wrapped: `` `<name>` ``, `` `make dev` ``.

### Directory Naming

Prefix with the scope layer:

| Prefix | Scope | Examples |
|---|---|---|
| `backend-` | Backend only | `backend-domain.md`, `backend-migrations.md`, `backend-batch.md` |
| `frontend-` | Frontend only | `frontend-makefile.md`, `frontend-code-conventions.md` |
| `omp-` | Harness (.omp/) | `omp-conventions.md`, `omp-hooks.md`, `omp-ast-rules.md` |
| `root-` | Root / project-wide | `root-makefile.md` |
| *(none)* | Cross-cutting (spans root + backend) | `environment.md` — covers root `.env` (docker-compose) and `backend/.env` (Pydantic settings) |

**Cross-cutting exception:** a rule that spans multiple scopes (e.g. root +
backend) omits the prefix — same convention as pre-hooks (`strict-command-routing.ts`
omits `<scope>` when cross-cutting). `check-omp-rules.ts` allows prefix-less
filenames only for rules whose `globs` span more than one top-level directory.

## File Naming

- **lowercase**, hyphen-separated: `backend-domain.md`
- Description (frontmatter) maps to title in content: `backend-domain.md` → `# Backend Domain`
- New rules: create `.omp/rules/<scope>-<name>.md` — nothing else. The rulebook picks it up automatically; do **not** add any `@rules/` entry to `AGENTS.md`.
- Set `globs` to the paths the rule governs — they gate TTSR matching and are shown in the rulebook listing.
- Keep TTSR `condition` for short rules with a narrow trigger. A long workflow rule belongs in the rulebook: TTSR injects the whole body and it stays in the context (measured on the migrations rule — see `omp-hooks.md`).

## Extensions (`.omp/extensions/*.ts`)

Workspace-local extensions auto-load into every omp session started in this
project — every session, headless or interactive, runs the same configuration, no opt-in flag.

- Entry point first: `export default function` before helper functions
  (`check-code-layout` enforces top-down reading order on these files too).
- Node builtins (`node:fs`, `node:path`) need `// @ts-expect-error — Node
  builtin, not project-compiled` above the import (`check-omp-types`).
- English only, like every other harness file.
- Prefer triggers that fire **only when the session is unhealthy** (stalls,
  failing-state finishes). Measured: triggers that cannot tell health from
  sickness (context-size, similarity) fire during productive work and cost
  re-reads that can push a task past its deadline.

## Before the Hook Is Written

A rule states an invariant; the hook makes it mechanical. Before writing the
hook, walk `omp-hooks.md` → *The Measured Failure Classes*: seven ways a check
in this repository kept reporting PASS after it stopped looking. Each has a
question to answer at authoring time and, where possible, a meta-check that
refuses the unanswered form. A rule whose hook can go silently blind documents
an invariant nobody holds.

## Never Do These

- Add rules outside `.omp/rules/` directory, or put a harness-only document in it (that one goes to `.omp/maintainer/`)
- Import rules into `AGENTS.md` via `@rules/...` — rules load dynamically (rulebook + `rule://<name>`)
- Use `alwaysApply: true` — all rules use `false`; sticky needs belong in `RULES.md`
- Name a rule file `RULES.md` — it shadows the sticky `RULES.md`
- Skip `description` field — it must match the rule's scope
- Use 4-space indent for globs — use 6 spaces
- Merge unrelated topics into one rule file
- Write rules for code generated by a scaffold tool — the hook validates the pattern
- Forget to update `globs` when changing the rule's scope
- Scope a workflow-mandating TTSR to `tool:bash` only — a model that hand-writes
  the protected files never triggers it (measured: the migrations rule mandated
  `make migrate-gen` but only fired on bash, so direct writes never saw it);
  cover every tool path that can bypass the workflow, or enforce it in a pre hook

## Rule delivery channels

Domain rules live in `.omp/rules/` and are **never** imported here. There are
exactly three delivery channels, and only one of them puts a rule body in front
of the model on its own:

| Channel | Frontmatter | What actually reaches the model |
|---|---|---|
| Rulebook | `description` + `globs` | Only the line `- <name> (<globs>): <description>`. The body is read on demand via `rule://<name>` |
| Always-apply | `alwaysApply: true` | Full body in every session's system prompt — capped at 2 rules by `check-omp-rules` |
| TTSR trigger | `condition` (regex) + `scope` + `interruptMode` | Full body injected the moment a matching stream appears — an edit is aborted before it lands |

**`globs` do not deliver anything.** Editing a file that matches a rule's globs
injects nothing: measured, and stated in the harness docs (`globs` "is not used
to automatically select rulebook rules"). On a TTSR rule, `globs` is only a path
gate. So a rulebook rule is documentation of an invariant that a hook enforces
mechanically — the enforcement is the hook (`make verify`), never the listing.

`.omp/RULES.md` (not `rules/`) is the sticky always-apply rule.

Naming: `<scope>-<name>.md` (e.g. `backend-domain.md`). Adding a rule = creating
the file only; no `@rules/` entry here. A TTSR trigger additionally needs a row
in the `omp-hooks.md` mapping table pointing at the hook that owns the invariant,
and `omp ttsr test` proof that it fires on the construct and stays quiet on prose.
