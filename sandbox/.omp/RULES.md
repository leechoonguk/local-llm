# Sticky Rules

## Session Safety

Never modify `AGENTS.md` or any `.omp/` file without explicit user request.
Never commit or push unless the user explicitly asks.

## Harness Integrity

When modifying the harness (`.omp/` files, hooks, rules, MCP/LSP config), always reference OMP official documentation (`omp://`) first. The harness is the backbone of your development workflow — changes here affect every session. Read `omp://` docs (settings, hooks, rules, tools, SDK) to understand current behavior before touching anything. Never guess how the harness works; verify against the official guide.

## Workflow

Before creating or editing files in an area, read that area's rulebook entries
via `rule://<name>` — they are listed in the system prompt with their globs.
Discovering requirements up front is faster than rediscovering them one verify
failure at a time. When a verify failure names a rule area, read that rule
before retrying.

Keep the todo list stateful while debugging: after each verification run, record
which check is failing and the next single step — it is the task's memory across
context resets and compactions.
When you finish a todo item, call `progress_note` with what you would need to continue
cold — done items, changed files, decisions, the contracts you learned, what remains,
the next step, what is still red. The next context reset keeps that note and drops the rest.

An additive task must not wipe existing code: prefer targeted edits over
full-file rewrites of existing files, and never truncate a file with `>`.
Never replace an existing import line with yours — add it alongside; existing
imports register models and behavior other code depends on. Never strip an
existing `with`/`try` wrapper while keeping the code it wraps.

Run the verification after wiring each layer or file group, not only at the
end — failures discovered early are cheaper than one pile at the finish.
Verify by unit while working: the tests, `make lint`, `make typecheck` or the
`make check-*` that cover what changed — `make check-changed` runs exactly the
checks whose scope covers your changed files, so you do not have to guess which,
and runs the lint and typecheck of the changed subtree with them.
Do not run the full root `make verify` during work — it runs once, after the
work is handed off.
Before declaring work done, two things must be green after your last change: the
unit checks covering it (tests, `make lint`, `make typecheck`) **and** `make check-changed`.
Tests passing is not finishing — contracts, naming, wiring and orphaned code are only
seen by the check-* rules, and only `make check-changed` knows which of them cover your files.

Read with intent: open the sibling files a step needs in one turn, not one per turn, and read a
large file by the range you need (a class, a route block) rather than whole. Every read stays in
the context for the rest of the session; a context that fills in the first ten minutes gets
compacted, and what was compacted is what you will later get wrong.

Rulebooks are long — `backend-agent.md` alone is twelve hundred lines, a quarter of the context
window. Never page through a whole rulebook: list its sections first (`grep -n '^## ' .omp/rules/<name>.md`),
then read only the sections the step needs, by line range (`.omp/rules/<name>.md:1049-1073`). A section you
need again later is cheaper to re-read by its range than the whole file was to keep.

Before the first edit of a step, write the plan in one paragraph: which files, in which order,
and what each test will assert. When a check or test goes red, name the cause in one sentence
before changing anything — a red fixed without a cause comes back.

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

## Working pattern

- 작업 중 검증은 바뀐 단위만 돌린다(해당 pytest 파일·`make lint`·`make typecheck`·해당 `make check-*`). 어느 check 가
  해당하는지는 `make check-changed` 가 고른다 — 바뀐 파일을 범위로 선언한 훅의 검사만 돈다(전체 스위트 `check-verify` 제외)
  — 바뀐 서브트리의 lint·typecheck 도 같이 돈다.
  **마감은 둘 다 초록일 때다**: 마지막 변경을 덮는 단위 검증 **그리고** `make check-changed`. 테스트 초록은 마감이 아니다 —
  계약·명명·배선·고아 코드는 check-* 만 본다.
  루트 전수 검증 `make verify` 는 작업을 넘긴 뒤 한 번 돈다.
- 읽기는 한 턴에 묶는다: 한 단계에 필요한 형제 파일들을 한 턴에 열고, 큰 파일은 필요한 범위(클래스·라우트 블록)만 읽는다.
  읽은 것은 세션 끝까지 컨텍스트에 남는다 — 10분 만에 창이 차면 압축이 돌고, 압축된 것이 나중에 틀리는 것이다.
- 한 단계의 첫 편집 전에 계획을 한 단락으로 적는다(어느 파일을 어떤 순서로, 각 테스트가 무엇을 단언할지).
  빨강이 나면 고치기 전에 원인을 한 문장으로 적는다 — 원인 없이 고친 빨강은 돌아온다.
- 한 계층이 서면 그 계층의 테스트를 곧바로 쓴다. 끝에 몰아서 쓰지 않는다.
- 마이그레이션은 프로젝트의 생성 명령으로만, 실제 메시지를 붙여 만든다.
- 배선 파일(import·라우터 등록·DI 별칭)에 이미 다른 항목이 있으면 **나란히 추가**한다. 기존 줄을 교체하지 않는다.
- 검증 출력은 그대로 읽는 것이 기본이다. `make … | tail` 처럼 걸러 보면 `strict-command-routing` 이 출력을 모은 뒤 거르고
  make 의 종료코드를 돌려준다 — 걸러진 줄에 실패 줄이 빠질 수 있으니, 빨강이면 거르지 않고 다시 읽는다.
- 빨강의 원인을 적을 때는 근거를 인용한다 — 컴파일러 오류의 줄·열, 실패한 단언, 응답 본문. 줄·열을 읽기 전에 세운 가설이
  가장 오래 헛돈다.
- 작업의 진입점이 부르는 코드만 쓴다. 명세가 말하지 않는 입력을 위한 분기나 아무도 부르지 않는 메서드는 커버리지 문턱이
  테스트를 요구하는 죽은 코드다 — 쓰지 않는다.
- 자기가 넣은 시드가 CHECK 제약 위반으로 실패하면 틀린 것은 값이다. 기준선 마이그레이션의 제약을 넓혀 맞추지 않는다 —
  허용 값은 그 제약과 해당 규칙서가 말한다.
- 검증을 언제 처음 돌리느냐보다 **어떤 순서로 쌓느냐**가 결과를 가른다. 시계를 보지 말고 계층 단위로 확인한다.

## Subagents

이 워크스페이스는 **로컬 모델 한 슬롯**으로 돌아간다. 서브에이전트(`task` 도구)를 띄우면 같은 GPU를 나눠 쓰게
되어 본 작업이 그만큼 멈추고, 새 에이전트는 이 규칙서와 훅 계약을 처음부터 다시 읽어야 한다. 그래서 모든 작업은
현재 에이전트가 직접 한다 — `strict-no-subagents` 가 이를 집행한다. 병렬이 필요하면 도구 호출을 한 턴에 묶는다.
