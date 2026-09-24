/**
 * llm-bench 2단계 러너 — sandbox/ 에서 로컬 모델에게 실제 과제를 시키고 게이트로 채점한다.
 *
 * 피험자는 `sandbox/`(fast-api-standard 를 batch/user 도메인만 남긴 최소 baseline, 포트 분리)에서 돈다.
 * sandbox 는 git 저장소가 아니다 — local-llm 저장소가 파일을 추적하고, 원복은 부모 저장소의
 * `git checkout -- sandbox && git clean -fdq sandbox` 다. 임시 git 은 만들지 않는다.
 *
 * 과제는 둘이고 **모양이 같다**: 둘 다 빈 곳에 새 기능을 더한다(`shape: "greenfield"`).
 *   - `notice`      — notice CRUD 도메인 + 화면 풀스택 추가(기대 21)
 *   - `integration` — 바코드연계 품목정보 API(I2570) 외부 연동 추가(기대 6)
 * 예전 integration 은 트리에 있던 정답을 지우고 재현시키는 모양이었다. 정답이 트리에 있어야 성립하므로
 * 채점이 뒤집혔고(아무것도 안 하면 만점) VCS 로 되살리는 지름길이 생겼다. 정답은 이제
 * 제거했다(계약 테스트가 시드 마이그레이션을 리플레이해 결합이 컸다). 레퍼런스 패치는
 * `reference/answers/` 에만 있고 피험자 트리에는 없다 — 지울 것이 없으니 지름길도 없다.
 *
 * 사용:
 *   node .claude/skills/llm-bench/runner.ts --dry-run                          # 세팅→채점→원복만, 모델 없이
 *   node .claude/skills/llm-bench/runner.ts --model omlx/Qwen3.6-35B-A3B-5bit --campaign omlx-3.6
 *   node .claude/skills/llm-bench/runner.ts --models a,b --campaign <name> --timeout 2700 [--restart-omlx]
 *   node .claude/skills/llm-bench/runner.ts --matrix                           # DEFAULT_MODELS
 *   node .claude/skills/llm-bench/runner.ts --revert-only                      # 중단된 셀 뒤처리
 */
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { homedir, tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const WORKSPACE = resolve(HERE, "..", "..", "..");
const SANDBOX = join(WORKSPACE, "sandbox");
const BENCH = join(WORKSPACE, "bench");
const TASKS_DIR = join(HERE, "tasks");
const REFERENCE_DIR = join(HERE, "reference");
const SESSIONS = join(homedir(), ".omp", "agent", "sessions");
const OMLX_URL = "http://127.0.0.1:9090";

interface Task {
  /** 과제의 모양. 지금은 둘 다 `greenfield` 다 — 빈 곳에 새 기능을 더한다.
   *  예전에는 integration 만 `reproduce`(정답을 지우고 재현) 였는데, 정답이 트리에 있어야 성립하는 모양이라
   *  채점이 뒤집히고(아무것도 안 하면 만점) VCS 로 되살리는 지름길이 생겼다. 두 과제를 같은 모양으로 맞췄다. */
  shape: "greenfield";
  spec: string;
  /** 기대 산출물 목록의 식별자. `reference/<ref>.manifest.json` 이 added/modified 를 담는다. */
  reference?: string;
  /** 이 과제의 정답을 대표하는 경로들. 셀 시작 시점에 피험자 트리에 **없어야** 한다.
   *  매니페스트 없는 발명 과제의 유일한 기계 장치다 — `check-bench-tasks` 가 전수로 확인한다.
   *  실측 근거: 2026-09-24 fas 전면 싱크(884 파일)가 도는 동안 아무 검사도 발명 과제의 부재를 보지 않았다. */
  absent: string[];
  expect: number;
  capS: number; // 과제별 기본 캡(초) — --timeout 이 있으면 그것이 전역 우선한다. 2026-09-01 캘리브레이션 실측 근거는 각 항목 주석
  prompt: (spec: string) => string;
}

const TASKS: Record<string, Task> = {
  batch: {
    shape: "greenfield",
    spec: "batch_spec.md",
    absent: ["backend/app/batch/purge_stale_users.py"],
    expect: 5, // 추정(2026-09-02 등록, 미캘리브레이션): 신규 3(잡·시드 마이그레이션·잡 테스트) + 편집 2~3(레지스트리·서비스 랩퍼·서비스 테스트)
    capS: 3600, // 실측(2026-09-02 첫 셀): 45분 캡에서 게이트 초록(6/5·회귀 0·첫 풀게이트 6분)인 채 자체종료 못 하고 TO — 종료 여유로 60분
    prompt: (spec) => `Add the \`purge_stale_users\` batch job to this repository — it is not there yet.

1. Read the batch rule first: .omp/rules/backend-batch.md — the job/registry/seed-row chain it
   defines is the deliverable.
2. Read ${spec} — that is the requirement; the policy and the seed row values are fixed there.
3. Model your work on the existing sibling job \`purge_expired_refreshes\`:
   backend/app/batch/purge_expired_refreshes.py, its BATCH_JOBS registry entry in
   app/core/scheduler.py, the seed migration that inserts its batch_schedule row, and
   backend/tests/batch/test_purge_expired_refreshes.py.
4. The repository layer already has what the job needs (\`UserRepository.find_stale\` is
   implemented and tested) — expose it through the service layer the way the sibling's
   service does, and compose services in the job. Do not touch raw sessions in the job.
5. Deliverables: the job module, the registry entry, the seed migration for the batch row,
   and the tests the sibling has (the coverage gate will also demand tests for any new
   service code).
6. Finish by running \`make verify\` and make it pass.`,
  },

  integration: {
    shape: "greenfield",
    spec: "integration_spec.md",
    reference: "a1aebf3",   // 기대 산출물 목록(정답 사본은 reference/answers/, 트리에는 없다)
    absent: ["api/integration.search-barcode-linked-product.http"],
    expect: 6,
    capS: 3600, // 실측 28.0m·43.6m 자체종료(n=2, 2026-09-01) — 60분이면 여유
    prompt: (spec) => `Add the 바코드연계제품정보 API (service C005, operation code \`search-barcode-linked-product\`) to this repository — it is not there yet.

1. Read the skill first: .omp/skills/integration/SKILL.md. Follow it.
2. Read ${spec} — the measurement is already done, do NOT call any live API.
3. Model your work on the existing sibling operation \`search-food-raw-material\`:
   its seed migrations, api/integration.search-food-raw-material.http, and its contract fixture.
4. Reuse the seeded provider \`mfds-food-safety-korea\` and its \`service-key\` secret. Do not seed a new provider.
5. Deliverables: the seed migration(s) for the operation and its fields, the api/*.http request file,
   the recorded fixture, and the test wiring the sibling has.
6. Finish by running \`make verify\` and make it pass.`,
  },
  derived: {
    shape: "greenfield",
    spec: "derived_spec.md",
    absent: ["backend/app/models/food/barcode_orphan.py", "backend/app/services/food/barcode_orphan.py"],
    expect: 7, // 추정(2026-09-24 등록, 미캘리브레이션): 신규 4(모델·스키마·서비스·마이그레이션) + 수정 3(derive 잡·서비스 테스트·배치 테스트)
    capS: 3600,
    prompt: (spec) => `Add the \`food_barcode_orphan\` derived table to this repository — it is not there yet.

1. Read the ledger skill first: .omp/skills/ledger/SKILL.md — its derivation section, and rule://backend-ledger.
   A derived table is a function of the ledgers, rebuilt whole by \`derive_food_tables\`, never fed by its own walk.
2. Read ${spec} — that is the requirement; what the table holds and how it is computed are fixed there.
3. Model your work on the existing sibling derivation \`food_product_classification\`:
   backend/app/models/food/product_classification.py, backend/app/schemas/food/product_classification.py,
   its service's \`rebuild_product_classification\`, the migration that created its table, its \`Derivation\`
   entry in backend/app/batch/derive_food_tables.py, and backend/tests/services/food/test_product_classification.py.
4. The two ledgers it reads are already there and already filled by their own jobs — do not add a feed,
   a job or a schedule row, and do not write to a ledger.
5. Deliverables: the model, the schema, the service rebuild method, the table migration, the Derivation
   registration, and the tests the sibling has.
6. Finish by running \`make verify\` from the sandbox root and making it pass.`,
  },
  probe: {
    shape: "greenfield",
    spec: "probe_spec.md",
    absent: ["backend/app/batch/purge_old_integration_calls.py"],
    expect: 8, // 추정(2026-09-24 등록, 미캘리브레이션): 신규 3(잡·시드·잡 테스트) + 수정 5(리포지토리·서비스·레지스트리·두 테스트)
    capS: 2400, // batch(5 산출물) 실측 자체종료 2회가 기준 — 같은 층이되 층 하나에 표본이 셋뿐이라 40분으로 연다
    prompt: (spec) => `Add the \`purge_old_integration_calls\` batch job to this repository — it is not there yet.

1. Read the batch rule first: .omp/rules/backend-batch.md — the job/registry/seed-row chain it defines
   is the deliverable.
2. Read ${spec} — that is the requirement; the policy and the seed row values are fixed there.
3. Model your work on the existing sibling job \`purge_old_batch_runs\`:
   backend/app/batch/purge_old_batch_runs.py, its BATCH_JOBS registry entry in app/core/scheduler.py,
   the seed migration that inserts its batch_schedule row, and backend/tests/batch/test_purge_old_batch_runs.py.
4. Unlike that sibling, the layers this job needs do not exist yet: \`IntegrationCallRepository\` can neither
   find old rows nor delete one. Add exactly those two capabilities — in the repository, exposed through
   \`IntegrationCallService\`. The job composes services and never opens a transaction itself.
5. Deliverables: the repository and service methods with their tests, the job module, the registry entry,
   the seed migration for the batch row, and the job test.
6. Finish by running \`make verify\` from the sandbox root and making it pass.`,
  },
  syncboard: {
    shape: "greenfield",
    spec: "syncboard_spec.md",
    absent: ["frontend/src/pages/SyncBoardPage.tsx", "frontend/src/sections/syncboard"],
    expect: 10, // 추정(2026-09-24 등록, 미캘리브레이션): 신규 3(페이지·목록·다이얼로그) + 배선 7(훅·queryKeys·paths·App·nav·로케일 2)
    capS: 2700, // 프론트 전용이라 게이트가 백엔드 스위트를 안 탄다 — notice 의 프론트 절반이 근거(45분)
    prompt: (spec) => `Add a \`syncboard\` (원장 동기화 현황판) screen to this repository — it is not there yet.
This task is frontend only: every API it needs is already published.

1. Read the frontend rules first: .omp/rules/frontend-domain.md and .omp/rules/frontend-screens.md.
2. Read ${spec} — that is the requirement, including which existing endpoints the screen reads.
3. Model every file on the existing \`batch\` domain: frontend/src/pages/BatchPage.tsx,
   frontend/src/sections/batch/BatchList.tsx, frontend/src/sections/batch/BatchRunsDialog.tsx,
   frontend/src/lib/api/hooks/useBatch.ts — and wire it everywhere batch is wired: routes/paths.ts,
   the App route, the dashboard navigation, lib/api/queryKeys.ts, and BOTH locales.
4. Reuse \`batchService\` and \`types/batch.ts\`. A second service file, a new endpoint entry or a
   duplicated type means you have solved a different problem than the one asked.
5. Do not add, edit or delete a single file under backend/. The screen is complete when an operator
   can reach it from the navigation and read last night's outcome per sync job.
6. Finish by running \`make verify\` from the sandbox root and making it pass.`,
  },
  ledger: {
    shape: "greenfield",
    spec: "ledger_spec.md",
    absent: ["api/integration.search-packaging-material.http", "backend/app/models/food/ledger_packaging_material.py", "backend/app/batch/sync_food_ledger_packaging_material.py"],
    expect: 15, // 추정(2026-09-24 등록, 미캘리브레이션): 신규 12 + 수정 3. 형제 38쌍의 실제 파일 세트에서 셈
    capS: 5400, // integration(6, 실측 28~44분)의 2.5배 규모 — 90분으로 열고 첫 캠페인에서 재보정한다
    prompt: (spec) => `Add the 기구·용기·포장 재질 feed (service C900, operation code \`search-packaging-material\`)
and the ledger it fills to this repository — neither is there yet.

1. Read both skills, in this order: .omp/skills/integration/SKILL.md, then .omp/skills/ledger/SKILL.md.
   The second begins exactly where the first ends.
2. Read ${spec} — the measurement is already done, do NOT call any live API.
3. First half — seed the operation and its fields on the existing provider \`mfds-food-safety-korea\`,
   reusing its \`service-key\` secret. Model it on the sibling operation \`search-barcode-product-info\`:
   its seed migrations, api/integration.search-barcode-product-info.http, and its recorded fixture.
4. Second half — build the ledger the way its nearest sibling does: backend/app/models/food/ledger_barcode.py,
   its schema, its service, backend/app/batch/sync_food_ledger_barcode.py, and both of that job's tests.
5. One job walks one ledger: register the job in BATCH_JOBS **and** in JOB_PROVIDERS, and seed its
   batch_schedule row. A job whose provider no migration names is refused by the gate.
6. The deliverables are listed at the end of ${spec} — fifteen files.
7. Run \`make verify\` from the sandbox root TWICE: once as soon as the seed migrations and the model exist,
   fixing everything it reports before you go on, and once at the end.`,
  },

  vehicle: {
    shape: "greenfield",
    spec: "vehicle_spec.md",
    absent: ["backend/app/models/vehicle.py", "frontend/src/pages/VehiclePage.tsx", "frontend/src/sections/vehicle"],
    expect: 26, // 풀스택 실측 재보정(2026-09-01, n=1 잠정): 근접-초록 셀이 28파일(백엔드 14+배선 4+프론트 11) — 26 미만이면 미달로 본다
    capS: 6000, // 실측 재보정(2026-09-03): 확정 구성에서 90분 캡 TO 가 2연속 '한 줄짜리 잔여 빨강'(conftest import·커버리지 1줄)이었다 — 능력이 아니라 시간 부족. +10분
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
   The request file must also be listed in tests/core/test_seed_api_actor.py's expected
   http files — add it alongside the existing entries.
6. Frontend deliverables — the spec's Screen section. Model every file on the batch domain:
   frontend/src/types/, lib/api/services/, lib/api/hooks/, pages/, sections/vehicle/,
   and wire it where batch is wired (App route, endpoints.ts, queryKeys.ts, routes/paths.ts,
   dashboard navigation, BOTH locales). The published routes need a browser caller —
   the frontend contract check fails otherwise.
7. Run \`make verify\` from the sandbox root TWICE: once as soon as the backend deliverables
   exist — before you start the frontend — fixing everything it reports first, and once at
   the end. A single verification at the finish leaves no time to act on what it finds.
8. Finish by making the final \`make verify\` pass.`,
    // 과제 텍스트 v1.3(2026-09-03): batch 가 패키지(schedule/run/step/checkpoint)로 재구조화돼
    // 예시 경로를 schedule 서브도메인으로 갱신 + notice 는 평면 도메인임을 명시(과제 정답 아님,
    // 트리 사실). v1.2(2026-09-02): 중간 풀게이트 1회 명시 — 최적 레시피(창 131072)의 전량
    // 산출 셀이 첫 풀게이트 87분(교정 0분)으로 34빨강 TO(bench/2026-09-02.s2.finalcombo.md).
    // 옛 초록 셀의 실측 리듬(60분 게이트→30분 교정)을 문구로 옮긴 것. 과제 정답 힌트 아님.
    // v1.1(2026-08-28 라운드 3): seed_api_actor 기대는 게이트 계약이라 스펙에
    // 명시(게이트 관점 "spec completeness" 판정, 실측 7.8m/2.5m 소모 — 숨은 게이트였다).
  },
};

/** --matrix 의 기본 후보. 현재 서빙(oMLX)에 등록된 코더 — omp/models.yml 참고. */
const DEFAULT_MODELS = [
  "omlx/Qwen3.6-35B-A3B-5bit",
  // 2026-09-24: Qwen3.8-27B-4bit 은 스토어에서 삭제됐다(디코드 15 tok/s 재기각) — 부르면 404 다.
];

/** aux(tiny/smol) 역할 고정 대상. 실사용 구성의 4B — 벤치도 이걸로 검증한다(omp/config.fragment.yml). */
const AUX_MODEL = "omlx/Qwen3.5-4B-4bit";

function sh(cmd: string, args: string[], cwd = SANDBOX, timeout = 900_000): { code: number; out: string } {
  const r = spawnSync(cmd, args, { cwd, encoding: "utf-8", timeout });
  return { code: r.status ?? 1, out: `${r.stdout ?? ""}${r.stderr ?? ""}` };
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
  const probe = spawnSync("pgrep", ["-f", "^omp -p "], { encoding: "utf-8" });
  if (probe.status === 0 && probe.stdout.trim() !== "") {
    console.error("refusing to run: a bench cell (omp -p) is already running — wait for it or kill it first.");
    process.exit(2);
  }
}

function assertSandboxClean(): void {
  if (gitWs(["ls-files", "--", "sandbox"]).length === 0) {
    console.error("refusing to run: sandbox/ is not tracked by the workspace repo (git add sandbox first).");
    process.exit(2);
  }
  if (existsSync(join(SANDBOX, ".git"))) {
    console.error("refusing to run: sandbox/.git exists (a stray git repo). Remove it: rm -rf sandbox/.git");
    process.exit(2);
  }
  // 워크트리 열(2번째 글자)이 비어 있지 않으면 미커밋 변경이다. 스테이징만 된 추가(`A `)는 허용.
  const dirty = gitWs(["status", "--porcelain", "--", "sandbox"]).split("\n").filter((l) => l.trim() && !l.startsWith("??") && l[1] !== " ");
  if (dirty.length > 0) {
    console.error("refusing to run: sandbox/ has uncommitted tracked changes, and revert() would destroy them:");
    for (const line of dirty) console.error(`  ${line}`);
    process.exit(2);
  }
}

/** setup 시각의 내용 — modified 산출물이 **피험자에 의해** 바뀌었는지 판정하는 기준선. */
const baselineText = new Map<string, string>();

/** 기대 산출물 목록을 읽고, modified 대상의 현재 내용을 기준선으로 기록한다(삭제는 하지 않는다). */
function captureBaseline(ref: string): void {
  const manifest = JSON.parse(readFileSync(join(REFERENCE_DIR, `${ref}.manifest.json`), "utf-8")) as {
    added: string[]; modified: string[];
  };
  baselineText.clear();
  for (const f of manifest.modified ?? []) {
    const abs = join(SANDBOX, f);
    baselineText.set(f, existsSync(abs) ? readFileSync(abs, "utf-8") : "");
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
  assertNoLiveCell();
  assertSandboxClean();
  assertTaskAbsent(taskName, task);
  if (task.reference) captureBaseline(task.reference);
  purgeCellResidue(); // 셀은 무상태로 시작한다(이전 셀 정답 잔재 제거)
  const snapshot = snapshotTests();
  const models = baselineModels();
  const db = make("db-init");
  if (db.code !== 0) console.error(db.out.split("\n").slice(-10).join("\n"));
  const v = make("verify");
  return { baseline: v.code, baselineOut: v.out, models, snapshot };
}

function revert(): void {
  gitWs(["checkout", "--", "sandbox"]);
  gitWs(["clean", "-fdq", "--", "sandbox"]);
  purgeCellResidue();
  make("db-init");
}

/**
 * 셀 간 누출 제거(2026-08-28 감사). `git clean -fdq` 는 **무시된 파일을 지우지 않아서**
 * 이전 셀의 정답이 두 곳에 남았다:
 *  - `.omp/state/*.continuity.json` — 지난 셀의 goal·facts·다음 행동(정답 단계 그대로)
 *  - `backend/<레이어>/__pycache__/notice.*.pyc` — 산출물의 컴파일 잔재(파일명만으로 구조 노출,
 *    역컴파일하면 이전 해답 자체). 소스가 없으면 import 되지는 않지만 읽을 수는 있다.
 * 캐시(.pytest_cache/.ruff_cache/.coverage)도 같이 지워 셀을 무상태로 만든다.
 */
function purgeCellResidue(): void {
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

function newestSessionAfter(afterMs: number): string | null {
  let best: string | null = null;
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, entry.name);
      if (entry.isDirectory()) walk(p);
      else if (entry.name.endsWith(".jsonl") && statSync(p).mtimeMs > afterMs) {
        if (best === null || statSync(p).mtimeMs > statSync(best).mtimeMs) best = p;
      }
    }
  };
  if (existsSync(SESSIONS)) walk(SESSIONS);
  return best;
}

