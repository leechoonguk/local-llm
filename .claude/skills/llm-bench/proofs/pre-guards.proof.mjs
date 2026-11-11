// pre/ 가드 경계 프루프 — 파일 배치(strict-tooling.ts), 백엔드 구조(strict-backend-app-structure.ts),
// 명령 라우팅(strict-command-routing.ts), 서브에이전트 금지(strict-no-subagents.ts).
// 가드마다 프루프가 하나는 이름을 불러야 한다(`make check-harness-proofs`) — 초록 프루프는
// "이 가드가 옳다"가 아니라 "프루프가 태운 모양에서 옳다"는 뜻이라, 이름조차 안 불린 가드는
// 아무 경계도 고정돼 있지 않다.
// 경로는 이식성을 위해 import.meta.url 로 풀고, 픽스처는 os.tmpdir() 아래에만 만든다.
import { tmpdir } from "node:os";
import { mkdirSync, rmSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..");
// 피험자 트리 위치의 단일 진실(env LLM_BENCH_SANDBOX, 기본 sandbox).
const { SANDBOX_DIR } = await import(pathToFileURL(REPO + "/.claude/hooks/lib/sandbox.ts").href);
const SB = `${REPO}/${SANDBOX_DIR}`;
const FIX = join(tmpdir(), "llm-bench-proof-fixtures", "pre-guards");
rmSync(FIX, { recursive: true, force: true });
mkdirSync(FIX, { recursive: true });
process.chdir(FIX); // 가드들은 import 시점에 process.cwd() 로 프로젝트 루트를 잡는다

let bad = 0;
const check = (name, cond) => { console.log(`${cond ? "PASS" : "FAIL"}  ${name}`); if (!cond) bad++; };
const blocked = (r) => !!r && r.block === true;

async function load(file) {
  let handler;
  const mod = await import(pathToFileURL(join(SB, ".omp/hooks/pre", file)).href);
  mod.default({ on: (_event, fn) => { handler = fn; } });
  return (toolName, input) => handler({ toolName, input }, {});
}

// --- strict-tooling.ts — 파일이 어디에 생기는가(write 전용) ---
const tooling = await load("strict-tooling.ts");
check("T1 루트 밖 파이썬 스크립트 write BLOCK",
  blocked(tooling("write", { path: "utils/helper.py" })));
check("T2 애플리케이션 코드 write 통과",
  !blocked(tooling("write", { path: "backend/app/services/notice.py" })));
// 2c: 이미 잘못된 자리에 있는 파일을 고치는 편집은 앞으로 나아가는 작업이다 — 막으면 파일은
// 그 자리에 남고 사후 검사가 잔소리만 하는 상태가 된다.
check("T3 잘못 놓인 파일의 edit 은 통과(fix-forward)",
  !blocked(tooling("edit", { path: "utils/helper.py" })));
check("T4 .omp/hooks 아래 비-TypeScript write BLOCK",
  blocked(tooling("write", { path: ".omp/hooks/post/check-x.js" })));
check("T5 두 번째 셸 스크립트 write BLOCK",
  blocked(tooling("write", { path: "scripts/run.sh" })));
check("T6 중복 경로는 어느 도구로 와도 그 사실을 먼저 말한다",
  /두 번/.test(tooling("edit", { path: "backend/backend/app/main.py" })?.reason ?? ""));
check("T7 frontend 스크립트 write 통과",
  !blocked(tooling("write", { path: "frontend/src/app.ts" })));
check("T8 내용 태그가 붙은 경로도 확장자 판정이 살아 있다",
  blocked(tooling("write", { path: "utils/helper.py#0D77" })));
check("T9 셸은 이 가드의 대상이 아니다",
  !blocked(tooling("bash", { command: "touch utils/helper.py" })));

// --- strict-backend-app-structure.ts — 문서화된 backend/ 구조 밖 생성 금지 ---
const structure = await load("strict-backend-app-structure.ts");
check("S1 app/ 아래 새 디렉터리 BLOCK",
  blocked(structure("write", { path: "backend/app/adapters/client.py" })));
check("S2 앵커드 편집(내용 태그)은 허용 파일을 허용으로 읽는다",
  !blocked(structure("edit", { path: "backend/app/main.py#0D77" })));
check("S3 app 루트의 낯선 파일 BLOCK",
  blocked(structure("write", { path: "backend/app/stray.py" })));
check("S4 backend/ 아래 비표준 디렉터리 BLOCK",
  blocked(structure("write", { path: "backend/workers/runner.py" })));
check("S5 표준 디렉터리 통과",
  !blocked(structure("write", { path: "backend/app/models/notice.py" })));
check("S6 tests 통과",
  !blocked(structure("write", { path: "backend/tests/test_notice.py" })));

// 기대 추가(2026-11-11): 설치된 의존성 트리는 프로젝트 위치가 아니다 — r142 에서 edit 이 site-packages 의 미들웨어를
// 고쳤고(훅이 꺼져 있었다), 추적되지 않는 편집이 다음 셀의 환경에 남았다. 거절은 고칠 곳과 인자를 보는 길을 말한다.
check("S7 설치된 패키지 edit BLOCK — 실측 모양(절대 경로, old_string/new_string)",
  blocked(structure("edit", { path: `${SB}/backend/.venv/lib/python3.14/site-packages/deepagents/middleware/subagents.py`, old_string: "a", new_string: "b" })));
check("S8 node_modules write BLOCK",
  blocked(structure("write", { path: "frontend/node_modules/vue/index.js", content: "" })));
check("S9 거절은 구조 안내가 아니라 설치된 패키지임을 말하고 나갈 길을 든다",
  /설치된 패키지/.test(structure("edit", { path: "backend/.venv/lib/python3.14/site-packages/x/y.py" })?.reason ?? "") &&
  /감싸/.test(structure("edit", { path: "backend/.venv/lib/python3.14/site-packages/x/y.py" })?.reason ?? ""));
check("S10 이름에 venv 가 든 프로젝트 파일은 통과",
  !blocked(structure("edit", { path: "backend/tests/core/test_venv_paths.py", old_string: "a", new_string: "b" })));

// --- strict-frontend-app-structure.ts — 선언된 frontend/src/ 레이아웃(SRC_LAYOUT) 밖 생성 금지 ---
// 백엔드 쌍둥이(2026-09-06). 재귀 스캔은 낯선 디렉터리를 보긴 하지만 디렉터리 역할에
// 걸린 규칙(sections=화면·lib/api=전송)이 조용히 적용되지 않는다 — 그래서 write 시점에 막는다.
const fstructure = await load("strict-frontend-app-structure.ts");
check("F1 src/ 아래 새 디렉터리 BLOCK",
  blocked(fstructure("write", { path: "frontend/src/adapters/client.ts" })));
check("F2 선언된 디렉터리(sections) 통과",
  !blocked(fstructure("write", { path: "frontend/src/sections/notice/NoticeList.tsx" })));
check("F3 src 루트의 낯선 파일 BLOCK",
  blocked(fstructure("write", { path: "frontend/src/stray.ts" })));
check("F4 src 루트의 선언된 파일(App.tsx) 통과",
  !blocked(fstructure("edit", { path: "frontend/src/App.tsx" })));
check("F5 내용 태그가 붙은 허용 경로도 허용으로 읽는다",
  !blocked(fstructure("write", { path: "frontend/src/types/notice.ts#0D77" })));
check("F6 src/ 밖(frontend 설정 파일)은 이 가드의 대상이 아니다",
  !blocked(fstructure("write", { path: "frontend/vite.config.ts" })));
check("F7 플러그인 편집 툴(replace)의 평문 path 도 같은 경계",
  blocked(fstructure("replace", { path: "frontend/src/adapters/client.ts" })));

// --- strict-command-routing.ts — make 타깃으로 라우팅 ---
const routing = await load("strict-command-routing.ts");
// 2026-10-29 계약 변경: 의미가 하나로 정해지는 명령은 막지 않고 같은 뜻으로 고쳐 실행한다(거절 턴 = 재전송 한 턴).
const rewritten = (r) => r?.input?.command ?? null;
// 2026-11-01 기대 변경(t="-q" → t 없음): 스위트 전체(`tests/`·`-q` 뿐)는 t 없이 보내야 Makefile 이 병렬로 돈다 — t 가 있으면 직렬(~37초).
check("R1 bare pytest is rewritten to backend test-fast", !blocked(routing("bash", { command: "pytest -q" })) && /^make -C \S+\/backend test-fast$/.test(rewritten(routing("bash", { command: "pytest -q" })) ?? ""));
check("R1b a leading env assignment does not hide pytest from routing", /^make -C \S+\/backend test-fast t="tests\/x\.py"$/.test(rewritten(routing("bash", { command: "PYTHONPATH=. .venv/bin/python -m pytest tests/x.py" })) ?? ""));
check("R2 make 는 통과", !blocked(routing("bash", { command: "make test" })));
check("R3 eval 본문의 subprocess 실행도 같은 우회다",
  blocked(routing("eval", { code: 'subprocess.run(["pytest", "-q"], check=True)' })));
check("R4 도구를 부르지 않는 eval 본문은 통과",
  !blocked(routing("eval", { code: "print(sum(range(10)))" })));
check("R5 인자로 쓰인 바이너리 경로는 호출이 아니다",
  !blocked(routing("bash", { command: "ls backend/.venv/bin/ruff" })));
check("R6 안내문이 권하는 절대경로 파이썬은 스스로 막지 않는다",
  !blocked(routing("bash", { command: 'backend/.venv/bin/python -c "print(1)"' })));
check("R7 docker compose 직접 실행 BLOCK",
  blocked(routing("bash", { command: "docker compose up -d" })));
// 검증 명령의 절단 — 파이프가 종료코드를 덮고 마감 게이트가 잘린 실행을 세지 않는다(2026-10-23: 62회 중 59회 절단, 마감 8회 차단)
// 2026-10-30 기대 변경: `set -o pipefail;` 만 붙이던 형태는 `| head` 가 앞 명령을 SIGPIPE 로 끊어 초록 실행이 141 로 끝났다
// (17셀 42건). 출력을 모은 뒤 거르고 make 의 종료코드를 돌려주는 형태로 바꿨다 — pipefail 표지는 마감 게이트가 세도록 남긴다.
const buffered = (inner, filter) => `{ out=$(${inner}); s=$?; printf '%s\\n' "$out" | ${filter}; (exit $s); }`;
check("R8 make verify | tail is buffered and keeps make's exit code", rewritten(routing("bash", { command: "make verify 2>&1 | tail -20" })) === `set -o pipefail; ${buffered("make verify 2>&1", "tail -20")}`);
check("R9 make check-changed | tail is buffered", rewritten(routing("bash", { command: "cd /x/sandbox && make check-changed 2>&1 | tail -30" })) === `set -o pipefail; cd /x/sandbox && ${buffered("make check-changed 2>&1", "tail -30")}`);
check("R10 하위 디렉터리 make lint | tail is buffered", rewritten(routing("bash", { command: "cd backend && make lint | tail -5" })) === `set -o pipefail; cd backend && ${buffered("make lint 2>&1", "tail -5")}`);
check("R11 make test-fast | grep is buffered", (rewritten(routing("bash", { command: 'cd backend && make test-fast t="tests/x.py" 2>&1 | grep -E "passed|failed"' })) ?? "").includes('(exit $s)'));
check("R11b cd backend && pytest path | tail -> test-fast, buffered", /^set -o pipefail; cd backend && \{ out=\$\(make -C \S+\/backend test-fast t="tests\/a\.py::t" 2>&1\); s=\$\?; printf '%s\\n' "\$out" \| tail -5; \(exit \$s\); \}$/.test(rewritten(routing("bash", { command: "cd backend && .venv/bin/pytest tests/a.py::t | tail -5" })) ?? ""));
// 2026-10-30 기대 변경: 큰따옴표 인자는 작은따옴표로 감싸 넘긴다 — 막던 시절 그 뒤 첫 시도가 맞은 비율은 0~30% 였다.
check("R11c quoted pytest args pass through in the other quote kind", /^make -C \S+\/backend test-fast t='-k "a and b"'$/.test(rewritten(routing("bash", { command: 'pytest -k "a and b"' })) ?? ""));
check("R12 잘리지 않은 검증은 통과", !blocked(routing("bash", { command: "make check-changed" })) && !blocked(routing("bash", { command: "cd backend && make lint && make typecheck" })));
check("R13 검증이 아닌 명령의 파이프는 이 가드의 대상이 아니다", !blocked(routing("bash", { command: "git status --porcelain | head -20" })) && rewritten(routing("bash", { command: "git status --porcelain | head -20" })) === null);
// 2026-10-30: 거절 대신 실행 — 타깃은 그것이 있는 Makefile 에서, 막을 때는 실재하는 출구를 이름으로(셀 32개 진단, "No rule" 92건).
const { routeCommand, evalBypass } = await import(pathToFileURL(join(SB, ".omp/hooks/pre/strict-command-routing.ts")).href);
check("R14 a target that only another Makefile has runs there", routeCommand("make -C backend db-init", SB)?.command === `make -C ${SB} db-init` && routeCommand("make migrate", SB)?.command === `make -C ${SB}/backend migrate`);
check("R15 make test with t= becomes test-fast (test ignores t=)", routeCommand("make test t=tests/x.py", SB)?.command === `make -C ${SB}/backend test-fast t=tests/x.py`);
check("R16 a target two Makefiles own names both", /make -C backend lint.*make -C frontend lint/.test(routeCommand("make lint", SB)?.block ?? ""));
check("R17 alembic stamp is refused and names make db-init", /make db-init/.test(routeCommand("cd backend && uv run alembic stamp 22", SB)?.block ?? ""));
check("R18 alembic upgrade head / revision --autogenerate become make targets", routeCommand(".venv/bin/alembic upgrade head", SB)?.command === `make -C ${SB}/backend migrate` &&
  routeCommand('.venv/bin/alembic revision --autogenerate -m "add x table"', SB)?.command === `make -C ${SB}/backend migrate-gen m="add x table"`);
check("R19 read-only alembic subcommands run", /\.venv\/bin\/alembic current$/.test(routeCommand("alembic current", SB)?.command ?? ""));
check("R20 docker/psql are refused with the db exits named", ["docker compose exec postgres psql", "psql -U app"].every((c) => /make db-query.*make db-init/.test(routeCommand(c, SB)?.block ?? "")));
check("R21 eval running docker names the db exits; eval running pytest names test-fast",
  /make db-init/.test(evalBypass("import subprocess\nsubprocess.run(['docker','compose','ps'])") ?? "") && /test-fast/.test(evalBypass("subprocess.run(['pytest'])") ?? ""));
// 2026-10-31 기대 변경(R22·R27·R28): 루트의 -c/-m 은 backend 로 들어가 돈다 — `import app` 이 풀리게(R32).
check("R22 bare python becomes the backend venv python", routeCommand("python3 -c 'print(1)'", SB)?.command === `(cd ${SB}/backend && .venv/bin/python -c 'print(1)')`);
check("R23 a heredoc body is not rewritten", routeCommand("cat > x.py <<'EOF'\npytest\nEOF", SB) === null);
check("R24 ruff/pyright/npx tsc become their make targets", routeCommand("ruff check app --fix", SB)?.command === `make -C ${SB}/backend fix` &&
  routeCommand("npx tsc --noEmit", SB)?.command === `make -C ${SB}/frontend typecheck`);
// 2026-10-31(r7): --cov 를 test-fast(--no-cov)로 보내 커버리지 표가 사라졌고, 두 세션이 25분을 래퍼 탐색에 썼다.
// 2026-11-10 기대 변경(R25·R26): 커버리지 표 타깃이 test-fast 로 합쳐졌다 — `--cov` 의 모듈은 test-fast 의 m= 으로 간다.
check("R25 pytest with --cov goes to test-fast with the module in m=", routeCommand("cd backend && .venv/bin/pytest tests/x.py --cov=app/services/a.py --cov-report=term-missing -q", SB)?.command ===
  `cd backend && make -C ${SB}/backend test-fast t="tests/x.py -q" m="app/services/a.py"`);
check("R26 make test-fast with --cov in t= moves the module to m=", routeCommand('make -C backend test-fast t="tests/x.py --cov=app.a"', SB)?.command === `make -C ${SB}/backend test-fast t="tests/x.py" m="app.a"`);
check("R26b pytest with a bare --cov measures the whole app", routeCommand("cd backend && .venv/bin/pytest tests/x.py --cov", SB)?.command === `cd backend && make -C ${SB}/backend test-fast t="tests/x.py" m="app"`);
check("R27 a multi-line python -c becomes the venv python", routeCommand('python -c "\nimport a\nprint(a)"', SB)?.command?.startsWith(`(cd ${SB}/backend && .venv/bin/python -c`));
check("R28 relative .venv/bin/python from the root uses the backend venv", routeCommand(".venv/bin/python -c 'print(1)'", SB)?.command === `(cd ${SB}/backend && .venv/bin/python -c 'print(1)')`);
check("R32 a script path keeps the caller's cwd", routeCommand("python backend/x.py", SB)?.command === `${SB}/backend/.venv/bin/python backend/x.py`);
check("R29 a t= path written from the root loses its backend/ prefix", routeCommand('make -C backend test-fast t="backend/tests/x.py"', SB)?.command === `make -C ${SB}/backend test-fast t="tests/x.py"`);
check("R30 a target no Makefile has is refused with make help and check-changed named", /make help.*make check-changed/.test(routeCommand("make check-backend", SB)?.block ?? ""));
check("R31 a target in the cwd's Makefile passes unchanged", routeCommand("make -C backend test-fast t=tests/x.py", SB) === null && routeCommand("make check-changed", SB) === null);

// --- strict-no-subagents.ts — 도구 이름만 보고 무조건 막는다 ---
// 2026-11-01: task 도구를 config 에서 끄면서 이 훅도 disabledExtensions 로 등록을 끊는다(파일은 남는다). 케이스는 파일명 커버리지와
// 모듈 계약을 고정하려고 그대로 둔다 — 다시 켜면 이 경계가 그대로 산다(decks/harness-history).
const subagents = await load("strict-no-subagents.ts");
check("A1 task 도구 BLOCK", blocked(subagents("task", { prompt: "do it" })));
check("A2 agent 종류를 붙여도 BLOCK(허용 목록은 우회 가능해서 없다)",
  blocked(subagents("task", { agent: "general-purpose", prompt: "do it" })));
check("A3 다른 도구는 통과", !blocked(subagents("bash", { command: "make verify" })));

console.log(bad ? `\n${bad} FAILED` : "\nall green");
process.exit(bad ? 1 : 0);
