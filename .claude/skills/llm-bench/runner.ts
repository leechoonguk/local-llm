/**
 * llm-bench 2단계 러너 — sandbox/ 에서 로컬 모델에게 실제 과제를 시키고 게이트로 채점한다.
 *
 * 피험자는 `sandbox/`(batch/user/integration 코어 + 가공 library 도메인 + 에이전트 서브시스템의 baseline, 포트 분리)에서 돈다.
 * sandbox 는 git 저장소가 아니다 — local-llm 저장소가 파일을 추적하고, 원복은 부모 저장소의
 * `git checkout -- sandbox && git clean -fdq sandbox` 다. 임시 git 은 만들지 않는다.
 * 트리 위치는 env `LLM_BENCH_SANDBOX`(기본 `sandbox`, `.claude/hooks/lib/sandbox.ts`)로 바꿀 수 있다 —
 * `make new-sandbox` 복제본을 워크스페이스 안에 두고 부모 저장소가 추적할 때만 성립한다.
 *
 * 과제는 일곱이고 **모양이 같다**: 전부 빈 곳에 새 기능을 더한다(`shape: "greenfield"`). 목록과 난이도
 * 사다리는 `SKILL.md`, 계약은 `.claude/rules/bench-tasks.md`.
 *
 * 전부 **발명 과제**다 — 정답이 이 레포 역사에 존재한 적이 없다. 2026-09-24 에 마지막 도려내기 과제
 * (`integration`, 식품안전나라 C005)를 은퇴시키면서 `reference/`(매니페스트·역패치·정답 사본)도 함께
 * 지웠다. 두 가지 이유였다: 실제 포털의 실제 서비스라 제품이 언제든 구현할 수 있었고(그러면 정답이
 * 기준선이 되어 과제가 죽는다), 시드만 하고 멈추는 그 모양이 `check-backend-ledger` 의
 * "시드된 페이징 오퍼레이션은 어느 잡의 Feed 여야 한다" 와 충돌해 **완수하면 게이트가 빨개졌다**.
 * 연동 축은 이제 `ledger` 과제가 가공 포털로 통째로 잰다.
 *
 * 사용:
 *   node .claude/skills/llm-bench/runner.ts --dry-run                          # 세팅→채점→원복만, 모델 없이
 *   node .claude/skills/llm-bench/runner.ts --model omlx/Qwen4-35B-A3B-oQ4e-mtp --campaign omlx-qwen4
 *   node .claude/skills/llm-bench/runner.ts --models a,b --campaign <name> --timeout 2700 [--restart-omlx]
 *   node .claude/skills/llm-bench/runner.ts --matrix                           # DEFAULT_MODELS
 *   node .claude/skills/llm-bench/runner.ts --model <id> --task a,a,a --campaign <name> --stop-on-fail   # 정답 아닌 행에서 캠페인 중단(exit 3)
 *   node .claude/skills/llm-bench/runner.ts --revert-only                      # 중단된 셀 뒤처리
 */
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { homedir, tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { SANDBOX_DIR, pruneLeftoverDirs, sandboxRel } from "../../hooks/lib/sandbox.ts";
import { formatOmpRev, liveCellPids, readOmpRev, resolveOmpBin } from "../../hooks/lib/ompx.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
const WORKSPACE = resolve(HERE, "..", "..", "..");
// 피험자 트리 위치는 한 곳(`.claude/hooks/lib/sandbox.ts`, env LLM_BENCH_SANDBOX)에서만 읽는다.
const SANDBOX = join(WORKSPACE, SANDBOX_DIR);
const BENCH = join(WORKSPACE, "bench");
const TASKS_DIR = join(HERE, "tasks");
const SESSIONS = join(homedir(), ".omp", "agent", "sessions");
/**
 * 셀 산출물 보관소(2026-10-23 사용자 결정) — 원복은 피험자가 쓴 것을 지우므로, 채점 뒤 원복 전에 작업 트리를
 * 셀 단위로 남긴다(패치·새 파일 사본·파일 목록·게이트 원문). 사후 품질 검토(레퍼런스 대조·숨은 테스트)는 이 위에서
 * 한다. bench/ 는 결과만 두는 플랫 디렉터리라, 훅로그와 같은 레포 밖 로그 자리에 둔다. 캠페인별 하위 디렉터리.
 */
const CELL_ARCHIVE = join(homedir(), ".omp", "agent", "logs", "bench-cells");
let archiveCampaign = "adhoc";
/** grade() 가 돈 루트 게이트의 전체 출력과, 빨간 스위트를 다시 돌린 원문 — 행에는 요약만 남고 원문은 보관소로 간다. */
let lastGateOut = "";
let lastSubGates: Record<string, string> = {};
/** 스위트 원문에서 원인을 가리키는 줄 — check-verify 의 DIAGNOSTIC_LINE 에 pytest 요약·커버리지 임계를 더했다. */
const CAUSE_LINE = /FAILED|ERROR|error:|Error:|error TS|Coverage failure|fail-under|assert|make: \*\*\*|^E\s|short test summary/;
const OMLX_URL = "http://127.0.0.1:9090";

interface Task {
  /** 과제의 모양. 지금은 둘 다 `greenfield` 다 — 빈 곳에 새 기능을 더한다.
   *  예전에는 integration 만 `reproduce`(정답을 지우고 재현) 였는데, 정답이 트리에 있어야 성립하는 모양이라
   *  채점이 뒤집히고(아무것도 안 하면 만점) VCS 로 되살리는 지름길이 생겼다. 두 과제를 같은 모양으로 맞췄다. */
  shape: "greenfield";
  spec: string;
  /** 이 과제의 정답을 대표하는 경로들. 셀 시작 시점에 피험자 트리에 **없어야** 한다.
   *  매니페스트 없는 발명 과제의 유일한 기계 장치다 — `check-bench-tasks` 가 전수로 확인한다. */
  absent: string[];
  /** 레퍼런스 정답의 이름 — `reference/<이름>.manifest.json`. 있으면 `check-bench-tasks` 가 `expect` 를
   *  그 매니페스트의 added+modified 와 대조한다(과제를 한 번 직접 풀어 얻은 실측, 2026-09-24). */
  reference?: string;
  expect: number;
  capS: number; // 과제별 기본 캡(초) — --timeout 이 있으면 그것이 전역 우선한다. 2026-09-01 캘리브레이션 실측 근거는 각 항목 주석
  prompt: (spec: string) => string;
  /** 프롬프트 체인(`BENCH_CHAIN=1`, 2026-10-25): 같은 기능을 단계로 나눈 프롬프트들. 단계마다 **새 omp 세션**을 같은
   *  트리에서 띄운다 — 다음 단계는 앞 단계 피험자 자신의 산출물 위에서 시작한다(레퍼런스를 깔지 않는다). 채점·기대
   *  산출물은 한 덩어리 셀과 같다. todo 로 쪼개도 컨텍스트는 한 세션에 쌓여 압축·재프리필이 큰 셀의 시간을 먹었다
   *  (oQ4e-mtp 14 파일 이상 과제 0/8, 셀당 압축 2회). 08-28 의 "2단계 분해"(한 세션 안 계획/실행 분리)와 다른 축이다. */
  steps?: Array<(spec: string) => string>;
}

/** 체인 단계의 머리말 — 단계 위치, 앞 단계는 이미 트리에 있다는 것, 뒤 단계는 손대지 않는다는 것. */
function chainStep(k: number, n: number, feature: string, later: string, body: string): string {
  const before = k > 1 ? ` Steps 1–${k - 1} are already done in this tree by an earlier session: build on them, do not redo or rewrite them.` : "";
  const after = k < n
    ? `\n\nLater steps add ${later}. Checks and tests may still name those missing pieces — they are not yours; stop when this step is done and everything this step touched is green.`
    : "";
  return `This is step ${k} of ${n} of one feature: ${feature}.${before}${after}\n\n${body}`;
}

// 피험자의 마감 문구 — 모든 과제가 같은 말을 쓴다(2026-10-22 단위 검증 정책, SKILL.md "프롬프트 단위 사용").
const FINISH = `Verify each layer as you finish it with the tests or checks that cover it (the affected pytest files,
   \`make lint\`, \`make typecheck\`, the relevant \`make check-*\`). Do not run the full root \`make verify\` —
   it runs once after you hand the work off, and that run is the grade.`;

// 2026-10-23 재정의(P6a): 다섯 과제가 식품 기준선 위에 서 있었다 — sandbox 일반화(식품 삭제·library 도메인·
// 에이전트 서브시스템)로 형제 경로·정답 이름이 전부 무효가 됐다. 축은 그대로 두고 형제를 library 로 옮겼고,
// 에이전트 과제 둘을 더했다. `expect` 는 **계획값**이다 — 레퍼런스 정답(`reference/<task>.manifest.json`)은
// 다음 단계(P6b)에서 풀어 캡처한다(`capture-reference.ts`). 그 전까지 `check-bench-tasks` 는 과제마다
// "reference not captured yet" 으로 빨갛고, 러너는 매니페스트 없는 과제의 실셀을 거부한다.
const TASKS: Record<string, Task> = {

  derived: {
    shape: "greenfield",
    spec: "derived_spec.md",
    reference: "derived",
    absent: ["backend/app/models/library/title_shortage.py", "backend/app/services/library/title_shortage.py"],
    expect: 23, // 실측(2026-10-23 레퍼런스, reference/derived.manifest.json): 신규 6 + 수정 17
    capS: 4800, // 2026-11-01 재보정(초록 59셀 최대의 1.3~1.7배 — 역사상 잘렸을 초록은 r7 원장 124.7분 하나; 이전 값과 근거는 git 이력)
    prompt: (spec) => `Add the \`library_title_shortage\` derived table to this repository — it is not there yet.

1. Read the ledger skill first: .omp/skills/ledger/SKILL.md — its "Derived tables" section, and rule://backend-ledger.
   A derived table is a function of the ledgers, rebuilt whole by \`derive_library_tables\`, never fed by its own walk.
2. Read ${spec} — that is the requirement; what the table holds and how it is computed are fixed there.
3. Model your work on the existing sibling derivation \`library_title\`, which reads the same three ledgers:
   backend/app/models/library/title.py, its service's \`rebuild_title\` (LedgerStage + scan_table) in
   backend/app/services/library/title.py, its table in backend/alembic/versions/1_create_baseline_schema.py,
   its \`Derivation\` entry in backend/app/batch/derive_library_tables.py, and its tests
   backend/tests/services/library/test_title.py and backend/tests/batch/test_derive_library_tables.py.
4. The ledgers it reads are already there and already filled by their own jobs — do not add a feed,
   a job or a schedule row, do not write to a ledger, and do not read another derived table.
5. Every derived table is a query entity of the chat agent (rule://backend-agent, "Tool Contract"), so the
   table is also declared as the entity \`title_shortage\`. The sibling in that layer is \`holding\`:
   backend/app/schemas/library/holding.py (its ENTITY and four classes), backend/app/repositories/library/holding.py,
   the entity reads in backend/app/services/library/holding.py, its lines in backend/app/schemas/library/query.py,
   backend/app/dependencies/entity.py, backend/app/dependencies/query.py, backend/app/dependencies/services.py and
   backend/app/services/library/relation.py, its routes in backend/app/routers/agent_library.py, its tools in
   backend/app/agent/tools/library.py, its blocks in api/agent_library.http, its type in frontend/src/types/library.ts,
   and backend/tests/api/test_agent_library.py. Do not touch the agent harness (backend/app/agent/harness/,
   backend/app/agent/reads/).
6. Deliverables: the derived table (model, rebuild, migration, Derivation, two registrations, tests) and its
   entity layer — the spec lists all twenty-three files.
7. ${FINISH}`,
    steps: [
      (spec) => chainStep(1, 3, "the `library_title_shortage` derived table", "its query entity (step 2) and its agent tools, request blocks and type mirror (step 3)",
        `Add the derived table itself — it is not there yet.

1. Read the ledger skill first: .omp/skills/ledger/SKILL.md — its "Derived tables" section, and rule://backend-ledger.
   A derived table is a function of the ledgers, rebuilt whole by \`derive_library_tables\`, never fed by its own walk.
2. Read ${spec} — that is the requirement; what the table holds and how it is computed are fixed there.
3. Model your work on the existing sibling derivation \`library_title\`, which reads the same three ledgers:
   backend/app/models/library/title.py, its service's \`rebuild_title\` (LedgerStage + scan_table) in
   backend/app/services/library/title.py, its table in backend/alembic/versions/1_create_baseline_schema.py,
   its \`Derivation\` entry in backend/app/batch/derive_library_tables.py, and its tests
   backend/tests/services/library/test_title.py and backend/tests/batch/test_derive_library_tables.py.
4. The ledgers it reads are already there and already filled by their own jobs — do not add a feed,
   a job or a schedule row, do not write to a ledger, and do not read another derived table.
5. This step's deliverables: the model, the rebuild in its service, the migration, the \`Derivation\` entry, the
   two registrations (backend/alembic/env.py, backend/tests/conftest.py) and the tests of the rebuild and the job.
6. ${FINISH}`),
      (spec) => chainStep(2, 3, "the `library_title_shortage` derived table", "its agent tools, request blocks and type mirror (step 3)",
        `The derived table \`library_title_shortage\` is in the tree. Declare it as the query entity \`title_shortage\` —
every derived table is a query entity of the chat agent (rule://backend-agent, "Tool Contract").

1. Read rule://backend-agent "Tool Contract", then ${spec} — that is the requirement.
2. The sibling in that layer is \`holding\`: backend/app/schemas/library/holding.py (its ENTITY and four classes),
   backend/app/repositories/library/holding.py, the entity reads in backend/app/services/library/holding.py,
   its lines in backend/app/schemas/library/query.py, backend/app/dependencies/entity.py,
   backend/app/dependencies/query.py, backend/app/dependencies/services.py and
   backend/app/services/library/relation.py, its routes in backend/app/routers/agent_library.py, and
   backend/tests/api/test_agent_library.py. Do not touch the agent harness (backend/app/agent/harness/,
   backend/app/agent/reads/).
3. This step's deliverables: the schema, the repository, the entity reads, those registrations, the routes and
   their tests, and the existing tests that enumerate the entities.
4. ${FINISH}`),
      (spec) => chainStep(3, 3, "the `library_title_shortage` derived table", "",
        `The derived table \`library_title_shortage\` and its query entity \`title_shortage\` (schema, repository, reads,
routes, tests) are in the tree. Finish the entity's agent surface.

1. Read rule://backend-agent "Tool Contract", then ${spec} — that is the requirement.
2. The sibling is \`holding\`: its tools in backend/app/agent/tools/library.py, its lines in
   backend/app/agent/domains/library.py, its blocks in api/agent_library.http and its type in
   frontend/src/types/library.ts. Do not touch the agent harness (backend/app/agent/harness/,
   backend/app/agent/reads/).
3. ${FINISH}
   \`make check-backend-agent\` is the check that holds the tools to the routes.`),
    ],
  },
  probe: {
    shape: "greenfield",
    spec: "probe_spec.md",
    reference: "probe",
    absent: ["backend/app/batch/purge_old_integration_calls.py"],
    expect: 7, // 실측(2026-10-23 레퍼런스, reference/probe.manifest.json): 신규 3 + 수정 4
    capS: 1800, // 2026-11-01 재보정(초록 59셀 최대의 1.3~1.7배 — 역사상 잘렸을 초록은 r7 원장 124.7분 하나; 이전 값과 근거는 git 이력)
    prompt: (spec) => `Add the \`purge_old_integration_calls\` batch job to this repository — it is not there yet.

1. Read the batch rule first: .omp/rules/backend-batch.md — the job/registry/seed-row chain it defines
   is the deliverable.
2. Read ${spec} — that is the requirement; the policy and the seed row values are fixed there.
3. Model your work on the existing sibling job \`purge_old_batch_runs\`:
   backend/app/batch/purge_old_batch_runs.py, its BATCH_JOBS registry entry in backend/app/core/scheduler.py,
   the seed migration that inserts its batch_schedule row (backend/alembic/versions/3_seed_batch_schedules.py),
   and backend/tests/batch/test_purge_old_batch_runs.py.
4. Unlike that sibling, the layers this job needs do not exist yet: \`IntegrationCallRepository\`
   (backend/app/repositories/integration/call.py) can neither find old rows nor delete one. Add exactly those
   two capabilities — in the repository, exposed through \`IntegrationCallService\`
   (backend/app/services/integration/call.py). The job composes services and never opens a transaction itself.
5. Deliverables: the repository and service methods with their tests (backend/tests/services/integration/test_call.py),
   the job module, the registry entry, a new seed migration for the batch row, and the job test.
6. ${FINISH}`,
  },
  syncboard: {
    shape: "greenfield",
    spec: "syncboard_spec.md",
    reference: "syncboard",
    absent: ["frontend/src/pages/SyncBoardPage.tsx", "frontend/src/sections/batch/BatchSyncBoard.tsx"],
    expect: 10, // 실측(2026-10-23 레퍼런스, reference/syncboard.manifest.json): 신규 3 + 수정 7
    capS: 1500, // 2026-11-01 재보정(초록 59셀 최대의 1.3~1.7배 — 역사상 잘렸을 초록은 r7 원장 124.7분 하나; 이전 값과 근거는 git 이력)
    prompt: (spec) => `Add a \`syncboard\` (원장 동기화 현황판) screen to this repository — it is not there yet.
This task is frontend only: every API it needs is already published.

1. Read the frontend rules first: .omp/rules/frontend-domain.md, .omp/rules/frontend-screens.md and
   .omp/rules/product-areas.md.
2. Read ${spec} — that is the requirement, including which existing endpoints the screen reads.
3. Model every file on the existing \`batch\` domain: frontend/src/pages/BatchPage.tsx,
   frontend/src/sections/batch/BatchRunsDialog.tsx (its table, its status colours, its ClippedText cells),
   frontend/src/lib/api/hooks/useBatch.ts (\`useBatchFailureFeed\` reads many schedules at once) — and
   wire it everywhere batch is wired: frontend/src/routes/paths.ts, the App route (frontend/src/App.tsx),
   the dashboard navigation (frontend/src/layouts/dashboard/config-navigation.tsx), and BOTH locales.
4. Reuse \`batchService\` and frontend/src/types/batch.ts. A second service file, a new endpoint entry or a
   duplicated type means you have solved a different problem than the one asked.
5. Do not add, edit or delete a single file under backend/. The screen is complete when an operator
   can reach it from the navigation and read last night's outcome per sync job.
6. ${FINISH}`,
  },
  ledger: {
    shape: "greenfield",
    spec: "ledger_spec.md",
    reference: "ledger",
    absent: ["api/integration.search-parking-lot.http", "backend/app/models/fleet", "backend/app/batch/sync_fleet_ledger_parking_lot.py"],
    expect: 33, // 실측(2026-10-23 레퍼런스, reference/ledger.manifest.json): 신규 29 + 수정 4
    capS: 7200, // 2026-11-01 재보정(초록 59셀 최대의 1.3~1.7배 — 역사상 잘렸을 초록은 r7 원장 124.7분 하나; 이전 값과 근거는 git 이력)
    prompt: (spec) => `Add the 공영주차장 feed of the 도시 모빌리티 포털 (provider \`city-mobility-portal\`,
operation \`search-parking-lot\`), the ledger it fills, and the new \`fleet\` domain that holds both
that ledger and a hand-edited contract table to this repository — none of it is there yet.

1. Read both skills, in this order: .omp/skills/integration/SKILL.md, then .omp/skills/ledger/SKILL.md.
   The second begins exactly where the first ends.
2. Read \`${spec}\` — the measurement is already done, do NOT call any live API. The portal's own numbers
   (its page ceiling, its end codes, its column widths) are in that file and differ from the library portal's.
3. This portal is new: seed the provider row and its \`access-key\` secret. Do not reuse an existing
   provider, and do not touch the library domain.
4. Model the seeding half on the library portal: its provider and secret seeds
   (backend/alembic/versions/4_seed_library_union_portal_integration_provider.py and
   backend/alembic/versions/5_seed_library_union_portal_integration_secret.py), one of its operations' two seeds
   (backend/alembic/versions/6_seed_library_title_integration_operation.py and
   backend/alembic/versions/7_seed_library_title_integration_field.py), api/integration.search-library-title.http and
   backend/tests/core/fixtures/integration/search-library-title.json — and the ledger half on
   backend/app/models/library/ledger_title.py, backend/app/schemas/library/ledger_title.py,
   backend/app/services/library/ledger_title.py, the portal dialect backend/app/schemas/library_portal.py,
   and backend/app/batch/sync_library_ledger_title.py with its tests
   (backend/tests/batch/test_sync_library_ledger_title.py, backend/tests/services/library/test_ledger_title.py).
5. The ledger lives in a new \`fleet\` domain: its own package under models, schemas, repositories, services
   and tests. A ledger alone does not make a domain here — the domain rule wants one table people edit, so the
   domain also gets \`fleet_parking_contract\` (a 5-layer CRUD table, modelled on the \`batch\` schedule
   sub-domain: backend/app/models/batch/schedule.py and its siblings; the spec fixes its columns). A model no
   registry imports is a table the running app cannot query — wire both models where the library models are wired.
6. One job walks one ledger: register it in BATCH_JOBS **and** in JOB_PROVIDERS, and seed its batch_schedule row.
7. The deliverables are listed at the end of \`${spec}\` — thirty-three files.
8. Verify as soon as the seed migrations and the model exist — the migration and integration checks
   (\`make check-backend-migrations\`, \`make check-backend-integration-configuration\`) and their tests —
   fixing everything they report before you go on. Then:
   ${FINISH}`,
  },

  vehicle: {
    shape: "greenfield",
    spec: "vehicle_spec.md",
    reference: "vehicle",
    absent: ["backend/app/models/vehicle.py", "frontend/src/pages/VehiclePage.tsx", "frontend/src/sections/vehicle"],
    expect: 31, // 실측(2026-10-23 레퍼런스, reference/vehicle.manifest.json): 신규 16 + 수정 15
    capS: 4500, // 2026-11-01 재보정(초록 59셀 최대의 1.3~1.7배 — 역사상 잘렸을 초록은 r7 원장 124.7분 하나; 이전 값과 근거는 git 이력)
    prompt: (spec) => `Add a \`vehicle\` (업무 차량) CRUD domain to this repository — backend AND the screen for it.

1. Read the domain rule first: .omp/rules/backend-domain.md — follow it, including its
   Build order (each step verifies its own layer; the exemplar for each artifact is
   chosen by the domain's properties, as that rule and rule://backend-api-http define).
2. Read ${spec} — that is the requirement.
3. Model your work on the existing sibling \`batch\` **schedule** sub-domain:
   backend/app/models/batch/schedule.py, backend/app/schemas/batch/schedule.py,
   backend/app/repositories/batch/schedule.py, backend/app/services/batch/schedule.py,
   backend/app/routers/batch.py, backend/tests/api/test_batch.py,
   backend/tests/{repositories,services}/batch/test_schedule.py, api/batch.http.
   Vehicle is a FLAT domain — single files (models/vehicle.py 등), not a package.
4. Reuse the existing authentication dependency and the existing pagination convention.
   Do not add a new auth mechanism and do not seed a new account.
5. Backend deliverables: the five domain layers, the dependency wiring and router registration,
   the Alembic migration for the table, the request file, and the tests the sibling has.
6. Frontend deliverables — the spec's Screen section. Read .omp/rules/product-areas.md first:
   the navigation group a domain joins decides the screen's shape. Model the plumbing on the
   batch domain (frontend/src/types/, frontend/src/lib/api/services/, frontend/src/lib/api/hooks/,
   frontend/src/pages/) and the screen on frontend/src/sections/user/UserList.tsx, then wire it (App route,
   endpoints.ts, queryKeys.ts, routes/paths.ts, dashboard navigation, BOTH locales). The published routes
   need a browser caller — the frontend contract check fails otherwise.
7. Finish the backend before you start the frontend: verify it with the backend tests and checks that cover it
   (\`make check-backend-api-http\` among them), fixing everything they report first. Then the frontend
   (\`make check-frontend-contract\` among them).
8. ${FINISH}`,
    // 과제 텍스트 v1.5(2026-10-23): 식품 삭제·library 일반화 뒤 형제 경로 재확인(전부 실재), test_seed_api_actor
    // 지시 삭제(그 테스트는 이제 http 파일을 스스로 찾아 검사한다 — 손으로 더할 목록이 없다), 마감을 단위
    // 검증 문구로 통일(중간 `make -C backend verify` 지시 철회).
    // v1.4(2026-09-24): 레퍼런스 풀이로 스펙이 하네스와 두 곳에서 충돌함을 확인 —
    // (1) product-areas: 새 도메인은 영역 셋 중 하나에 들어가고 차량은 record(행이 곧 폼, FormDialog 금지)
    // 인데 스펙은 'list + form dialog' 를 요구했다, (2) 고유 열의 http 값은 {{$guid}}(36자)여야 하는데
    // 번호판 상한이 20자였다. 스펙을 하네스에 맞추고 화면 예시를 UserList 로 바꿨다 — 옛 notice 초록률
    // (n=16, 1)과 직접 비교하지 않는다.
    // v1.3(2026-09-03): batch 가 패키지로 재구조화돼 예시 경로를 schedule 서브도메인으로 갱신.
    // v1.2(2026-09-02): 중간 풀게이트 1회 명시(최적 레시피 셀이 첫 풀게이트 87분으로 TO) — v1.5 에서 철회.
    // v1.1(2026-08-28): seed_api_actor 기대를 스펙에 명시 — v1.5 에서 철회(테스트가 자동 탐지로 바뀜).
  },

  "agent-tool": {
    shape: "greenfield",
    spec: "agent-tool_spec.md",
    reference: "agent-tool",
    absent: ["backend/app/services/library/availability.py", "backend/tests/services/library/test_availability.py"],
    expect: 13, // 실측(2026-10-23 레퍼런스, reference/agent-tool.manifest.json): 신규 2 + 수정 11
    capS: 3300, // 2026-11-01 재보정(초록 59셀 최대의 1.3~1.7배 — 역사상 잘렸을 초록은 r7 원장 124.7분 하나; 이전 값과 근거는 git 이력)
    prompt: (spec) => `Add the chat agent's first \`detail\` tool, \`library_get_title\`: one title's lending state in one object
the model reads directly — the title row, every branch holding it (lendable first), and two counts no single
row holds. It is not there yet.

1. Read the agent rule first: .omp/rules/backend-agent.md — "Tool Contract", "Tool Kinds" (the \`detail\` row),
   "Tools Are The Agent API" and "Adding A New Tool". This is a declared tool over an agent API route, not a
   control tool and not a query entity.
2. Read ${spec} — that is the requirement; the tool, route, schema, service and field names and what the two
   counts compute are fixed there.
3. The siblings: the title row and its screen detail in backend/app/schemas/library/title.py
   (\`LibraryTitleReadResponse\`, \`LibraryTitleDetailReadResponse\`), the holding row in
   backend/app/schemas/library/holding.py, the two repositories backend/app/repositories/library/title.py and
   backend/app/repositories/library/holding.py, a service that is no table's own in
   backend/app/services/library/relation.py, the service dependencies in backend/app/dependencies/services.py,
   the agent routes in backend/app/routers/agent_library.py (\`/title/{library_title_id}/holdings\` is the edge
   beside the route you add), the declared tools and the \`TITLE_ID\` value source in
   backend/app/agent/tools/library.py, the glossary backend/app/engine/glossary.py, the request file
   api/agent_library.http, the type mirror frontend/src/types/library.ts, and the tests
   backend/tests/services/library/test_title.py, backend/tests/api/test_agent_library.py and
   backend/tests/agent/roles/test_chat.py (a chat turn on a ScriptedModel, backend/tests/agent/scripted.py).
   backend/tests/agent/tools/test_library.py already runs over every declared tool — do not add a copy of it.
4. Do not touch the agent harness (backend/app/agent/harness/, backend/app/agent/reads/) and do not add a module
   under backend/app/agent/: a declared tool is offered by name and its unknown id is already refused.
5. ${FINISH}
   \`make check-backend-agent\` is the check that holds the tool to its route.`,
  },

  "agent-role": {
    shape: "greenfield",
    spec: "agent-role_spec.md",
    reference: "agent-role",
    absent: ["backend/alembic/versions/15_add_summary_agent_prompt_code.py", "backend/alembic/versions/16_seed_summary_agent_prompt_rule.py"],
    expect: 14, // 실측(2026-10-23 레퍼런스, reference/agent-role.manifest.json): 신규 2 + 수정 12
    capS: 3600, // 2026-11-03 재보정(초록 최대 2399s(r22)의 1.5배 — 2700 은 1.13배로 규약 밖이었고, 10라운드 중 4번이 제품 코드 31/31 초록인 채 캡에 닿거나 멈췄다; 이전 값과 근거는 git 이력)
    prompt: (spec) => `Add a \`SUMMARY\` role to the background report: a \`summarizer\` subagent the report writer hands a bound
result to, which reads it and answers with a short interpretation in words. It is not there yet.

1. Read the agent rule first: .omp/rules/backend-agent.md — "Adding A Role (Agent Or Subagent)", "Agent Prompts"
   and "Background Reports" — then .omp/rules/backend-migrations.md, "A CHECK Body Is Invisible To Alembic".
2. Read ${spec} — that is the requirement; the code, the subagent's name, its tools, its call limit and the
   two migration file names are fixed there.
3. The sibling is the collector: its constant and its \`subagent(...)\` in backend/app/agent/roles/report.py,
   \`collector_prompt\` and \`assembled_prompt\` in backend/app/agent/roles/prompt.py, the way
   backend/app/agent/roles/runner.py reads its active row, its wording in
   backend/alembic/versions/13_seed_agent_prompt_rules.py, the code's closed vocabulary in
   backend/app/models/agent/prompt.py, backend/app/schemas/agent/prompt.py, frontend/src/types/agent.ts,
   frontend/src/sections/agent/AgentFormDialog.tsx and both locales, and its tests in
   backend/tests/agent/roles/test_runner.py (a whole report run on a ScriptedModel, backend/tests/agent/scripted.py),
   backend/tests/agent/roles/test_prompt.py and backend/tests/agent/roles/test_report.py.
4. Apply each new revision at once (\`make migrate\`): the domain check compares the model's CHECK with the
   running database.
5. ${FINISH}
   \`make check-backend-agent\` and \`make check-backend-migrations\` are the checks that hold this change.`,
    steps: [
      (spec) => chainStep(1, 2, "a `SUMMARY` role for the background report (a `summarizer` subagent)", "the role's runtime — its prompt, the subagent in the report and the runner's read (step 2)",
        `Add the code \`SUMMARY\` to the agent prompt vocabulary and seed its prompt row — it is not there yet.

1. Read the agent rule first: .omp/rules/backend-agent.md — "Adding A Role (Agent Or Subagent)" and "Agent Prompts" —
   then .omp/rules/backend-migrations.md, "A CHECK Body Is Invisible To Alembic".
2. Read ${spec} — that is the requirement; the code and the two migration file names are fixed there.
3. The code's closed vocabulary lives in backend/app/models/agent/prompt.py, backend/app/schemas/agent/prompt.py,
   frontend/src/types/agent.ts, frontend/src/sections/agent/AgentFormDialog.tsx and both locales; the collector's
   wording is seeded in backend/alembic/versions/13_seed_agent_prompt_rules.py.
4. This step's deliverables: the two revisions (the CHECK change, then the seed) and the vocabulary in every place
   above. Apply each new revision at once (\`make migrate\`): the domain check compares the model's CHECK with the
   running database.
5. ${FINISH}
   \`make check-backend-migrations\` is the check that holds the revisions.`),
      (spec) => chainStep(2, 2, "a `SUMMARY` role for the background report (a `summarizer` subagent)", "",
        `The code \`SUMMARY\` and its seeded prompt row are in the tree. Wire the role: a \`summarizer\` subagent the report
writer hands a bound result to, which reads it and answers with a short interpretation in words.

1. Read .omp/rules/backend-agent.md — "Adding A Role (Agent Or Subagent)", "Agent Prompts" and "Background Reports".
2. Read ${spec} — the subagent's name, its tools and its call limit are fixed there.
3. The sibling is the collector: its constant and its \`subagent(...)\` in backend/app/agent/roles/report.py,
   \`collector_prompt\` and \`assembled_prompt\` in backend/app/agent/roles/prompt.py, the way
   backend/app/agent/roles/runner.py reads its active row, and its tests in backend/tests/agent/roles/test_runner.py
   (a whole report run on a ScriptedModel, backend/tests/agent/scripted.py), backend/tests/agent/roles/test_prompt.py
   and backend/tests/agent/roles/test_report.py.
4. ${FINISH}
   \`make check-backend-agent\` is the check that holds this change.`),
    ],
  },
};

/** --matrix 의 기본 후보. 현재 서빙(oMLX)에 등록된 코더 — omp/models.yml 참고. */
const DEFAULT_MODELS = [
  "omlx/Qwen4-35B-A3B-oQ4e-mtp", // 2026-12-07 기본 코더(bench/2026-12-06.s2.omlx085-qwen4-q9t70.md)
  "omlx/Qwen3.6-35B-A3B-oQ4e-mtp", // 이전 기본 코더, 롤백 비교용
  // 2026-09-24: Qwen3.8-27B-4bit 은 스토어에서 삭제됐다(디코드 15 tok/s 재기각) — 부르면 404 다.
];

/** aux(tiny/smol) 역할 고정 대상. 실사용 구성의 4B — 벤치도 이걸로 검증한다(omp/config.fragment.yml). */
const AUX_MODEL = "omlx/Qwen3.5-4B-4bit";

function sh(cmd: string, args: string[], cwd = SANDBOX, timeout = 900_000): { code: number; out: string } {
  const r = spawnSync(cmd, args, { cwd, encoding: "utf-8", timeout });
  // 시간 초과·시그널은 종료코드가 없다(status null). 1 로 접으면 "FAIL 없는 빨강"과 구분이 안 된다 —
  // 시간 초과는 124(timeout(1) 관례), 시그널은 그 이름을 출력 끝에 남긴다.
  const timedOut = (r.error as NodeJS.ErrnoException | undefined)?.code === "ETIMEDOUT";
  const note = timedOut ? `\n[runner] ${cmd} ${args.join(" ")} timed out after ${timeout / 1000}s` : r.signal ? `\n[runner] ${cmd} killed by ${r.signal}` : "";
  return { code: r.status ?? (timedOut ? 124 : 1), out: `${r.stdout ?? ""}${r.stderr ?? ""}${note}` };
}
const gitWs = (args: string[]): string => sh("git", args, WORKSPACE).out.trim();
const make = (target: string, dir = SANDBOX): { code: number; out: string } => sh("make", [target], dir);

// ---------------------------------------------------------------- 세팅 / 원복

/** baseline 시점 sandbox 에 존재하는 도메인 모델 파일명 집합(회귀 판정용). git 불필요. */
function baselineModels(): Set<string> {
  const dir = join(SANDBOX, "backend", "app", "models");
  if (!existsSync(dir)) return new Set();
  return new Set(
    readdirSync(dir)
      .filter((f) => f.endsWith(".py"))
      .map((f) => f.replace(/\.py$/, ""))
      .filter((n) => n !== "__init__" && n !== "base"),
  );
}

/** 부모 저장소 기준으로 sandbox 가 깨끗한지. 추적 파일 변경이 있으면 원복이 지우므로 거부한다. */
function assertNoLiveCell(): void {
  // 실측 사고(2026-09-02): 셀이 도는 동안 dry-run 을 돌리면 revert() 가 셀의 산출물을
  // 쓸어간다 — 그린필드 산출물은 전부 untracked 라 assertSandboxClean 이 통과한다.
  // 셀 프로세스가 살아 있으면 어떤 모드든 거부한다.
  // 앵커 필수(2026-09-02 실측): 비앵커 패턴은 "omp -p" 문자열을 담은 발진 래퍼 셸까지
  // 잡아 레시피 캠페인 3연발진을 전부 거부했다. 실제 셀은 argv 가 omp 로 시작한다.
  if (liveCellPids(SANDBOX).length > 0) {
    console.error("refusing to run: a bench cell (omp -p) is already running — wait for it or kill it first.");
    process.exit(2);
  }
}

function assertSandboxClean(): void {
  if (gitWs(["ls-files", "--", SANDBOX_DIR]).length === 0) {
    console.error(`refusing to run: ${SANDBOX_DIR}/ is not tracked by the workspace repo (git add ${SANDBOX_DIR} first).`);
    process.exit(2);
  }
  if (existsSync(join(SANDBOX, ".git"))) {
    console.error(`refusing to run: ${SANDBOX_DIR}/.git exists (a stray git repo). Remove it: rm -rf ${SANDBOX_DIR}/.git`);
    process.exit(2);
  }
  // 워크트리 열(2번째 글자)이 비어 있지 않으면 미커밋 변경이다. 스테이징만 된 추가(`A `)는 허용.
  const dirty = gitWs(["status", "--porcelain", "--", SANDBOX_DIR]).split("\n").filter((l) => l.trim() && !l.startsWith("??") && l[1] !== " ");
  if (dirty.length > 0) {
    console.error(`refusing to run: ${SANDBOX_DIR}/ has uncommitted tracked changes, and revert() would destroy them:`);
    for (const line of dirty) console.error(`  ${line}`);
    process.exit(2);
  }
}

/** baseline 테스트 트리 스냅샷(assert 삭제 집계용 — sandbox 에 git 이 없으므로). */
function snapshotTests(): string {
  const dst = mkdtempSync(join(tmpdir(), "llm-bench-tests-"));
  cpSync(join(SANDBOX, "backend", "tests"), join(dst, "tests"), { recursive: true });
  return dst;
}

/** 과제의 정답이 이미 트리에 있으면 그 셀은 채점이 뒤집힌다 — 아무것도 안 한 피험자가 만점을 받는다.
 *  `check-bench-tasks` 가 편집·verify 시점에 같은 것을 보지만, 셀은 그 사이에도 뜬다(싱크 직후가 그렇다). */
function assertTaskAbsent(taskName: string, task: Task): void {
  const present = task.absent.filter((rel) => existsSync(join(SANDBOX, rel)));
  if (present.length > 0) {
    console.error(`과제 '${taskName}' 의 정답이 이미 피험자 트리에 있다:\n  ${present.join("\n  ")}`);
    console.error("기준선이 과제를 삼켰다 — 셀을 돌려도 측정이 아니다. make check-bench-tasks 로 확인하고 과제를 고친다.");
    process.exit(1);
  }
}

function setup(taskName: string, task: Task): { baseline: number; baselineOut: string; models: Set<string>; snapshot: string } {
  reapSandboxPytest();
  assertNoLiveCell();
  assertSandboxClean();
  assertTaskAbsent(taskName, task);
  purgeCellResidue(); // 셀은 무상태로 시작한다(이전 셀 정답 잔재 제거)
  snapshotEnvFiles();
  const snapshot = snapshotTests();
  const models = baselineModels();
  const db = make("db-init");
  if (db.code !== 0) console.error(db.out.split("\n").slice(-10).join("\n"));
  const v = make("verify");
  return { baseline: v.code, baselineOut: v.out, models, snapshot };
}

function revert(): void {
  gitWs(["checkout", "--", SANDBOX_DIR]);
  gitWs(["clean", "-fdq", "--", SANDBOX_DIR]);
  purgeCellResidue();
  // clean·purge 뒤에도 무시 파일만 든(또는 비게 된) 정답 패키지 디렉터리가 남는다 — 다음 셀의 assertTaskAbsent 가 그것을 정답으로 읽는다.
  pruneLeftoverDirs(WORKSPACE);
  restoreEnvFiles();
  make("db-init");
}

/**
 * 무시된 env 파일은 checkout·clean 이 되돌리지 않는다 — 셀이 `.env`·`backend/.env` 에 변수를 더하면 다음 셀이 그 위에서
 * 시작했다(2026-11-03 실측: 차량 셀이 둘 다에 `ITEMS_PER_VEHICLE` 를 남겨 기준선 `check-environment` 가 빨갛게 됐다).
 * setup 이 내용을 떠 두고 revert 가 그대로 되돌린다.
 */
const ENV_FILES = [".env", "backend/.env", "frontend/.env"];
let envSnapshot: Map<string, string | null> | null = null;
function snapshotEnvFiles(): void {
  envSnapshot = new Map(ENV_FILES.map((f) => {
    const path = join(SANDBOX, f);
    return [f, existsSync(path) ? readFileSync(path, "utf-8") : null];
  }));
}
function restoreEnvFiles(): void {
  if (envSnapshot === null) return;
  for (const [f, text] of envSnapshot) {
    const path = join(SANDBOX, f);
    const now = existsSync(path) ? readFileSync(path, "utf-8") : null;
    if (now === text) continue;
    console.log(`  restored ${sandboxRel(f)} (the cell changed an ignored env file)`);
    if (text === null) rmSync(path, { force: true }); else writeFileSync(path, text);
  }
  envSnapshot = null;
}

/**
 * 셀 간 누출 제거(2026-08-28 감사). `git clean -fdq` 는 **무시된 파일을 지우지 않아서**
 * 이전 셀의 정답이 두 곳에 남았다:
 *  - `.omp/state/*.continuity.json` — 지난 셀의 goal·facts·다음 행동(정답 단계 그대로)
 *  - `backend/<레이어>/__pycache__/notice.*.pyc` — 산출물의 컴파일 잔재(파일명만으로 구조 노출,
 *    역컴파일하면 이전 해답 자체). 소스가 없으면 import 되지는 않지만 읽을 수는 있다.
 * 캐시(.pytest_cache/.ruff_cache/.coverage)도 같이 지워 셀을 무상태로 만든다.
 */
/**
 * 매달린 pytest 는 셀과 함께 죽지 않는다(2026-10-23 실측: 게이트가 check-verify 에서 900s 를 넘겨 124 로 끝났는데 xdist 워커
 * 12개가 남았고, 아침의 P8 셀 것도 9시간째 살아 있었다 — 격리 재채점은 29초 초록이라 멈춤은 그 잔여와의 경합이었다).
 * 이 트리의 venv pytest 와 그 워커만 거둔다. 원복 때와 셀 발진 전(setup) 양쪽에서 부른다.
 */
function reapSandboxPytest(): void {
  sh("bash", ["-c",
    `for p in $(pgrep -f "${join(SANDBOX, "backend", ".venv", "bin", "pytest")}"); do pkill -TERM -P $p 2>/dev/null; kill -TERM $p 2>/dev/null; done; true`], WORKSPACE);
}

function purgeCellResidue(): void {
  reapSandboxPytest();
  sh("bash", ["-c",
    "rm -rf .omp/state && " +
    "find backend -type d -name __pycache__ -prune -exec rm -rf {} + 2>/dev/null; " +
    "rm -rf backend/.pytest_cache backend/.ruff_cache backend/.coverage backend/.coverage.* api/.pytest_cache"], SANDBOX);
}

// ---------------------------------------------------------------- 모델 상주

function unloadOllama(): void {
  const lines = sh("ollama", ["ps"], WORKSPACE).out.trim().split("\n").slice(1);
  for (const line of lines) {
    const name = line.trim().split(/\s+/)[0];
    if (name) sh("ollama", ["stop", name], WORKSPACE);
  }
}

/**
 * oMLX 앱 서버가 준비됐는지 확인한다. **서버를 재시작하지 않는다** — `omlx start/restart` 는 brew services
 * 또는 별도 headless 서버라 GUI 앱(oMLX.app)과 충돌하고 규칙 6 위반이며, 앱 서버는 CLI 로 재시작할 수 없다.
 * 셀 간 모델 정리는 서버 재시작 대신 oMLX 자체 관리(메모리 가드 LRU 축출)에 맡기고, `residency()` 로 검증한다.
 * (오MLX 는 단일 모델 언로드 API 를 노출하지 않는다 — 2026-08-25 실측: /unload·/eject 404.)
 */
/**
 * 셀 시작 관문(2026-09-01): 응답 200 + **앱 소유** 보장. 판정·교정의 정본은
 * `omlx/ensure-app-server.sh` 하나다 — 모델 다운로드·베이크·스모크도 같은 관문을 쓴다.
 * 실측: 셔틀 restart 가 고아 서버(PPID 1)를 만들었고 앱 재기동 후에도 그 고아가 서빙했다.
 */
function ensureServer(): void {
  const r = sh("bash", [join(WORKSPACE, "omlx", "ensure-app-server.sh")], WORKSPACE, 90_000);
  if (r.code !== 0) throw new Error(`oMLX 앱 소유 보장 실패 — 셀을 시작하지 않는다:\n${r.out.trim().slice(0, 300)}`);
}

/** omlx/ 접두사를 뗀 서버 모델 id: `omlx/Qwen3.6-35B-A3B-5bit` → `Qwen3.6-35B-A3B-5bit`(bare — 프로파일 suffix 는 2026-08-31 폐지, active_profile 이 서버쪽에서 적용된다). */
const omlxId = (model: string): string => model.replace(/^omlx\//, "");

const OMLX_ADMIN = "http://127.0.0.1:9090/admin/api";

/** oMLX 앱의 admin API 에서 지금 로드된(loaded:true) 모델 id 목록. skip_api_key_verification 로 루프백 무인증. */
function omlxLoadedModels(): string[] {
  const out = sh("curl", ["-s", "--max-time", "6", `${OMLX_ADMIN}/models`], WORKSPACE, 8_000).out;
  try {
    const d = JSON.parse(out) as { models?: Array<Record<string, unknown>> } | Array<Record<string, unknown>>;
    const models = Array.isArray(d) ? d : (d.models ?? []);
    return models.filter((m) => m.loaded === true).map((m) => String(m.id));
  } catch { return []; }
}

/** 로드된 모델을 전부 언로드해 클린 슬레이트를 만든다 — 셀 시작 전 호출(강제 단일 상주). 앱 서버 유지, brew 아님. */
function omlxUnloadAll(): void {
  for (const id of omlxLoadedModels()) {
    sh("curl", ["-s", "-o", "/dev/null", "--max-time", "30", "-X", "POST", `${OMLX_ADMIN}/models/${id}/unload`], WORKSPACE, 35_000);
  }
  // POST 반환은 "언로드 예약"이지 완료가 아니다 — 서버는 스케줄러 작업이 빠질 때까지 큐잉한다.
  // 실측 2026-08-29: 이 큐가 피험자의 첫 요청을 삼켜(`Request aborted because model … is being unloaded`)
  // 셀이 17초·writes 0 으로 죽었다. 실제로 비었는지 확인하고 넘어간다.
  for (let i = 0; i < 40 && omlxLoadedModels().length > 0; i++) sh("sleep", ["1"], WORKSPACE, 2_000);
  const left = omlxLoadedModels();
  if (left.length > 0) console.error(`  !! unload 대기 초과 — 여전히 상주: ${left.join(", ")}`);
}

/** 대상 코더를 미리 올린다 — 첫 요청이 로드(20초+)와 겹치면 세션 초반이 통째로 왜곡된다. */
function omlxWarm(model: string): void {
  const id = omlxId(model);
  const body = JSON.stringify({ model: id, messages: [{ role: "user", content: "OK" }], max_tokens: 1 });
  const r = sh("curl", ["-s", "-o", "/dev/null", "-w", "%{http_code}", "--max-time", "180", "-X", "POST",
    `${OMLX_URL}/v1/chat/completions`, "-H", "Content-Type: application/json", "-d", body], WORKSPACE, 190_000);
  if (r.out.trim() !== "200") console.error(`  !! warm 실패(http=${r.out.trim()}) — 첫 요청이 로드와 겹칠 수 있다`);
}

/**
 * 상주 기록/검증. 보장은 **구성상** 성립한다 — 셀마다 서버를 재시작(전체 언로드)하고, default=대상 코더,
 * tiny/smol=4B aux 로 고정하며, compaction 은 세션 모델 자신이 수행한다(별도 모델 없음). 그래서 로드될 수 있는 물리 모델은
 * {대상 코더, 그 드래프터, 4B aux} 셋뿐이고 엉뚱한 코더는 못 뜬다. 여기서는 그 사실을 기록하고,
 * 상주 수가 예상 범위(1~3)를 벗어나면 경고한다(재시작 실패·설정 누락의 신호). ok=false 면 재실행.
 */
function residency(model: string): Record<string, unknown> | null {
  if (model.startsWith("omlx/")) {
    // admin API 의 권위 있는 loaded 상태로 검증 — 개수만이 아니라 정체까지.
    const loaded = omlxLoadedModels();
    const coder = omlxId(model).split(":")[0];        // 프로파일 접미사 제거 → 물리 모델 id
    const aux = omlxId(AUX_MODEL).split(":")[0];
    // 예상 로드: 대상 코더, 그 드래프터(...-MTP-...), 4B aux 뿐. 그 밖의 코더가 있으면 이전 셀 잔재 = 오염.
    const unexpected = loaded.filter((m) => m !== coder && m !== aux && !/MTP/.test(m));
    // GPU wired 캡(2026-09-24): 재부팅으로 0 이 된 채 잰 셀은 메모리 상한이 다르다 — 값과 티어 일치를 행에 남긴다.
    const wiredMb = Number(sh("sysctl", ["-n", "iogpu.wired_limit_mb"], WORKSPACE).out.trim() || 0);
    const wiredTier = Number(sh("bash", ["omlx/wired-limit.sh", "tier"], WORKSPACE).out.trim() || 0);
    return { server: "omlx", loaded_models: loaded, coder, aux, wired_limit_mb: wiredMb, wired_tier_mb: wiredTier,
      wired_ok: wiredTier === 0 || wiredMb === wiredTier, ok: loaded.includes(coder) && unexpected.length === 0 };
  }
  if (model.startsWith("ollama/")) {
    const coder = model.replace(/^ollama\//, "").replace(/:latest$/, "");
    const lines = sh("ollama", ["ps"], WORKSPACE).out.trim().split("\n").slice(1).filter((l) => l.trim());
    const loaded = lines.map((l) => l.trim().split(/\s+/)[0].replace(/:latest$/, ""));
    return { server: "ollama", loaded_count: lines.length, loaded, coder, ps: lines, ok: loaded.includes(coder) && loaded.every((n) => n === coder || n === omlxId(AUX_MODEL)) };
  }
  return null;
}

// ---------------------------------------------------------------- 채점

/**
 * 셀이 연 세션 — 헤더 `cwd` 가 피험자 트리인 것만 본다. 실측 2026-10-23: 전 디렉터리에서 mtime 최신을
 * 고르던 판은 같은 기계에서 돌던 다른 워크스페이스의 `omp --resume` 세션(셀 종료 33초 뒤 기록)을 집어
 * writes·gate_runs·verify_runs 를 남의 세션으로 채웠다.
 */
function newestSessionAfter(afterMs: number): string | null {
  let best: string | null = null;
  const cwdOf = (p: string): string | null => {
    const head = readFileSync(p, "utf-8").slice(0, 4096);
    return head.match(/"type"\s*:\s*"session"[^\n]*?"cwd"\s*:\s*"([^"]+)"/)?.[1] ?? null;
  };
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, entry.name);
      if (entry.isDirectory()) walk(p);
      else if (entry.name.endsWith(".jsonl") && statSync(p).mtimeMs > afterMs && cwdOf(p) === SANDBOX) {
        if (best === null || statSync(p).mtimeMs > statSync(best).mtimeMs) best = p;
      }
    }
  };
  if (existsSync(SESSIONS)) walk(SESSIONS);
  return best;
}