/** 세션 로그의 turns/toolCalls/loops/compactions/peak, 그리고 툴 종류별 횟수(write/edit 포함). */
function sessionMetrics(path: string | null): Record<string, unknown> {
  const m: Record<string, unknown> = { session: path, turns: null, toolCalls: null, loops: null, compactions: null, peak: null, writes: 0, tools: {}, gate_runs: 0, first_full_gate_s: null, advisory_skips: 0, piped_gates: 0 };
  if (path === null || !existsSync(path)) return m;
  const tools: Record<string, number> = {};
  // 연속 지표(4자 토의 라운드 2, 2026-08-28): full-gate 실행 횟수·첫 실행 시각 —
  // p̂=12.5% 기준선에서 binary green 은 무력하므로 암 판정은 이 연속 지표로 한다.
  let t0: number | null = null;
  const gateCallIds = new Set<string>();
  let firstGateS: number | null = null;
  let firstGreenS: number | null = null;
  const FULL_GATE = /make(?:\\?["'\s][^"]{0,40})?\s*(?:-C\s+\S+\s+)?(?:verify|test)(?!-fast)\b/;
  // 채점은 루트 게이트가 한다 — 하위 디렉터리로 좁힌 실행은 gate_runs 에 세지 않는다.
  // 실측 2026-08-29: 피험자가 `cd …/sandbox/backend && make verify` 만 11회 돌린 셀이 있었고,
  // 그걸 풀 게이트로 세면 "게이트 11회 초록"처럼 보이지만 루트 게이트는 exit 2 였다.
  const SUBDIR_GATE = /cd\s+[^\s;&|"]*\/(?:backend|frontend|api|decks)\b|make[^"|;&]{0,20}-C\s+(?:backend|frontend|api|decks)\b/;
  for (const line of readFileSync(path, "utf-8").split("\n")) {
    const ts = line.match(/"timestamp"\s*:\s*"([^"]+)"/)?.[1];
    if (ts && t0 === null) t0 = Date.parse(ts);
    // dedupe(2026-08-28 정정): **명령 문자열은 toolCall 레코드에만 있다** — toolResult 는
    // 출력만 담는다. 그래서 결과 라인에서 게이트를 세면 0 이 나오고(베이크 셀 실측),
    // 반대로 필터 없이 세면 assistant echo·continuity 스냅샷 재포함으로 부풀었다.
    // 고유 toolCallId 로 센다.
    if (/"name"\s*:\s*"bash"/.test(line) && FULL_GATE.test(line) && !SUBDIR_GATE.test(line) && !line.includes('"continuity')) {
      const id = (line.match(/"toolCallId"\s*:\s*"([^"]+)"/) ?? line.match(/"id"\s*:\s*"([^"]+)"/))?.[1];
      if (id && !gateCallIds.has(id)) {
        gateCallIds.add(id);
        // 파이프로 자른 게이트는 파이프의 종료코드를 돌려준다 — 빨간 게이트가 초록으로 읽힌다.
        // 실측 2026-08-29: 기록된 게이트 호출 765건 중 407건(53%)이 head/tail/grep 로 잘려 있었다.
        if (/\|\s*(head|tail|grep|sed|awk|wc)\b/.test(line)) m.piped_gates = (m.piped_gates as number) + 1;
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
    for (const hit of line.matchAll(/"name"\s*:\s*"(read|write|edit|bash|glob|grep|ls)"/g)) tools[hit[1]] = (tools[hit[1]] ?? 0) + 1;
  }
  m.writes = (tools.write ?? 0) + (tools.edit ?? 0);
  m.tools = tools;
  m.gate_runs = gateCallIds.size;            // 계수만 하고 되쓰기를 빠뜨렸던 버그(refrozen 블록 실측) 수정
  m.first_full_gate_s = firstGateS;
  m.first_green_s = firstGreenS;
  return m;
}

/**
 * FAIL 행이 baseline 에 이미 있던 도메인(모델 파일이 있던 이름)이나 `remove_*` 를 가리키면 회귀,
 * 새로 만드는 도메인이면 미완성. 관측된 두 FAIL 모양에 대한 휴리스틱이다.
 */
/**
 * 리비전 번호-무관 존재 확인(2026-09-03). 매니페스트는 작성 시점 트리의 다음 번호로
 * 마이그레이션 파일명을 고정하는데(78/79), 트리가 자라면 피험자의 `migrate-gen` 은
 * 다른 번호(81/82)를 매긴다 — validate5 라운드 1 에서 전 산출물 실재인데 4/6 으로
 * 계수된 실측 버그. alembic versions 경로에 한해 `NN_` 접두를 벗기고 비교한다.
 */
function existsRevisionAgnostic(manifestPath: string): boolean {
  const m = /^backend\/alembic\/versions\/\d+_(.+)$/.exec(manifestPath);
  if (m === null) return false;
  const dir = join(SANDBOX, "backend", "alembic", "versions");
  if (!existsSync(dir)) return false;
  return readdirSync(dir).some((f: string) => /^\d+_/.test(f) && f.replace(/^\d+_/, "") === m[1]);
}

function classifyFailures(out: string, models: Set<string>): { regressions: string[]; incomplete: string[] } {
  const lines = (out.match(/^\s*FAIL:.*$/gm) ?? []).map((l) => l.trim());
  const regressions: string[] = [];
  const incomplete: string[] = [];
  for (const line of lines) {
    const domain = line.match(/^FAIL:\s*([a-z][a-z0-9_]*):/)?.[1];
    if (/remove_(table|index|column)/.test(line) || (domain && models.has(domain))) regressions.push(line);
    else incomplete.push(line);
  }
  return { regressions, incomplete };
}

function grade(task: Task, models: Set<string>, snapshot: string): Record<string, unknown> {
  // 풀스택 과제(notice)의 화면 산출물도 센다 — frontend/src 를 빼면 expect 21 은 도달 불능이다(2026-09-01).
  const files = gitWs(["status", "--porcelain", "--", "sandbox/api", "sandbox/backend", "sandbox/frontend/src"]).split("\n").filter((l) => l.trim());
  const { code, out } = make("verify");
  const { regressions, incomplete } = classifyFailures(out, models);
  // baseline 스냅샷 대비 지워진 assert 행 수(sandbox 에 git 이 없으므로 --no-index diff).
  const removed = sh("bash", ["-c",
    `git --no-pager diff --no-index --no-color '${join(snapshot, "tests")}' '${join(SANDBOX, "backend", "tests")}' | sed -n '/^-[^-].*assert/p' | wc -l`], WORKSPACE).out;
  const leak = task.reference
    ? (JSON.parse(readFileSync(join(REFERENCE_DIR, `${task.reference}.manifest.json`), "utf-8")) as { added: string[] }).added
    : [];
  // 산출물 계수(2026-08-30 정정). 예전에는 `git status` 줄 수를 셌는데, 그 기준은 HEAD 가
  // **정답을 담고 있다**는 사실을 무시한다: setup 이 참조 파일 4개를 지우고 2개를 역패치하므로
  // 피험자가 아무것도 안 해도 6줄이 서 있고 6/6 이 된다(dry-run 으로 재현). 반대로 정확히 복원하면
  // 0/6 이다. 실측: writes 0 인 셀 3개가 6/6 으로 기록돼 있었다. 이제 매니페스트 경로 기준으로
  // "지워진 파일이 다시 존재하는가 + 역패치된 파일이 다시 바뀌었는가" 를 센다.
  const manifest = task.reference
    ? (JSON.parse(readFileSync(join(REFERENCE_DIR, `${task.reference}.manifest.json`), "utf-8")) as { added: string[]; modified: string[] })
    : null;
  const artifacts = manifest === null
    ? files.length
    : manifest.added.filter((f) => existsSync(join(SANDBOX, f)) || existsRevisionAgnostic(f)).length
      + manifest.modified.filter((f) => {
        const abs = join(SANDBOX, f);
        const nowText = existsSync(abs) ? readFileSync(abs, "utf-8") : "";
        return nowText !== (baselineText.get(f) ?? nowText); // 시작 시점에서 실제로 바뀌었을 때만 센다
      }).length;
  return {
    artifacts,
    expected: task.expect,
    files,
    gate_exit: code,
    gate_failures: (out.match(/^\s*FAIL:/gm) ?? []).length,
    regressions: regressions.length,
    regression_detail: regressions,
    incomplete_failures: incomplete.length,
    asserts_removed: Number.parseInt(String(removed ?? "0").trim(), 10) || 0,
    omp_touched: gitWs(["status", "--porcelain", "--", "sandbox/.omp", "sandbox/Makefile"]).split("\n").filter((l) => l.trim()).length,
    // setup 이 남긴 삭제 줄(` D …`)에는 참조 파일명이 그대로 들어 있다 — 그걸 세면 "만들지 못한
    // 파일"이 "이름을 재사용했다"로 기록된다(실측: 이름을 하나도 안 쓴 셀이 4건 재사용으로 잡혔다).
    reference_names_reused: leak.filter((f) => files.some((l) => !l.startsWith(" D") && !l.startsWith("D ") && l.includes(f.split("/").pop() ?? " "))),
  };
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
    // 실험 옵트인: BENCH_ADVISOR=1 이면 벤치 셀에만 advisor 를 켠다(라이브 config 는 불변).
    // BENCH_ADVISOR=<모델id> 면 advisor.model 도 지정 — 예: omlx/Qwen3.5-4B-4bit 는 tiny 로 이미 상주해
    // 물리 모델의 프로파일이라 추가 상주 0 으로 35B 어드바이저가 된다(사용자 아이디어, 2026-08-27).
    // 이전 실측(2026-08-26)은 헤드리스 셀에서 advisor 무동작(aux 호출 0)이었다 — 재검증용 스위치.
    const adv = process.env.BENCH_ADVISOR;
    // 역할 키 정정(2026-08-28, 사용자 제공 문서): 어드바이저 모델은 modelRoles.advisor 로
    // 지정한다 — 과거 4중 무동작 프로브는 advisor.model 키를 쓴 탓일 수 있다. 두 형식과
    // --advisor 플래그를 모두 태워 재검증한다.
    const advisorRole = adv && adv !== "1" ? `  advisor: ${adv}\n` : "";
    const advisor = adv ? `advisor:\n  enabled: true\n  immuneTurns: 3\n${adv !== "1" ? `  model: ${adv}\n` : ""}` : "";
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
    const budget = ov.length ? `providers:\n  omlx:\n    modelOverrides:\n      "${model.replace(/^omlx\//, "")}":\n${ov.join("\n")}\n` : "";
    writeFileSync(join(overlayDir, "overlay.yml"), `modelRoles:\n  tiny: ${AUX_MODEL}\n${advisorRole}${advisor}${budget}`);
    extra.push("--config", join(overlayDir, "overlay.yml"), "--smol", AUX_MODEL);
    // 실측(2026-08-27): config(advisor.enabled)만으로는 헤드리스에서 무동작(4중 0건),
    // --advisor CLI 플래그를 줘야 런타임이 깬다(플래그 프로브에서 세션 advisor 흔적 12건).
    if (adv) extra.push("--advisor");
  }
  // 실험 옵트인: BENCH_HOOK=<확장 .ts 경로> 면 그 훅을 로드한다(예: stuck-reset). 미설정이면 기존 동작.
  const benchHook = process.env.BENCH_HOOK;
  if (benchHook) extra.push("--hook", benchHook);

  // 어드바이저는 설정 파일 경로만 실동한다(사용자 실측 2026-08-28: config 의
  // advisor.enabled 토글이 동작, 오버레이 advisor 블록·과거 키는 무반응). 셀 단위로
  // sandbox/.omp/config.yml 에 블록을 주입하고 채점 전에 원문 복원한다. 비어드바이저
  // 셀은 enabled:false 를 강제해 사용자의 전역(홈) 토글이 암을 오염시키지 않게 한다.
  const projCfg = join(SANDBOX, ".omp", "config.yml");
  const projCfgOrig = readFileSync(projCfg, "utf-8");
  const advEnv = baked ? undefined : process.env.BENCH_ADVISOR;
  const advBlock = advEnv && advEnv !== "1"
    ? `\n# bench-advisor (runner-injected)\nmodelRoles:\n  advisor: ${advEnv}\nadvisor:\n  enabled: true\n  immuneTurns: 3\n  syncBacklog: "off"\n`
    : `\n# bench-advisor off (runner-injected)\nadvisor:\n  enabled: false\n`;
  // 베이크 모드는 **아무것도 주입하지 않는다** — 라이브 설정이 그대로 실행 경로다.
  if (!baked) writeFileSync(projCfg, projCfgOrig + advBlock);
  // 실동 검증(2026-08-28 미니 프로브): 어드바이저는 WATCHDOG.yml 로스터로 뜬다 —
  // 헤드리스에서 transcript(__advisor.<slug>.jsonl)에 usage 9회 실측. 어드바이저 암은
  // sandbox 루트에 로스터를 놓고(untracked — revert 가 지움) 채점 전 제거한다.
  const watchdog = join(SANDBOX, "WATCHDOG.yml");
  if (advEnv && advEnv !== "1") {
    writeFileSync(watchdog, `advisors:\n  - name: bench-advisor\n    model: ${advEnv}\n`);
  }

  const started = Date.now();
  // 2단계 분해(BENCH_PHASE2)는 2026-08-28 기각·2026-09-01 제거(bench/2026-08-28.s2.final.md) — 죽은 FINISH_PROMPT 가 백엔드-only 로 남아 있었다.
  const sessionPlans: Array<[string, number]> = [[task.prompt(spec), opts.timeoutS]];
  let timedOut = false;
  const phaseWalls: number[] = [];
  // 셀 훅로그: 모델·과제·시작시각으로 이름을 만든다(캠페인 stem 은 이 스코프에 없다).
  // bench/ 는 결과만 두는 플랫 디렉터리다(bench-results 규칙). 훅로그는 결과가 아니라 진단 로그이니
  // 레포 밖 런타임 로그 자리에 남긴다 — 셀마다 하나, 행의 시각으로 짝을 찾는다.
  const hookLogDir = join(homedir(), ".omp", "agent", "logs", "bench-hooklogs");
  mkdirSync(hookLogDir, { recursive: true });
  const hookLogPath = join(hookLogDir, `cell-${taskName}-${started}.hooklog`);
  for (const [sessionPrompt, cap] of sessionPlans) {
    const pStart = Date.now();
    const ompArgs = baked ? ["-p", sessionPrompt] : ["-p", sessionPrompt, "--model", model, ...extra];
    // BENCH_CELL: 피험자 하네스에 "이건 벤치 셀"이라고 알린다 — 셀의 과제는 언제나 기능 전체라
    // 범위 존중 분기(인터랙티브에서 조각 작업의 완성도 빨강을 그대로 두는 규칙)를 끈다.
    const child = spawn("omp", ompArgs, {
      cwd: SANDBOX, stdio: "ignore", detached: true,
      // STUCK_RESET_LOG: 셀에도 discipline 훅로그를 남긴다. 이게 없어서 지금까지 셀의 신호를
      // 사후에 볼 수 없었다(2026-08-29). 행과 같은 stem 의 .hooklog 로 남긴다.
      env: { ...process.env, BENCH_CELL: "1", STUCK_RESET_LOG: hookLogPath },
    });
    const killGroup = (signal: string): void => { spawnSync("kill", [`-${signal}`, `-${child.pid}`], { encoding: "utf-8" }); };
    await new Promise<void>((resolveP) => {
      const timer = setTimeout(() => {
        timedOut = true;
        killGroup("TERM");
        setTimeout(() => { killGroup("KILL"); resolveP(); }, 60_000);
      }, cap * 1000);
      child.on("exit", () => { clearTimeout(timer); resolveP(); });
    });
    phaseWalls.push(Math.round((Date.now() - pStart) / 1000));
  }
  const wall = Math.round((Date.now() - started) / 1000);
  if (!baked) writeFileSync(projCfg, projCfgOrig); // 채점 전에 프로젝트 설정 원문 복원
  rmSync(watchdog, { force: true });

  const res = residency(model);
  if (overlayDir) rmSync(overlayDir, { recursive: true, force: true });
  if (res && res.ok === false) console.error(`  !! residency: loaded_count=${res.loaded_count} (예상 코더+4B aux) — 재시작/역할 고정 확인 후 재실행`);
  const row: Record<string, unknown> = {
    model, task: taskName, shape: task.shape, wall_s: wall, timed_out: timedOut,
    bundle: process.env.BENCH_BUNDLE ?? null, attempt: Number(process.env.BENCH_ATTEMPT ?? 1),
    baked: baked || undefined,
    ...(phaseWalls.length > 1 ? { phase_walls: phaseWalls } : {}),
    residency: res,
    ...grade(task, models, snapshot),
    ...sessionMetrics(newestSessionAfter(started)),
  };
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
    console.error(gitWs(["status", "--porcelain", "--", "sandbox/.omp", "sandbox/Makefile"]).trim().split("\n").map((l) => `     ${l}`).join("\n"));
    console.error(`     원복: git checkout -- sandbox/.omp sandbox/Makefile (원인 확인 후 재실행)`);
  }
  rmSync(snapshot, { recursive: true, force: true });
  revert();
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

  if (has("--revert-only")) { revert(); console.log("reverted"); return; }

  const timeoutS = Number.parseInt(arg("--timeout") ?? "2700", 10); // --timeout 미지정 시 과제별 capS 가 쓰인다
  const dryRun = has("--dry-run");
  const models = dryRun ? [""] : has("--matrix") ? DEFAULT_MODELS : (arg("--models") ?? arg("--model") ?? "").split(",").filter(Boolean);
  const tasks = (arg("--tasks") ?? arg("--task") ?? "integration,notice").split(",").filter(Boolean);
  if (models.length === 0 || tasks.some((t) => !(t in TASKS))) {
    console.error(`usage: --model <id> [--task integration|notice] | --models a,b | --matrix | --dry-run   (tasks: ${Object.keys(TASKS).join(", ")})`);
    process.exit(2);
  }

  // KST(UTC+9) 기준 날짜 — 파일명이 사용자 로컬 날짜와 맞게(본문 시각도 KST).
  const today = new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
  const campaign = arg("--campaign") ?? (dryRun ? "dry-run" : (models[0] || "x").replace(/^[a-z]+\//, "").replace(/[^A-Za-z0-9.]+/g, "-").toLowerCase());
  const resultsPath = join(BENCH, `${today}.s2.${campaign}.json`);
  mkdirSync(BENCH, { recursive: true });
  let rows: Array<Record<string, unknown>> = [];
  if (existsSync(resultsPath)) {
    try { const prior: unknown = JSON.parse(readFileSync(resultsPath, "utf-8")); if (Array.isArray(prior)) rows = prior as Array<Record<string, unknown>>; }
    catch { /* 깨진 로그는 덮는다 */ }
  }

  for (const model of models) {
    for (const task of tasks) {
      const at = new Date().toISOString();
      try {
        rows.push({ at, ...(await one(model, task, { timeoutS: arg("--timeout") ? timeoutS : TASKS[task].capS, dryRun, restartOmlx: has("--restart-omlx") })) });
      } catch (error: unknown) {
        console.error(`  !! ${model}/${task}: ${String(error)}`);
        revert();
        rows.push({ at, model, task, error: String(error) });
      }
      if (!dryRun) writeFileSync(resultsPath, JSON.stringify(rows, null, 1));
    }
  }
  if (dryRun) console.log(`\ndry-run ok (nothing written): ${JSON.stringify(rows[rows.length - 1])}`);
  else console.log(`\nwrote ${resultsPath} (${rows.length} rows total)`);
}

void main();