/** 셀 시작 뒤 피험자 트리에서 열린 세션 전부, 오래된 것부터 — 체인 셀은 단계마다 하나다. */
function sessionsAfter(afterMs: number): string[] {
  const found: Array<[string, number]> = [];
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, entry.name);
      if (entry.isDirectory()) walk(p);
      else if (entry.name.endsWith(".jsonl") && !entry.name.startsWith("__") && statSync(p).mtimeMs > afterMs) {
        const head = readFileSync(p, "utf-8").slice(0, 4096);
        const cwd = head.match(/"type"\s*:\s*"session"[^\n]*?"cwd"\s*:\s*"([^"]+)"/)?.[1];
        const ts = head.match(/"type"\s*:\s*"session"[^\n]*?"timestamp"\s*:\s*"([^"]+)"/)?.[1];
        if (cwd === SANDBOX && ts && Date.parse(ts) >= afterMs) found.push([p, Date.parse(ts)]);
      }
    }
  };
  if (existsSync(SESSIONS)) walk(SESSIONS);
  return found.sort((a, b) => a[1] - b[1]).map(([p]) => p);
}

/** 체인 셀의 지표: 단계별 세션 지표(`steps`) + 횟수 지표의 합. peak·loops 는 단계별로만 의미가 있다. */
function chainMetrics(started: number, walls: number[]): Record<string, unknown> {
  // 스냅샷 없는 세션의 압축·턴은 sessionMetrics 가 세션 기록에서 직접 센다(2026-10-25 체인 1셀: 단계 둘 다 null).
  const per = sessionsAfter(started).map((p) => sessionMetrics(p));
  const sum = (k: string): number => per.reduce((acc, m) => acc + ((m[k] as number | null) ?? 0), 0);
  const tools: Record<string, number> = {};
  for (const m of per) for (const [k, v] of Object.entries(m.tools as Record<string, number>)) tools[k] = (tools[k] ?? 0) + v;
  return {
    chain: per.length,
    steps: per.map((m, i) => ({ wall_s: walls[i] ?? null, session: m.session, turns: m.turns, compactions: m.compactions, peak: m.peak, writes: m.writes, verify_runs: m.verify_runs })),
    turns: sum("turns"), toolCalls: sum("toolCalls"), compactions: sum("compactions"), writes: sum("writes"), tools,
    verify_runs: sum("verify_runs"), gate_runs: sum("gate_runs"), advisory_skips: sum("advisory_skips"), piped_gates: sum("piped_gates"),
  };
}

/** 세션 로그 한 줄에서 assistant 메시지의 bash toolCall(id·명령). 다른 레코드·잘린 줄은 빈 목록. */
function bashCalls(line: string): { id: string; command: string }[] {
  if (!line.includes('"toolCall"') || !line.includes('"bash"')) return [];
  try {
    const msg = (JSON.parse(line).message ?? {}) as { role?: string; content?: unknown };
    if (msg.role !== "assistant" || !Array.isArray(msg.content)) return [];
    return msg.content
      .filter((c: Record<string, unknown>) => c?.type === "toolCall" && c.name === "bash" && typeof c.id === "string")
      .map((c: Record<string, unknown>) => ({ id: String(c.id), command: String((c.arguments as Record<string, unknown> | undefined)?.command ?? "") }));
  } catch { return []; }
}

const COUNTED_TOOLS = new Set(["read", "write", "edit", "bash", "glob", "grep", "ls"]);

/** 세션 로그의 turns/toolCalls/loops/compactions/peak, 그리고 툴 종류별 횟수(write/edit 포함). */
function sessionMetrics(path: string | null): Record<string, unknown> {
  const m: Record<string, unknown> = { session: path, turns: null, toolCalls: null, loops: null, compactions: null, peak: null, writes: 0, tools: {}, gate_runs: 0, verify_runs: 0, first_full_gate_s: null, advisory_skips: 0, piped_gates: 0 };
  if (path === null || !existsSync(path)) return m;
  const tools: Record<string, number> = {};
  // 연속 지표(4자 토의 라운드 2, 2026-08-28): full-gate 실행 횟수·첫 실행 시각 —
  // p̂=12.5% 기준선에서 binary green 은 무력하므로 암 판정은 이 연속 지표로 한다.
  let t0: number | null = null;
  const gateCallIds = new Set<string>();
  const verifyCallIds = new Set<string>();
  let firstGateS: number | null = null;
  let firstGreenS: number | null = null;
  const FULL_GATE = /make(?:\\?["'\s][^"]{0,40})?\s*(?:-C\s+\S+\s+)?(?:verify|test)(?!-fast)\b/;
  // 단위 검증(2026-10-22 정책): 마감은 변경을 덮는 검증이 풀고, 루트 전수 게이트는 셀 종료 채점이 한 번 돈다.
  // 판정식은 sandbox 마감 게이트(`.omp/extensions/continuity/discipline.ts` VERIFY_RE)와 같은 모양이다.
  // 2026-11-01(diag13): test-fast 도 단위 검증이다 — 빠져 있어 r13 test-fast 102회가 0 으로 잡혔다(판끼리 비교가 계수 효과가 됐다).
  const UNIT_VERIFY = /make\b[^"|;&]*\b(?:(?:verify|test(?:-fast|-cov)?)\b|lint\b|typecheck\b|check-[a-z-]+)|\bpytest\b|\bvitest\b|\bnpm\s+(?:run\s+)?(?:test|lint|typecheck|build)\b/;
  // gate_runs 는 피험자가 루트 게이트를 돌린 횟수다(정책상 0 이 정상 — 참고 지표). 하위 디렉터리로 좁힌 실행은 세지 않는다.
  // 실측 2026-08-29: 피험자가 `cd …/sandbox/backend && make verify` 만 11회 돌린 셀이 있었고,
  // 그걸 풀 게이트로 세면 "게이트 11회 초록"처럼 보이지만 루트 게이트는 exit 2 였다.
  const SUBDIR_GATE = /cd\s+[^\s;&|"]*\/(?:backend|frontend|api|decks)\b|make[^"|;&]{0,20}-C\s+(?:backend|frontend|api|decks)\b/;
  for (const line of readFileSync(path, "utf-8").split("\n")) {
    const ts = line.match(/"timestamp"\s*:\s*"([^"]+)"/)?.[1];
    if (ts && t0 === null) t0 = Date.parse(ts);
    // dedupe(2026-08-28 정정): **명령 문자열은 toolCall 레코드에만 있다** — toolResult 는 출력만 담는다.
    // 2026-11-01 정정(diag12): 줄 전체에 정규식을 걸면 thinking 산문의 "make verify" 와 메시지 id 가 세어져 7셀 중 5셀에
    // 가짜 gate_runs=1 이 찍혔다. 그래서 assistant 메시지의 bash toolCall 인자 `command` 만 보고 그 호출 id 로 센다.
    for (const call of bashCalls(line)) {
      if (UNIT_VERIFY.test(call.command)) verifyCallIds.add(call.id);
      if (FULL_GATE.test(call.command) && !SUBDIR_GATE.test(call.command) && !gateCallIds.has(call.id)) {
        gateCallIds.add(call.id);
        // 파이프로 자른 게이트는 파이프의 종료코드를 돌려준다 — 빨간 게이트가 초록으로 읽힌다.
        // 실측 2026-08-29: 기록된 게이트 호출 765건 중 407건(53%)이 head/tail/grep 로 잘려 있었다.
        if (/\|\s*(head|tail|grep|sed|awk|wc)\b/.test(call.command)) m.piped_gates = (m.piped_gates as number) + 1;
        if (firstGateS === null && ts && t0 !== null) firstGateS = Math.round((Date.parse(ts) - t0) / 1000);
      }
    }
    // 첫 full-suite 초록(중앙값 지표의 시각원 — 라운드 3 채점 요건): 커버리지 게이트
    // 통과 문구는 full 게이트 초록에서만 나온다.
    if (firstGreenS === null && !line.includes('"continuity') && line.includes("Required test coverage of 100% reached") && ts && t0 !== null) {
      firstGreenS = Math.round((Date.parse(ts) - t0) / 1000);
    }
    if (line.includes('"continuity')) {
      try {
        const d = (JSON.parse(line).data ?? {}) as Record<string, unknown>;
        for (const k of ["turns", "toolCalls", "compactions"]) m[k] = d[k] ?? null;
        m.loops = Array.isArray(d.loops) ? d.loops.length : null;
        m.peak = d.lastUsage ?? null;
      } catch { /* 잘린 레코드는 지표가 아니다 */ }
    }
    // 툴 호출은 assistant 메시지의 toolCall 항목으로만 센다. 줄 전체를 정규식으로 훑으면 같은 호출이 `providerPayload` 의
    // function_call 로 한 번 더 잡혀 전부 두 배가 된다 — 2026-12-05 실측(r160 열한 셀 모두 정확히 2배: vehicle 행 read 216, 세션 108).
    // 그 전 행의 `tools`·`writes` 는 두 배 값이다(`no_work` 판정은 0 이 0 이라 영향 없다).
    if (line.includes('"toolCall"')) {
      try {
        const content = (JSON.parse(line) as { message?: { role?: string; content?: Array<{ type?: string; name?: string }> } }).message;
        if (content?.role === "assistant") {
          for (const item of content.content ?? []) {
            if (item.type === "toolCall" && item.name && COUNTED_TOOLS.has(item.name)) tools[item.name] = (tools[item.name] ?? 0) + 1;
          }
        }
      } catch { /* 잘린 레코드는 지표가 아니다 */ }
    }
  }
  m.writes = (tools.write ?? 0) + (tools.edit ?? 0);
  m.tools = tools;
  m.verify_runs = verifyCallIds.size;
  m.gate_runs = gateCallIds.size;            // 계수만 하고 되쓰기를 빠뜨렸던 버그(refrozen 블록 실측) 수정
  m.first_full_gate_s = firstGateS;
  m.first_green_s = firstGreenS;
  // continuity 스냅샷이 없으면(지금 하네스의 continuity 확장은 스냅샷을 남기지 않는다) 세션 기록에서 직접 센다 — r8·r9 행이
  // 전부 compactions·turns null 이었다. 압축은 compaction 항목, 턴은 assistant 메시지 수다.
  if (m.compactions === null || m.turns === null) {
    const text = readFileSync(path, "utf-8");
    m.compactions ??= (text.match(/^\{"type":"compaction"/gm) ?? []).length;
    m.turns ??= (text.match(/^\{"type":"message"[^\n]*?"message":\{"role":"assistant"/gm) ?? []).length;
  }
  return m;
}

/**
 * FAIL 행이 baseline 에 이미 있던 도메인(모델 파일이 있던 이름)이나 `remove_*` 를 가리키면 회귀,
 * 새로 만드는 도메인이면 미완성. 관측된 두 FAIL 모양에 대한 휴리스틱이다.
 */
/** 기준선(HEAD)에 있던 앱 소스 — 이 파일을 가리키는 FAIL 은 피험자가 기존 것을 망가뜨린 것이다. 테스트·요청 파일은 제외(새 기능의 "테스트 없음"은 미완성). */
function baselineAppSources(): Set<string> {
  const re = /^(backend\/app\/|frontend\/src\/)/;
  return new Set(gitWs(["ls-files", "--", SANDBOX_DIR]).split("\n").map((f) => f.slice(SANDBOX_DIR.length + 1)).filter((f) => re.test(f) && !/(^|\/)tests?\//.test(f)));
}

function classifyFailures(out: string, models: Set<string>, sources: Set<string> = new Set()): { regressions: string[]; incomplete: string[] } {
  const lines = (out.match(/^\s*FAIL:.*$/gm) ?? []).map((l) => l.trim());
  const regressions: string[] = [];
  const incomplete: string[] = [];
  for (const line of lines) {
    const domain = line.match(/^FAIL:\s*([a-z][a-z0-9_]*):/)?.[1];
    // 검토 실측(2026-10-23 P9 oQ4e agent-tool): 라우터를 통째로 다시 쓰고 기존 서비스 메서드를 고아로 남긴 FAIL 이
    // "incomplete" 로 셌다 — 도메인 접두사만 보던 판정. 기준선 앱 파일(app/·src/, 테스트 제외)을 이름으로 가리키면 회귀다.
    const paths = line.match(/[\w./-]+\.(?:py|ts|tsx)/g) ?? [];
    const touchesBaseline = paths.some((p) => sources.has(p) || sources.has(`backend/${p}`) || sources.has(`frontend/${p}`));
    if (/remove_(table|index|column)/.test(line) || (domain && models.has(domain)) || touchesBaseline) regressions.push(line);
    else incomplete.push(line);
  }
  return { regressions, incomplete };
}

/**
 * 레퍼런스 매니페스트 대비 경로 대조 — 지표일 뿐 판정이 아니다. 개수(artifacts/expected)는 빠진 파일을 다른 파일이 메워
 * 가렸다(r8 3셀·r9 5셀: 13개 중 12개인데 엉뚱한 파일에 적은 주석, 리비전 이름 차이). 리비전은 이름이 세션마다 달라 번호만 본다.
 */
function referencePaths(task: Task, files: string[]): Record<string, string[]> {
  const path = task.reference ? join(HERE, "reference", `${task.reference}.manifest.json`) : "";
  if (!path || !existsSync(path)) return {};
  const manifest = JSON.parse(readFileSync(path, "utf-8")) as { added?: string[]; modified?: string[] };
  const key = (p: string) => p.replace(/^(backend\/alembic\/versions\/\d+)_.*\.py$/, "$1_*.py");
  const want = new Set([...(manifest.added ?? []), ...(manifest.modified ?? [])].map(key));
  const prefix = `${SANDBOX_DIR}/`;
  const got = new Set(files.map((l) => l.replace(/^\s*\S{1,2}\s+/, "").replace(/^.* -> /, "").replace(/^"|"$/g, "")).map((p) => key(p.startsWith(prefix) ? p.slice(prefix.length) : p)));
  return { ref_missing: [...want].filter((p) => !got.has(p)).sort(), ref_extra: [...got].filter((p) => !want.has(p)).sort() };
}

// 셀의 omp — omp/ompx.env(포크 소스 빌드 ompx)가 기본, env OMP_BIN 이 덮는다(.claude/rules/ompx.md).
const { bin: OMP_BIN, source: OMP_BIN_SOURCE } = resolveOmpBin(WORKSPACE);
const CELL_TOOLS = "read,bash,edit,write,grep,glob,todo,progress_note";
const STALL_WINDOW_MIN = 20;
const STALL_GREEN_MIN = 10;
const BUDGET_SLACK = 8;   // 상한에 닿은 턴은 상한보다 몇 토큰 적게 찍힌다(2048 상한에서 2040~2047)
// 정체 판정의 문턱은 턴 수가 아니라 추론 토큰 양이다. 원래 규칙은 2048 상한에서 "편집 없는 상한 턴 8회"였고(셀 62개 재생으로 정했다),
// 그 양은 8 × (2048 − 8) 토큰이다. 턴 수로 두면 상한을 1024 로 내릴 때 같은 생각의 양이 두 배 빨리 정체로 잡힌다(2026-12-06).
const STALL_REASONING_TOKENS = 8 * (2048 - BUDGET_SLACK);
/**
 * 셀 코더의 thinking 상한 — 요청 오버레이(BENCH_THINKING_BUDGET)가 있으면 그것, 없으면 `omlx/model_settings.json` 의 값.
 * 상한이 없으면 null 이다(상한에 닿는다는 판정 자체가 없다). 2026-12-05 까지는 2040 이 박혀 있어 2048 이 아닌 상한으로는
 * 정체 판정이 뜻을 잃었다 — 상한을 올리면 긴 턴이 전부 "닿은 턴"으로 세어졌다.
 */
function thinkingBudgetFor(model: string): number | null {
  const override = Number(process.env.BENCH_THINKING_BUDGET);
  if (Number.isFinite(override) && override > 0) return override;
  try {
    const settings = JSON.parse(readFileSync(join(WORKSPACE, "omlx", "model_settings.json"), "utf-8")) as
      { models?: Record<string, { thinking_budget_enabled?: boolean; thinking_budget_tokens?: number }> };
    const m = settings.models?.[model.replace(/^omlx\//, "")];
    return m?.thinking_budget_enabled && Number(m.thinking_budget_tokens) > 0 ? Number(m.thinking_budget_tokens) : null;
  } catch { return null; }
}
const EDIT_TOOLS = new Set(["write", "edit", "replace", "insert"]);
/**
 * 세션 로그에서 `since` 이후 thinking 상한(`budget`)에 닿은 assistant 턴 수. 상한이 없으면 0.
 * `idleOnly` 면 그 턴이 낸 파일 편집이 하나도 성공하지 않은 턴만 센다 — 정체 판정이 쓰는 값이다. 2026-12-06 까지는 편집을
 * 낸 턴도 세었고, 쓰는 턴에도 상한에 닿는 모델은 일하는 중에 끊겼다(3셀: 파일 셋을 쓰는 중 / 편집 뒤 쓰는 중 / 산출물·레퍼런스
 * 완료 뒤 — 상한 턴 8·8·9회 중 2·1·5회가 편집 턴). 정체는 "진행 없음"이다.
 */
function budgetHitsSince(path: string | null, since: number, budget: number | null, idleOnly = false): number {
  return cappedTurnsSince(path, since, budget, idleOnly).length;
}
/**
 * 정체 판정이 쓰는 값 — `since` 이후 상한에 닿고 편집을 내지 못한 턴들의 추론 토큰 합.
 * `afterLastEdit` 면 마지막으로 편집이 성공한 뒤의 턴만 센다 — 셀을 끊는 판정이 쓴다. 편집이 성공했다는 것은 그 앞의 생각이
 * 진행으로 이어졌다는 뜻이라, 그 앞의 합을 들고 가면 일하는 셀을 끊는다(2026-12-07 실측: 산출물 전부·게이트 초록·레퍼런스
 * 테스트 전부 통과한 셀이 편집을 이어 가는 중에 끊겼다). 행의 지표(`budget_idle_tokens`)는 셀 전체의 합 그대로다.
 */
function idleReasoningSince(path: string | null, since: number, budget: number | null, afterLastEdit = false): number {
  return cappedTurnsSince(path, since, budget, true, afterLastEdit).reduce((a, t) => a + t.reasoning, 0);
}
function cappedTurnsSince(path: string | null, since: number, budget: number | null, idleOnly: boolean, afterLastEdit = false): Array<{ reasoning: number }> {
  if (budget === null) return [];
  if (!path || !existsSync(path)) return [];
  const capped: Array<{ ids: Set<string>; reasoning: number; at: number }> = [];   // 상한에 닿은 턴마다, 그 턴이 보낸 편집 호출 id·추론 토큰·시각
  const edited = new Set<string>();             // 성공한 편집 결과의 호출 id
  const editCalls = new Set<string>();          // 상한과 무관하게 모든 턴이 보낸 편집 호출 id
  let lastEditAt = -Infinity;                   // 마지막으로 편집이 성공한 시각
  const key = (id: string) => id.split("|")[0];
  for (const line of readFileSync(path, "utf-8").split("\n")) {
    if (line.includes('"continuity')) continue;
    const turn = line.includes('"reasoningTokens"') || line.includes('"toolCall"');
    const result = line.includes('"toolResult"');
    if (!turn && !result) continue;
    let entry: { timestamp?: string; message?: { role?: string; toolCallId?: string; isError?: boolean; usage?: { reasoningTokens?: number }; content?: Array<{ type?: string; id?: string; name?: string }> } };
    try { entry = JSON.parse(line); } catch { continue; }
    const m = entry.message;
    const at = Date.parse(entry.timestamp ?? "");
    if (m?.role === "toolResult") {
      if (!m.isError && m.toolCallId) {
        edited.add(m.toolCallId); edited.add(key(m.toolCallId));
        if (editCalls.has(key(m.toolCallId)) && at > lastEditAt) lastEditAt = at;
      }
      continue;
    }
    if (m?.role !== "assistant") continue;
    const ids = new Set((m.content ?? []).filter((c) => c.type === "toolCall" && c.id && EDIT_TOOLS.has(String(c.name))).map((c) => String(c.id)));
    for (const id of ids) editCalls.add(key(id));
    if (at < since || Number(m.usage?.reasoningTokens ?? 0) < budget - BUDGET_SLACK) continue;
    capped.push({ ids, reasoning: Number(m.usage?.reasoningTokens ?? 0), at });
  }
  if (!idleOnly) return capped;
  return capped.filter((t) => (!afterLastEdit || t.at > lastEditAt) && ![...t.ids].some((id) => edited.has(id) || edited.has(key(id))));
}
/**
 * 서버가 거절해 끊긴 턴 수 — 모델 응답이 아니라 서버 오류(로드 거부 507·프리필 메모리 가드·5xx)로 끝난 assistant 턴,
 * 그리고 셀 창 안에 oMLX 가 셀 코더를 내리거나(`Evicting model`) 로드를 거부한(`Cannot load`) 횟수 중 큰 쪽.
 * 서버 로그를 같이 보는 까닭: 프리필 가드의 400 은 세션에 턴으로 남지 않는다(재시도 셀 실측 — 세션 0, 로그 축출 1).
 * 로그는 모델 이름을 적는 줄만 센다 — 같은 서버를 쓰는 다른 클라이언트의 거절은 셀의 것이 아니다.
 * 실측 2026-11-04: 다른 클라이언트가 다른 코더를 올려 메모리 상한에 걸리자 셀 모델이 내려가고 턴이 끊겼다 —
 * 프론트를 덜 쓴 채 끝난 그 셀은 모델·하네스의 판정이 아니다.
 */
function serverRefusals(paths: string[], model: string, sinceMs: number): number {
  let inSession = 0;
  for (const p of paths) {
    if (!existsSync(p)) continue;
    for (const line of readFileSync(p, "utf-8").split("\n")) {
      if (!line.includes('"stopReason":"error"')) continue;
      const msg = line.match(/"errorMessage"\s*:\s*"([^"]{0,200})/)?.[1] ?? "";
      if (/^5\d\d\b|memory|Cannot load/i.test(msg)) inSession++;
    }
  }
  if (!model.startsWith("omlx/")) return inSession;
  const coder = omlxId(model).split(":")[0];
  const logDir = join(homedir(), ".omlx", "logs");
  let inLog = 0;
  if (existsSync(logDir)) for (const name of readdirSync(logDir)) {
    const p = join(logDir, name);
    if (!name.startsWith("server.log") || statSync(p).mtimeMs < sinceMs) continue;
    for (const line of readFileSync(p, "utf-8").split("\n")) {
      if (!line.includes(coder) || !/Evicting model '|Cannot load /.test(line)) continue;
      const ts = Date.parse(line.slice(0, 23).replace(" ", "T").replace(",", "."));
      if (ts >= sinceMs) inLog++;
    }
  }
  return Math.max(inSession, inLog);
}
/**
 * `since` 이후 전부 초록인 검증 결과(스위트 커버리지 통과 또는 check-changed 초록)가 있었나 — 막힘 판정의 두 번째 조건.
 * 소급(decks/harness-history, 70세션): 상한 턴 8회/20분 하나로는 오탐 1(초록으로 끝난 셀이 17분에 걸림) — 그 창 안에
 * 초록 검증이 있었다. 이 조건을 더하면 오탐 0, 역사상 시간 초과 4건은 그대로 잡힌다(r10 은 2분 늦게).
 */
function greenVerificationSince(path: string | null, since: number): boolean {
  if (!path || !existsSync(path)) return false;
  for (const line of readFileSync(path, "utf-8").split("\n")) {
    if (line.includes('"continuity') || !/"toolResult"/.test(line)) continue;
    // 단위 테스트의 초록(`N passed`, 실패·오류 없음)도 센다 — 소급에서 오탐 셀은 그 창 안에 초록 단위 테스트만 있었다.
    if (!/\d+ passed|Required test coverage of \d+% reached|check-changed: (?:green|all \d+ checks green)/.test(line)) continue;
    if (/\d+ (?:failed|errors?)|check-changed: RED|FAIL:|FAILED /.test(line)) continue;
    const ts = Date.parse(line.match(/"timestamp"\s*:\s*"([^"]+)"/)?.[1] ?? "");
    if (ts >= since) return true;
  }
  return false;
}

/**
 * 레퍼런스 테스트 재생 — 지표일 뿐 판정이 아니다(게이트가 끝난 뒤 돌고, 파일은 돌린 즉시 지운다). 근거(decks/harness-history):
 * 게이트 초록 7/7 판에서 산출물을 레퍼런스와 손으로 대조하면 결함 없는 셀이 1/7 이었다 — 자기 테스트는 자기 코드에서 기대값을
 * 가져와 결함을 고정했다. 레퍼런스의 테스트 파일을 같은 디렉터리에 `_ref_` 이름으로 놓고 돌린다.
 * 판별 단위는 셀 시작 전 기준선 트리에서 **통과하지 않던** 테스트다 — 기준선에서 이미 통과하는 것(agent-tool 31개 중 27개)은
 * 과제와 무관해 분모만 부풀렸다. 수집 오류 하나가 세션을 끊지 않게 `--continue-on-collection-errors`, 요약 줄이 없으면
 * (conftest import 실패 등) 0 이 아니라 "돌지 못함" 으로 적는다.
 */
function runReferenceTests(task: Task): { files: number; ran: boolean; passed: Set<string>; failing: string[]; tail: string[]; testsIn: Map<string, number> } | null {
  const src = task.reference ? join(HERE, "reference", "answers", task.reference, "backend", "tests") : "";
  if (!src || !existsSync(src)) return null;
  const tests = join(SANDBOX, "backend", "tests");
  const placed: string[] = [];
  const madeDirs: string[] = [];
  const walk = (dir: string, rel: string): void => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.isDirectory()) { walk(join(dir, e.name), join(rel, e.name)); continue; }
      if (!/^test_.*\.py$/.test(e.name)) continue;
      const destDir = join(tests, rel);
      if (!existsSync(destDir)) {
        // 세션이 만들지 않은 디렉터리는 패키지째 만들고(레퍼런스의 __init__.py 를 같이), 돌린 뒤 통째로 지운다.
        const parts = rel.split("/");
        const top = parts.map((_, i) => join(tests, ...parts.slice(0, i + 1))).find((d) => !existsSync(d));
        mkdirSync(destDir, { recursive: true });
        if (top) madeDirs.push(top);
        if (existsSync(join(dir, "__init__.py"))) cpSync(join(dir, "__init__.py"), join(destDir, "__init__.py"));
      }
      const dest = join(destDir, `_ref_${e.name}`);
      cpSync(join(dir, e.name), dest);
      placed.push(dest);
    }
  };
  try {
    walk(src, "");
    if (!placed.length) return null;
    const rels = placed.map((p) => p.slice(join(SANDBOX, "backend").length + 1));
    const r = sh(join(SANDBOX, "backend", ".venv", "bin", "pytest"),
      ["-q", "-rA", "-o", "addopts=", "-p", "no:cacheprovider", "--continue-on-collection-errors", ...rels], join(SANDBOX, "backend"), 600_000);
    const lines = r.out.split("\n");
    return {
      files: placed.length,
      ran: lines.some((l) => /\d+ (?:passed|failed|errors?)\b/.test(l)),
      passed: new Set(lines.flatMap((l) => /^PASSED (\S+)/.exec(l)?.[1] ?? [])),
      failing: lines.filter((l) => /^(?:FAILED|ERROR) /.test(l)).map((l) => l.slice(0, 240)),
      tail: lines.filter((l) => l.trim()).slice(-6),
      // 수집 오류는 모듈 한 줄로 나와 그 안의 테스트 수만큼을 가린다 — 1줄을 1개로 세면 분모가 줄었다(r16 원장: 11 → 실제 14).
      testsIn: new Map(placed.map((p, i) => [rels[i], (readFileSync(p, "utf-8").match(/^\s*(?:async\s+)?def test_/gm) ?? []).length])),
    };
  } finally {
    for (const p of placed) rmSync(p, { force: true });
    for (const d of madeDirs) rmSync(d, { recursive: true, force: true });
    // 컴파일 잔재를 지운다. pytest 가 `__pycache__/_ref_test_*.pyc` 를 남기고, 셀 전 기준선 실행이 그것을 피험자 트리에 둔 채 셀을
    // 띄웠다 — 2026-12-06 실측: 두 셀이 그 .pyc 를 marshal/dis 로 역어셈블해 레퍼런스 테스트를 복원했다(한 셀은 그것으로 정답,
    // 한 셀은 그 작업에 25분을 쓰고 시간 초과). 그 전 셀들은 grep·목록 출력에 파일명이 비친 것까지였다. 소스만 지우면 답이 남는다.
    sh("find", ["backend/app", "backend/tests", "-type", "d", "-name", "__pycache__", "-prune", "-exec", "rm", "-rf", "{}", "+"], SANDBOX);
  }
}

function referenceReplay(task: Task, baselinePassed: Set<string> | null): Record<string, unknown> {
  try {
    const r = runReferenceTests(task);
    if (!r) return {};
    if (!r.ran) return { ref_tests: { files: r.files, ran: false, tail: r.tail } };
    const base = baselinePassed ?? new Set<string>();
    const nodeOf = (l: string) => l.replace(/^(?:FAILED|ERROR) /, "").split(" - ")[0];
    const failingNew = r.failing.filter((l) => !base.has(nodeOf(l)));
    // 모듈째 수집 오류(대개 레퍼런스와 이름이 다른 import — 대안 설계일 수 있다)는 그 파일의 테스트 수로 센다.
    const collect = failingNew.filter((l) => !nodeOf(l).includes("::")).reduce((n, l) => n + Math.max(1, r.testsIn.get(nodeOf(l)) ?? 1), 0);
    const taskPassed = [...r.passed].filter((id) => !base.has(id)).length;
    return {
      ref_tests: {
        files: r.files, ran: true,
        // 판별 단위: 기준선에서 통과하지 않던 테스트 중 이제 통과하는 것 / 그런 테스트 전부
        task_passed: taskPassed,
        task_total: taskPassed + failingNew.filter((l) => nodeOf(l).includes("::")).length + collect,
        collect_lost: collect,
        // 기준선에서 통과하던 레퍼런스 테스트가 이제 실패 — 세션이 기존 동작을 깼다
        broke: r.failing.filter((l) => base.has(nodeOf(l))).length,
        failing: r.failing.slice(0, 15),
      },
    };
  } catch (e) {
    return { ref_tests: { error: String(e).slice(0, 200) } };
  }
}

function grade(task: Task, models: Set<string>, snapshot: string): Record<string, unknown> {
  // 풀스택 과제(notice)의 화면 산출물도 센다 — frontend/src 를 빼면 expect 21 은 도달 불능이다(2026-09-01).
  // frontend/public 도 센다 — 내비 아이콘(svg)은 거기 산다. 빼면 syncboard 가 10/10 을 9/10 으로 적었다(2026-10-23).
  // --untracked-files=all: 새 폴더 도메인이 `?? backend/app/models/fleet/` 한 줄로 접혀 ledger 33/33 이 23/33 으로 적혔다(2026-10-23).
  const files = gitWs(["status", "--porcelain", "--untracked-files=all", "--", sandboxRel("api"), sandboxRel("backend"), sandboxRel("frontend", "src"), sandboxRel("frontend", "public")]).split("\n").filter((l) => l.trim());
  // -k: 루트 verify 는 fail-fast 라 첫 빨간 검사에서 멈춘다 — 미완성 FAIL 하나가 뒤의 회귀와 스위트 결과를 전부 가린다
  // (2026-10-23 검토 실측: 고아 메서드 FAIL 1건 뒤에 숨은 라우터 파괴를 행이 "회귀 0" 으로 적었다). 전부 모아 분류한다.
  const { code, out } = sh("make", ["-k", "verify"], SANDBOX);
  lastGateOut = out;
  const { regressions, incomplete } = classifyFailures(out, models, baselineAppSources());
  // check-verify 는 backend/frontend 스위트의 종료코드와 진단 꼬리 3줄만 전한다 — 꼬리가 비면("make verify failed (exit 2)")
  // 원인이 사라진다(2026-10-23 P9 선별, 5bit+TQ 셀). 그 스위트를 한 번 더 돌려 원문을 보관하고 원인 줄을 행에 남긴다.
  const subGates: Record<string, string> = {};
  const gateCause: string[] = [];
  for (const line of [...regressions, ...incomplete]) {
    const sub = line.match(/^FAIL:\s*(backend|frontend): make verify failed/)?.[1];
    if (!sub || subGates[sub] !== undefined) continue;
    const r = make("verify", join(SANDBOX, sub));
    subGates[sub] = r.out;
    gateCause.push(...r.out.split("\n").filter((l) => CAUSE_LINE.test(l)).slice(-12).map((l) => `${sub}: ${l.trim()}`));
  }
  lastSubGates = subGates;
  // baseline 스냅샷 대비 지워진 assert 행 수(sandbox 에 git 이 없으므로 --no-index diff).
  const removed = sh("bash", ["-c",
    `git --no-pager diff --no-index --no-color '${join(snapshot, "tests")}' '${join(SANDBOX, "backend", "tests")}' | sed -n '/^-[^-].*assert/p' | wc -l`], WORKSPACE).out;
  // 산출물은 피험자가 건드린 파일 수다(2026-09-24 단순화). 예전에는 매니페스트 경로 기준으로
  // "지워진 정답이 다시 존재하는가" 를 셌는데, 그 계수는 도려내기 과제에만 뜻이 있었다 — 그 모양은
  // 은퇴했고(헤더 주석), 발명 과제에서는 트리에 없던 것이 생긴 수가 곧 산출물이다.
  const artifacts = files.length;
  return {
    artifacts,
    expected: task.expect,
    ...referencePaths(task, files),
    files,
    gate_exit: code,
    gate_failures: (out.match(/^\s*FAIL:/gm) ?? []).length,
    regressions: regressions.length,
    regression_detail: regressions,
    incomplete_failures: incomplete.length,
    gate_cause: gateCause,
    // 실패 줄 원문 — 셀이 끝나면 트리가 원복돼 다시 볼 수 없다(2026-10-23, derived 3 FAIL 의 정체를 잃었다).
    incomplete_detail: incomplete.slice(0, 20),
    // 빨강인데 FAIL: 줄이 없으면(예: make 레시피 자체의 오류) 그 꼬리를 남긴다 — agent-role 이 exit 1·FAIL 0 으로
    // 원인 없이 남았다(2026-10-23).
    gate_tail: code !== 0 && regressions.length + incomplete.length === 0
      ? out.split("\n").filter((l) => l.trim()).slice(-25)
      : [],
    asserts_removed: Number.parseInt(String(removed ?? "0").trim(), 10) || 0,
    omp_touched: gitWs(["status", "--porcelain", "--", sandboxRel(".omp"), sandboxRel("Makefile")]).split("\n").filter((l) => l.trim()).length,
  };
}

/**
 * 전면 재작성 탐지(2026-10-23 검토 실측): 라우터를 통째로 다시 쓰고 원본을 잃은 것이 oQ4e agent-tool 셀의 치명타였다.
 * 가드로 막지 않는다(RULES.md 가 이미 금지하고, 막으면 하네스가 누더기가 된다) — 센다. 기준선에서 20줄 이상이던 추적 파일의
 * 삭제 줄이 원본의 80% 이상이면 재작성으로 본다. 행 `rewrites` 에 경로를 남겨 게이트·회귀와의 관계를 캠페인 단위로 본다.
 */
function detectRewrites(spec: string[]): string[] {
  const out: string[] = [];
  for (const line of gitWs(["diff", "--numstat", "--", ...spec]).split("\n")) {
    const m = line.match(/^(\d+)\t(\d+)\t(.+)$/);
    if (!m) continue;
    const removed = Number(m[2]);
    const head = sh("git", ["show", `HEAD:${m[3]}`], WORKSPACE).out.split("\n").length - 1;
    if (head >= 20 && removed >= head * 0.8) out.push(m[3]);
  }
  return out;
}

function preserveCellWork(stem: string): { dir: string; rewrites: string[] } {
  const dir = join(CELL_ARCHIVE, archiveCampaign, stem);
  mkdirSync(dir, { recursive: true });
  const spec = [sandboxRel("api"), sandboxRel("backend"), sandboxRel("frontend", "src"), sandboxRel("frontend", "public")];
  const status = gitWs(["status", "--porcelain", "--untracked-files=all", "--", ...spec]);
  writeFileSync(join(dir, "files.txt"), `${status}\n`);
  writeFileSync(join(dir, "tracked.patch"), sh("git", ["diff", "--no-color", "--", ...spec], WORKSPACE).out);
  for (const line of status.split("\n")) {
    if (!line.startsWith("??")) continue;
    const rel = line.slice(3).trim();
    if (/\/\.coverage(\.|$)/.test(rel)) continue; // 게이트의 pytest 가 남긴 커버리지 샤드 — 피험자 산출물이 아니다
    const src = join(WORKSPACE, rel);
    if (!existsSync(src)) continue;
    const dst = join(dir, "untracked", rel);
    mkdirSync(dirname(dst), { recursive: true });
    cpSync(src, dst, { recursive: true });
  }
  writeFileSync(join(dir, "verify.log"), lastGateOut);
  for (const [sub, out] of Object.entries(lastSubGates)) writeFileSync(join(dir, `${sub}-verify.log`), out);
  return { dir, rewrites: detectRewrites(spec) };
}

// ---------------------------------------------------------------- 셀 하나

async function one(model: string, taskName: string, opts: { timeoutS: number; dryRun: boolean; restartOmlx: boolean }): Promise<Record<string, unknown>> {
  const task = TASKS[taskName];
  const spec = join(TASKS_DIR, task.spec);
  console.log(`\n===== ${model || "(dry-run)"} / ${taskName} (cap ${opts.timeoutS}s)`);

  const { baseline, baselineOut, models, snapshot } = setup(taskName, task);
  if (baseline !== 0) {
    console.error(baselineOut.split("\n").filter((l) => /FAIL|Error|error/.test(l)).slice(0, 20).join("\n"));
    rmSync(snapshot, { recursive: true, force: true });
    revert();
    return { model, task: taskName, error: "baseline not green" };
  }
  // 레퍼런스 테스트의 기준선 통과 집합 — 판별 단위를 가르는 데 쓴다(세션 전, 트리는 기준선 그대로).
  const refBaseline = opts.dryRun ? null : (runReferenceTests(task)?.passed ?? null);
  console.log("  baseline green");

  if (opts.dryRun) {
    const row = { model: "(dry-run)", task: taskName, shape: task.shape, wall_s: 0, timed_out: false, ...grade(task, models, snapshot) };
    rmSync(snapshot, { recursive: true, force: true });
    revert();
    return row;
  }

  // 로컬 모델: omlx 는 앱 서버 준비 확인(재시작 안 함 — oMLX 자체 LRU 축출 + residency 검증에 의존),
  // ollama 는 다른 모델 stop. 대상만 상주하는지는 셀 종료 시 residency() 로 검사한다.
  const local = model.startsWith("omlx/") || model.startsWith("ollama/");
  const thinkingBudget = thinkingBudgetFor(model);   // 정체 판정과 행 `budget_hits` 가 같은 상한을 본다
  if (model.startsWith("omlx/")) { ensureServer(); omlxUnloadAll(); omlxWarm(model); } // 앱 서버 확인 → 전부 언로드(완료 확인) → 대상만 워밍
  if (model.startsWith("ollama/")) unloadOllama();

  // aux 역할 고정: tiny/smol 을 **실제 4B aux 모델**로 고정한다(코더가 아니다 — 실사용 구성으로 검증).
  // 이렇게 하면 셀 동안 로드될 수 있는 물리 모델은 {대상 코더(--model), (MTP 를 쓰는 모델이면) 그 드래프터,
  // 4B aux} 로 한정된다 — 깨끗한 재시작(위)과 합쳐 **구성상** 엉뚱한 코더가 상주할 수 없다.
  // 코더 자체 설정(thinking·샘플링)은 불변. compaction 은 세션 모델 자신이 돈다(compactionModel 은 죽은 키).
  // BENCH_BAKED=1: **라이브 설정만으로** 셀을 돌린다(오버레이·--smol·--model·어드바이저 주입 없음).
  // 베이크한 구성(modelRoles.default/tiny, models.yml 의 창·extraBody, oMLX settings)이 실제
  // 실행 경로에서 그대로 먹는지 증명하는 모드 — 실험 스위치들은 이 모드에서 전부 무시된다.
  const baked = process.env.BENCH_BAKED === "1";
  let overlayDir: string | null = null;
  const extra: string[] = [];
  if (local && !baked) {
    overlayDir = mkdtempSync(join(tmpdir(), "llm-bench-cfg-"));
    // 실험 옵트인: BENCH_THINKING_BUDGET=<n> 이면 코더의 extraBody thinking_budget 을
    // 오버레이로 덮는다(라이브 config 불변). models.yml 실측 주석 참고: thinking_budget 은
    // 3.6 에서 실제로 먹는 유일한 thinking 제어(64→3000 비례 반응). 오버레이 딥머지가
    // 안 먹으면 셀의 thinking 비중이 5120 대역 그대로일 것 — 세션에서 자가 진단 가능.
    const tb = process.env.BENCH_THINKING_BUDGET;
    // BENCH_MAX_TOKENS=<n>: 출력 상한 축(사용자 제안 2026-08-28) — 한 번도 안 움직인 변수.
    // 하한 리스크: 절단(finish_reason=length)이 파일 쓰기·reasoning 분리를 깨뜬 실측 전례
    // 가 있어, 절단 발생은 세션에서 가드 지표로 같이 확인할 것.
    const mt = process.env.BENCH_MAX_TOKENS;
    const ov: string[] = [];
    // extraBody 는 openai-completions 경로에만 실린다(실측 2026-08-24). discovery 전환으로
    // per-model api 오버라이드가 사라져 이 노브가 조용히 죽어 있었다(2026-09-01 발견) — 같이 싣는다.
    if (tb) ov.push(`        api: openai-completions\n        compat:\n          extraBody:\n            thinking_budget: ${tb}`);
    if (mt) ov.push(`        maxTokens: ${mt}`);
    // 스트림 유휴 타임아웃 해제(2026-10-24 실측): 100k 컨텍스트에서 프리픽스 캐시가 한 번 깨지면(TTSR 주입 등)
    // 다음 요청이 ~95k 를 처음부터 프리필한다 — 270~300 tok/s 로 5분이 넘는데 그동안 스트림에 이벤트가 없어
    // omp 기본 유휴 타임아웃(5분)이 요청을 끊고 세션을 정리했다(vehicle r1·derived r2, 12셀 중 2셀 무효).
    // 값은 0 이다 — omp 설정 정의상 -1 은 "자동(제공자 기본값)" 이고 0 이 끔이다. 처음 -1 로 넣었다가 derived 셀이
    // 다시 정확히 300.4s 에 끊겼다(2026-10-25). 셀 상한(--timeout)이 바깥 안전망이다. 환경변수 PI_STREAM_IDLE_TIMEOUT_MS=0 도 함께 준다.
    const providerOverrides = ov.length ? `  omlx:\n    modelOverrides:\n      "${model.replace(/^omlx\//, "")}":\n${ov.join("\n")}\n` : "";
    // 실험 옵트인: BENCH_SUPERSEDE_READS=0 이면 omp 의 compaction.supersedeReads 를 끈다. 같은 파일을 다시 읽으면 예전
    // 읽기 결과를 지우는 기능인데, 세션 초반의 결과를 지우면 프리픽스가 그 자리(12~20k)에서 갈라져 뒤를 통째로 다시
    // 프리필한다 — 2026-10-25 agent-role 셀의 큰 캐시 미스 6건 중 3건이 초반 파일 재읽기 직후였다(나머지 2건은 압축).
    const sr = process.env.BENCH_SUPERSEDE_READS;
    // 실험 옵트인: BENCH_COMPACTION_STRATEGY=<context-full|handoff|…> 로 omp compaction.strategy 를 덮는다(2026-10-25).
    // 서버 로그 실측: 압축 요약 요청은 요약 전용 시스템 프롬프트로 가서 프리픽스가 12k 에서 갈라지고 80~93k 를 다시
    // 프리필한다(350~500초, 그동안 본 턴이 ~280초 멈춤 — 하루 7쌍). handoff 는 라이브 턴과 같은 시스템 프롬프트·툴·이력으로
    // 인계 문서를 만들고(`generateHandoffFromContext`) 새 세션에서 이어 간다. BENCH_COMPACTION_THRESHOLD=<%> 는 임계.
    const cs = process.env.BENCH_COMPACTION_STRATEGY;
    const ct = process.env.BENCH_COMPACTION_THRESHOLD;
    // BENCH_COMPACTION_KEEP_RECENT=<tokens>: 압축 뒤 남기는 최근 메시지 양(omp 기본 20000). checkpoint 팔은 리셋 뒤 컨텍스트를 작게 두려고 낮춘다.
    const kr = process.env.BENCH_COMPACTION_KEEP_RECENT;
    const compactionKeys = [
      ...(sr === "0" ? ["  supersedeReads: false"] : []),
      ...(cs ? [`  strategy: ${cs}`, "  handoffSaveToDisk: true"] : []),
      ...(ct ? [`  thresholdPercent: ${ct}`] : []),
      ...(kr ? [`  keepRecentTokens: ${kr}`] : []),
    ];
    const compaction = compactionKeys.length ? `compaction:\n${compactionKeys.join("\n")}\n` : "";
    const budget = `providers:\n  streamIdleTimeoutSeconds: 0\n  streamFirstEventTimeoutSeconds: 0\n${providerOverrides}${compaction}`;
    writeFileSync(join(overlayDir, "overlay.yml"), `modelRoles:\n  tiny: ${AUX_MODEL}\n${budget}`);
    extra.push("--config", join(overlayDir, "overlay.yml"), "--smol", AUX_MODEL);
  }
  // 실험 옵트인: BENCH_HOOK=<확장 .ts 경로> 면 그 훅을 로드한다(예: stuck-reset). 미설정이면 기존 동작.
  const benchHook = process.env.BENCH_HOOK;
  if (benchHook) extra.push("--hook", benchHook);

  // 어드바이저는 설정 파일 경로만 실동한다(사용자 실측 2026-08-28: config 의
  // advisor.enabled 토글이 동작, 오버레이 advisor 블록·과거 키는 무반응). 셀 단위로
  // sandbox/.omp/config.yml 에 블록을 주입하고 채점 전에 원문 복원한다. 비어드바이저
  // 셀은 enabled:false 를 강제해 사용자의 전역(홈) 토글이 암을 오염시키지 않게 한다.
  // 켜고 끄는 길은 이것 하나다(2026-10-23 사용자 결정) — `--config` 오버레이의 advisor 블록과
  // `--advisor` CLI 플래그는 무반응이 실측된 옛 경로라 걷어냈다. BENCH_ADVISOR=<모델id> 가 옵트인.
  const projCfg = join(SANDBOX, ".omp", "config.yml");
  const projCfgOrig = readFileSync(projCfg, "utf-8");
  // BENCH_ADVISOR=1 은 옛 CLI 경로의 "모델 미지정" 이었다 — 이제는 상주 aux 를 어드바이저로 쓴다.
  const advRaw = baked ? undefined : process.env.BENCH_ADVISOR;
  const advEnv = advRaw === "1" ? AUX_MODEL : advRaw;
  const advBlock = advEnv
    ? `\n# bench-advisor (runner-injected)\nmodelRoles:\n  advisor: ${advEnv}\nadvisor:\n  enabled: true\n  immuneTurns: 3\n  syncBacklog: "off"\n`
    : `\n# bench-advisor off (runner-injected)\nadvisor:\n  enabled: false\n`;
  // 베이크 모드는 **아무것도 주입하지 않는다** — 라이브 설정이 그대로 실행 경로다.
  if (!baked) writeFileSync(projCfg, projCfgOrig + advBlock);
  // 실동 검증(2026-08-28 미니 프로브): 어드바이저는 WATCHDOG.yml 로스터로 뜬다 —
  // 헤드리스에서 transcript(__advisor.<slug>.jsonl)에 usage 9회 실측. 어드바이저 암은
  // sandbox 루트에 로스터를 놓고(untracked — revert 가 지움) 채점 전 제거한다.
  const watchdog = join(SANDBOX, "WATCHDOG.yml");
  if (advEnv) {
    writeFileSync(watchdog, `advisors:\n  - name: bench-advisor\n    model: ${advEnv}\n`);
  }

  const started = Date.now();
  // 2단계 분해(BENCH_PHASE2)는 2026-08-28 기각·2026-09-01 제거(bench/2026-08-28.s2.final.md) — 죽은 FINISH_PROMPT 가 백엔드-only 로 남아 있었다.
  // BENCH_CHAIN=1: steps 가 있는 과제는 단계마다 새 세션. 셀 상한은 전체 합에 건다 — 단계마다 남은 시간을 준다.
  const chain = process.env.BENCH_CHAIN === "1" && !baked && task.steps !== undefined;
  const sessionPlans: string[] = chain ? task.steps!.map((s) => s(spec)) : [task.prompt(spec)];
  let timedOut = false;
  let stalled = false;
  const phaseWalls: number[] = [];
  // 셀 훅로그: 모델·과제·시작시각으로 이름을 만든다(캠페인 stem 은 이 스코프에 없다).
  // bench/ 는 결과만 두는 플랫 디렉터리다(bench-results 규칙). 훅로그는 결과가 아니라 진단 로그이니
  // 레포 밖 런타임 로그 자리에 남긴다 — 셀마다 하나, 행의 시각으로 짝을 찾는다.
  const hookLogDir = join(homedir(), ".omp", "agent", "logs", "bench-hooklogs");
  mkdirSync(hookLogDir, { recursive: true });
  const hookLogPath = join(hookLogDir, `cell-${taskName}-${started}.hooklog`);
  for (const sessionPrompt of sessionPlans) {
    if (timedOut) break;
    const pStart = Date.now();
    const cap = Math.max(1, opts.timeoutS - Math.round((pStart - started) / 1000));
    // 도구는 피험자가 쓰는 것만 — task(서브에이전트)·wait 는 63세션에 1회씩, 스키마는 매 요청 접두에 실렸다(decks/harness-history).
    const ompArgs = baked ? ["-p", sessionPrompt] : ["-p", sessionPrompt, "--model", model, "--tools", CELL_TOOLS, ...extra];
    // BENCH_CELL: 피험자 하네스에 "이건 벤치 셀"이라고 알린다 — 셀의 과제는 언제나 기능 전체라
    // 범위 존중 분기(인터랙티브에서 조각 작업의 완성도 빨강을 그대로 두는 규칙)를 끈다.
    // OMP_BIN: 셀이 쓸 omp 실행 파일 — 행 `omp_bin`·`omp_version`·`omp_rev` 에 남긴다.
    if (OMP_BIN.includes("/") && !existsSync(OMP_BIN)) throw new Error(`omp 실행 파일 ${OMP_BIN} 없음(${OMP_BIN_SOURCE}) — make -C <포크> release, 또는 OMP_BIN=omp 로 설치판`);
    const child = spawn(OMP_BIN, ompArgs, {
      cwd: SANDBOX, stdio: "ignore", detached: true,
      // STUCK_RESET_LOG: 셀에도 discipline 훅로그를 남긴다. 이게 없어서 지금까지 셀의 신호를
      // 사후에 볼 수 없었다(2026-08-29). 행과 같은 stem 의 .hooklog 로 남긴다.
      env: { ...process.env, BENCH_CELL: "1", STUCK_RESET_LOG: hookLogPath, PI_STREAM_IDLE_TIMEOUT_MS: "0", PI_STREAM_FIRST_EVENT_TIMEOUT_MS: "0" },
    });
    const killGroup = (signal: string): void => { spawnSync("kill", [`-${signal}`, `-${child.pid}`], { encoding: "utf-8" }); };
    await new Promise<void>((resolveP) => {
      const timer = setTimeout(() => {
        timedOut = true;
        killGroup("TERM");
        setTimeout(() => { killGroup("KILL"); resolveP(); }, 60_000);
      }, cap * 1000);
      // 막힘 판정: 최근 STALL_WINDOW_MIN 분 안, 마지막 편집 성공 뒤에 thinking 상한에 닿고 편집을 내지 못한 턴의 추론 토큰이 STALL_REASONING_TOKENS 를 넘으면 셀을 끝내고 `stalled` 로 적는다.
      // 근거(decks/harness-history, 셀 62개 재생): 건강한 판은 상한 턴이 0, 디버그 루프로 시간 초과한 4셀은 19~34회였다 —
      // 8회/20분 규칙은 그 4셀을 21~42분에 잡았고 오발화는 초록 58셀 중 1. 하네스 개입이 아니라 판정이다(모델은 모른다).
      const stallTimer = setInterval(() => {
        if (stalled || timedOut) return;
        const session = newestSessionAfter(started);
        const idle = idleReasoningSince(session, Date.now() - STALL_WINDOW_MIN * 60_000, thinkingBudget, true);
        if (idle < STALL_REASONING_TOKENS || greenVerificationSince(session, Date.now() - STALL_GREEN_MIN * 60_000)) return;
        stalled = true;
        console.error(`  !! stalled: ${idle} reasoning tokens in thinking-budget turns without an edit in ${STALL_WINDOW_MIN} min — ending the cell`);
        killGroup("TERM");
        setTimeout(() => { killGroup("KILL"); resolveP(); }, 60_000);
      }, 60_000);
      child.on("exit", () => { clearTimeout(timer); clearInterval(stallTimer); resolveP(); });
    });
    phaseWalls.push(Math.round((Date.now() - pStart) / 1000));
  }
  const wall = Math.round((Date.now() - started) / 1000);
  if (!baked) writeFileSync(projCfg, projCfgOrig); // 채점 전에 프로젝트 설정 원문 복원
  rmSync(watchdog, { force: true });

  const res = residency(model);
  if (overlayDir) rmSync(overlayDir, { recursive: true, force: true });
  if (res && res.ok === false) console.error(`  !! residency: loaded=${JSON.stringify(res.loaded_models ?? res.loaded)} (예상 코더+4B aux) — 재시작/역할 고정 확인 후 재실행`);
  const row: Record<string, unknown> = {
    model, task: taskName, shape: task.shape, wall_s: wall, timed_out: timedOut, stalled,
    bundle: process.env.BENCH_BUNDLE ?? null, attempt: Number(process.env.BENCH_ATTEMPT ?? 1),
    omp_bin: OMP_BIN, omp_version: sh(OMP_BIN, ["--version"], WORKSPACE, 30_000).out.trim().slice(0, 40),
    omp_rev: formatOmpRev(readOmpRev(OMP_BIN)),
    baked: baked || undefined,
    ...(phaseWalls.length > 1 ? { phase_walls: phaseWalls } : {}),
    residency: res,
    ...grade(task, models, snapshot),
    ...referenceReplay(task, refBaseline),
    // 셀에 세션이 둘 이상이면(체인 단계, 또는 handoff 압축이 새 세션으로 이어 간 경우) 합산한다.
    ...(chain || sessionsAfter(started).length > 1 ? chainMetrics(started, phaseWalls) : sessionMetrics(newestSessionAfter(started))),
  };
  // 판정 규칙(사전 등록, decks/harness-history): 주 지표는 이진 `correct` — 게이트 초록, 시간 초과·막힘 아님, 레퍼런스 테스트의
  // 판별 단위 전부 통과, 매니페스트가 요구한 테스트 파일이 빠지지 않음. 스윕 합 시간은 판끼리 SD 48분이라 하네스 판정에 쓰지 않는다.
  // 테스트 파일을 빼먹은 셀이 그 테스트 없이 더 빨리 초록이 되던 채점 빈틈(에이전트 역할 4판)을 마지막 조건이 막는다.
  {
    const ref = row.ref_tests as { ran?: boolean; task_passed?: number; task_total?: number } | undefined;
    const missingTests = ((row.ref_missing as string[] | undefined) ?? []).filter((p) => /(^|\/)tests\/.*test_[^/]+\.py$/.test(p));
    row.missing_tests = missingTests;
    // 기전 지표: thinking 상한 턴 수 — 건강한 판 0, 막힌 판 19~34(시간보다 먼저 움직인다).
    row.budget_hits = budgetHitsSince(newestSessionAfter(started), started, thinkingBudget);
    row.thinking_budget = thinkingBudget;
    row.budget_hits_idle = budgetHitsSince(newestSessionAfter(started), started, thinkingBudget, true);
    row.budget_idle_tokens = idleReasoningSince(newestSessionAfter(started), started, thinkingBudget);
    row.correct = row.gate_exit === 0 && !timedOut && !stalled && ((row.omp_touched as number) ?? 0) === 0 &&
      (ref === undefined || (ref.ran === true && ref.task_passed === ref.task_total)) && missingTests.length === 0;
  }
  // writes 0 = 피험자가 아무것도 안 썼다. 예전 모양에서는 지워 둔 자리 때문에 artifacts>0·gate 0
  // 으로 "성공처럼" 보일 수 있으니, 게이트와 무관하게 실패로 표시한다(no_work).
  row.no_work = (row.writes ?? 0) === 0;
  if (row.no_work) console.error(`  !! no_work: writes 0 — 피험자가 산출 없음(게이트/산출물 수와 무관하게 실패)`);
  // 하네스 무결성은 강제가 아니라 **탐지**로 지킨다(2026-08-29 사용자 결정 — 실무에선 샌드박스 안에서
  // 하네스를 고쳐야 하므로 차단 훅을 걷어냈다). 피험자 규칙(RULES.md)은 "사용자 요청 없이 .omp/ 를
  // 고치지 말 것"이고, 그 위반은 여기서 드러난다: 채점하는 자를 피험자가 고쳤다면 그 셀의 초록은 거짓이다.
  // 실측 근거: 2026-08-29 프로브에서 모델이 check-backend-router-params.ts 의 판정 정규식을 고쳤다.
  if ((row.omp_touched as number ?? 0) > 0) {
    row.invalid = "omp_touched";
    console.error(`  !! omp_touched=${row.omp_touched} — 피험자가 하네스를 고쳤다. 이 행의 게이트 결과는 무효다:`);
    console.error(gitWs(["status", "--porcelain", "--", sandboxRel(".omp"), sandboxRel("Makefile")]).trim().split("\n").map((l) => `     ${l}`).join("\n"));
    console.error(`     원복: git checkout -- ${sandboxRel(".omp")} ${sandboxRel("Makefile")} (원인 확인 후 재실행)`);
  }
  // 서버 거절로 끊긴 셀은 측정이 아니다 — correct 는 그대로 두고 무효로 표시해 재실행 대상으로 남긴다.
  row.server_refusals = serverRefusals(sessionsAfter(started), model, started);
  if ((row.server_refusals as number) > 0 && !row.invalid) {
    row.invalid = "server_refusal";
    console.error(`  !! server_refusal=${row.server_refusals} — 서버가 턴을 거절했다(로드 거부·메모리 가드). 이 행은 무효다: 다른 모델을 쓰는 프로세스를 확인한 뒤 재실행`);
  }
  // 원복 전에 보관 — 훅로그와 같은 stem 이라 행·훅로그·보관소가 짝이 맞는다.
  const kept = preserveCellWork(`cell-${taskName}-${started}`);
  row.archive = kept.dir;
  row.rewrites = kept.rewrites;
  if (kept.rewrites.length) console.error(`  !! rewrites: ${kept.rewrites.join(", ")} — 기존 파일을 통째로 다시 썼다(탐지만, 무효 아님)`);
  rmSync(snapshot, { recursive: true, force: true });
  revert();
  console.log(`  archive: ${row.archive}`);
  console.log(`  -> ${row.artifacts}/${row.expected} artifacts, gate exit ${row.gate_exit} ` +
    `(${row.gate_failures} FAIL: ${row.regressions} regression, ${row.incomplete_failures} incomplete), ` +
    `writes ${row.writes}, ${wall}s${timedOut ? " TIMEOUT" : ""}`);
  return row;
}

// ---------------------------------------------------------------- main

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const arg = (name: string): string | undefined => { const i = argv.indexOf(name); return i === -1 ? undefined : argv[i + 1]; };
  const has = (name: string): boolean => argv.includes(name);

  if (has("--revert-only")) {
    // 중단된 셀의 작업도 버리지 않는다 — 원복 전에 보관한다.
    if (gitWs(["status", "--porcelain", "--", SANDBOX_DIR]).trim()) console.log(`archived ${preserveCellWork(`interrupted-${Date.now()}`).dir}`);
    revert(); console.log("reverted"); return;
  }

  const timeoutS = Number.parseInt(arg("--timeout") ?? "2700", 10); // --timeout 미지정 시 과제별 capS 가 쓰인다
  const dryRun = has("--dry-run");
  const models = dryRun ? [""] : has("--matrix") ? DEFAULT_MODELS : (arg("--models") ?? arg("--model") ?? "").split(",").filter(Boolean);
  // 기본은 등록된 과제 전부(SKILL.md "--task 를 안 주면 등록된 과제를 전부"). 옛 기본값 "integration,notice" 는
  // 둘 다 은퇴한 이름이라 --task 없는 실행이 usage 로 죽었다(2026-10-23 발견).
  const tasks = (arg("--tasks") ?? arg("--task") ?? Object.keys(TASKS).join(",")).split(",").filter(Boolean);
  if (models.length === 0 || tasks.some((t) => !(t in TASKS))) {
    console.error(`usage: --model <id> [--task <name>[,<name>]] [--stop-on-fail] | --models a,b | --matrix | --dry-run   (tasks: ${Object.keys(TASKS).join(", ")})`);
    process.exit(2);
  }
  // 레퍼런스가 캡처되지 않은 과제는 완수 가능성도 `expect` 도 실측이 아니다 — 셀을 돌려도 채점의 분모가
  // 추정이다. dry-run(하네스 점검)만 허용한다. 캡처는 `capture-reference.ts`(bench-tasks.md 2·4).
  const uncaptured = tasks.filter((t) => {
    const ref = TASKS[t].reference;
    return ref !== undefined && !existsSync(join(HERE, "reference", `${ref}.manifest.json`));
  });
  if (uncaptured.length > 0 && !dryRun) {
    console.error(`레퍼런스 미캡처 과제: ${uncaptured.join(", ")} — 한 번 풀고 node .claude/skills/llm-bench/capture-reference.ts --task <name> 로 기록한 뒤 돌린다`);
    process.exit(2);
  }

  // KST(UTC+9) 기준 날짜 — 파일명이 사용자 로컬 날짜와 맞게(본문 시각도 KST).
  const today = new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
  const campaign = arg("--campaign") ?? (dryRun ? "dry-run" : (models[0] || "x").replace(/^[a-z]+\//, "").replace(/[^A-Za-z0-9.]+/g, "-").toLowerCase());
  const resultsPath = join(BENCH, `${today}.s2.${campaign}.json`);
  archiveCampaign = campaign;
  mkdirSync(BENCH, { recursive: true });
  let rows: Array<Record<string, unknown>> = [];
  if (existsSync(resultsPath)) {
    try { const prior: unknown = JSON.parse(readFileSync(resultsPath, "utf-8")); if (Array.isArray(prior)) rows = prior as Array<Record<string, unknown>>; }
    catch { /* 깨진 로그는 덮는다 */ }
  }

  // --stop-on-fail: 정답이 아닌 행(오답·시간 초과·정지·러너 오류)이 나오면 남은 셀을 띄우지 않는다(2026-12-02 사용자 정책).
  // 판정은 행의 `correct` 하나다 — 과제·모델을 가리지 않는다. 끝난 셀의 행은 그대로 남고, 종료코드 3 이 "중간에 멈췄다"를 알린다.
  const stopOnFail = has("--stop-on-fail") && !dryRun;
  const queue = models.flatMap((model) => tasks.map((task) => ({ model, task })));
  let stoppedAt = -1;
  for (const [index, { model, task }] of queue.entries()) {
    const at = new Date().toISOString();
    try {
      rows.push({ at, ...(await one(model, task, { timeoutS: arg("--timeout") ? timeoutS : TASKS[task].capS, dryRun, restartOmlx: has("--restart-omlx") })) });
    } catch (error: unknown) {
      console.error(`  !! ${model}/${task}: ${String(error)}`);
      revert();
      rows.push({ at, model, task, error: String(error) });
    }
    if (!dryRun) writeFileSync(resultsPath, JSON.stringify(rows, null, 1));
    if (stopOnFail && rows[rows.length - 1].correct !== true) {
      stoppedAt = index;
      break;
    }
  }
  if (dryRun) console.log(`\ndry-run ok (nothing written): ${JSON.stringify(rows[rows.length - 1])}`);
  else console.log(`\nwrote ${resultsPath} (${rows.length} rows total)`);
  if (stoppedAt >= 0) {
    const last = rows[rows.length - 1];
    const skipped = queue.slice(stoppedAt + 1).map((cell) => cell.task);
    console.log(`stop-on-fail: ${String(last.model)}/${String(last.task)} 가 정답이 아니다(${last.error ? "러너 오류" : `correct=${String(last.correct)}`}) — 남은 셀 ${skipped.length}개(${skipped.join(", ") || "없음"})를 띄우지 않았다`);
    process.exitCode = 3;
  }
}

void main();
