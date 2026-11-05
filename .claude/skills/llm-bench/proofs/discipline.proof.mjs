// 축소판 계약 프루프 — 남은 신호는 마감 게이트 하나다(2026-11-03: 테스트를 쓴 세션의 첫 깨끗한 마감에 요구 규칙 점검 1회 — T 케이스 · 2026-08-30: 하이진 컷도 제거, 컨텍스트 관리는 omp 소관 · 2026-11-01: REG-WATCH 제거, P 케이스는 침묵 기대): 마감 게이트
// (가짜 완료 방어), 하이진 컷(컨텍스트 초기화). 루프 감지·질병 컷·TAIL-TRIM·WRITE-STEER·
// GATE-CADENCE·TEST-NUDGE·TRUNC-RECOVERY 의 케이스는 그 신호와 함께 삭제했다(발화 0 또는 유해 실측).
// A: red persists 12 fast turns (~1 min) with edits landing -> no checkpoint (red-age turn over-fire, gone).
// B: red aged past RED_AGE_MS (12 min) with edits landing -> checkpoint (busy-loop still caught).
// C: 3 giant thinking turns x 3 min, no mutation (9 min) -> stall checkpoint (turn-count build missed this).
// D: 10 fast turns (~2.5 min) with no mutation -> no checkpoint (stall turn over-fire, gone — measured live).
// E: red-age checkpoint requested, red clears inside the checkpoint window -> cut CANCELED (no window).
// F: truncated-pipe success (`... | tail -30`) does NOT clear red (fake-green, measured); untruncated does.
// G: after a real cut, agent_end releases the window (a finished session is not re-driven).
// 이 파일은 세션 스크래치가 아니라 레포 자산이다(2026-08-28 이관) — `make check-harness-proofs`.
// 경로는 이식성을 위해 import.meta.url 과 os.tmpdir() 로 푼다.
import { tmpdir } from "node:os";
import { rmSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..");
// 피험자 트리 위치의 단일 진실(env LLM_BENCH_SANDBOX, 기본 sandbox).
const { SANDBOX_DIR } = await import(pathToFileURL(REPO + "/.claude/hooks/lib/sandbox.ts").href);
const SB = `${REPO}/${SANDBOX_DIR}`;
const FIXROOT = join(tmpdir(), "llm-bench-proof-fixtures");
// 상태 영속화(.omp/state/discipline.json) 가 레포에 새지 않도록 프루프는 임시 트리에서 돈다.
const STATEROOT = join(tmpdir(), "llm-bench-proof-state");
(await import("node:fs")).mkdirSync(STATEROOT, { recursive: true });
process.chdir(STATEROOT);
const { registerDiscipline } = await import(pathToFileURL(SB + "/.omp/extensions/continuity/discipline.ts").href);

let now = 1_000_000_000_000;
Date.now = () => now;

// omp 정착(settle) 모사: 런을 끝내는 턴(도구 결과 없음 — 산문 마감·오류)의 turn_end 뒤에 session_stop 을 부르고,
// 이어가기(continue)는 모델이 받는 메시지로 sent 에 넣는다. 마감 게이트는 이 경로로만 말한다 — turn_end 의
// sendUserMessage 는 실셀에서 닫히는 루프에 버려졌다. 원래 turn_end 는 handlers.turn_end_raw 로 남긴다.
function settleOn(handlers, sent) {
  return (e, h) => {
    if (e !== "turn_end") { handlers[e] = h; return; }
    handlers.turn_end_raw = h;
    handlers.turn_end = (ev, ctx) => {
      h(ev, ctx);
      if (ev?.toolResults && ev.toolResults.length) return;
      const r = handlers.session_stop?.({});
      if (r?.continue) sent.push(r.additionalContext);
    };
  };
}

function makePiKeepState() {
  const handlers = {};
  const sent = [];
  registerDiscipline({ on: settleOn(handlers, sent), sendUserMessage: (m) => sent.push(m) });
  handlers.turn_end({ toolResults: [{}] }, { getContextUsage: () => ({ tokens: 0 }) }); // 첫 턴
  return { handlers, sent };
}

function makePi() {
  // 각 케이스는 독립 세션이다 — 프롬프트 간 상태 파일을 지우고 시작한다(2026-08-29 영속화 도입).
  try { rmSync(".omp/state/discipline.json"); } catch { /* 없으면 그만 */ }
  const handlers = {};
  const sent = [];
  const pi = { on: settleOn(handlers, sent), sendUserMessage: (m) => sent.push(m) };
  registerDiscipline(pi);
  // 축소판에는 소비할 브리핑이 없다(RULES.md 로 이동). 첫 턴만 흘려 시계를 맞춘다.
  handlers.turn_end({ toolResults: [{}] }, { getContextUsage: () => ({ tokens: 0 }) });
  return { handlers, sent };
}
let ctxTokens = 30_000;
const ctx = { getContextUsage: () => ({ tokens: ctxTokens }) };
const bash = (h, command, text, isError = false) =>
  h.tool_result({ toolName: "bash", isError, input: { command }, content: [{ type: "text", text }] }, ctx);
const redFail = (h, command = "make verify") => bash(h, command, "FAIL: notice.py: broken thing");
const editOk = (h, path = "x.py") => h.tool_result({ toolName: "edit", isError: false, input: { path }, content: [{ type: "text", text: "ok" }] }, ctx);
const turn = (h) => h.turn_end({ toolResults: [{}] }, ctx); // tool-bearing turn: end-gate stays out of the way
const msgs = (n) => Array.from({ length: n }, (_, i) => ({ role: i % 2 ? "assistant" : "user", content: `m${i}` }));

let failures = 0;
const check = (name, cond) => { console.log(`${cond ? "PASS" : "FAIL"}  ${name}`); if (!cond) failures++; };







{ // H: finishing after mutations with no verification observed -> finish-check fires
  // 계약 변경(2026-10-22): 마감은 "변경 뒤 그 변경을 덮는 검증 성공" 이다(단위 테스트·lint·typecheck·check-*).
  // 루트 전수 게이트는 작업을 넘긴 뒤 한 번 돈다 — 작업 하나에 전수 게이트를 서너 번 돌던 비용(회당 수 분)을 없앤다.
  const { handlers, sent } = makePi();
  now += 30_000; editOk(handlers);
  handlers.turn_end({}, ctx); // prose-only turn = finishing signal
  check("H: 1 file + no verification ever + prose finish -> FINISH-BLOCK", sent.length === 1 && /nothing has verified your last change/.test(sent[0] ?? ""));
}

{ // H2: 규모와 무관하게 검증 없는 마감은 막힌다
  const { handlers, sent } = makePi();
  now += 30_000; editOk(handlers, "a.py"); editOk(handlers, "b.py"); editOk(handlers, "c.py");
  handlers.turn_end({}, ctx);
  check("H2: 3 files + no verification -> FINISH-BLOCK", sent.length === 1 && /nothing has verified your last change/.test(sent[0] ?? ""));
}

{ // H3: 단위 검증만으로는 마감이 열리지 않는다 — 하네스 검사(check-changed)가 두 번째 필요조건
  // (2026-10-23 실측: P9 선별 셀 3개가 pytest 만 11~21회 돌리고 check-* 0회 → 채점에서 규약 빨강)
  for (const cmd of ["make -C backend verify", "make lint", "make typecheck",
                     "cd backend && uv run pytest tests/api/test_user.py", "npx vitest run src/x.test.ts"]) {
    const { handlers, sent } = makePi();
    now += 30_000; editOk(handlers);
    now += 5_000; bash(handlers, cmd, "ok");
    handlers.turn_end({}, ctx);
    check(`H3: unit verification alone -> one block naming check-changed (${cmd})`,
      sent.length === 1 && /make check-changed/.test(sent[0] ?? "") && /no harness check/.test(sent[0] ?? ""));
    now += 5_000; bash(handlers, "make check-changed", "check-changed: 3 checks PASS");
    handlers.turn_end({}, ctx);
    check(`H3d: unit + make check-changed -> finish is silent (${cmd})`, sent.length === 1);
  }
}

{ // H3i: 잘린 검증은 세지 않고, 차단 메시지가 그 이유를 말한다(한 셀: bash 62회 중 59회 절단, 같은 `| tail` 재실행으로 8회 차단)
  const { handlers, sent } = makePi();
  now += 30_000; editOk(handlers);
  now += 5_000; bash(handlers, "make lint | tail -5", "ok");
  handlers.turn_end({}, ctx);
  check("H3i: a truncated verification does not release the finish and the block names the pipe",
    sent.length === 1 && /nothing has verified your last change/.test(sent[0] ?? "") && /untruncated/.test(sent[0] ?? ""));
}

{ // H3j: pipefail 이 붙은 파이프는 종료코드가 검증의 것이라 센다 — 명령 라우팅 훅이 검증 파이프에 붙여 실행한다(2026-10-29)
  const { handlers, sent } = makePi();
  now += 30_000; editOk(handlers);
  now += 5_000; bash(handlers, "set -o pipefail; make check-changed 2>&1 | tail -30", "check-changed: all 40 checks green");
  handlers.turn_end({}, ctx);
  check("H3j: a piped check-changed under pipefail counts as verification -> finish is silent", sent.length === 0);
}

{ // H3e~h: check-changed 초록은 둘 다 채우고, 좁은 check-<name> 은 어느 조건도 채우지 않으며, 루트 verify 는 둘 다 채운다
  // check-changed 는 바뀐 서브트리의 lint·typecheck·백엔드 스위트(커버리지)를 함께 돈다 — 그 초록 하나로 두 조건이 다 찬다.
  { const { handlers, sent } = makePi(); now += 30_000; editOk(handlers); now += 5_000; bash(handlers, "make check-changed", "PASS"); handlers.turn_end({}, ctx);
    check("H3e: a green check-changed satisfies both conditions -> silent", sent.length === 0); }
  { const { handlers, sent } = makePi(); now += 30_000; editOk(handlers); now += 5_000; bash(handlers, "cd backend && make test-fast t=\"tests/api/test_x.py\"", "3 passed"); handlers.turn_end({}, ctx);
    check("H3e2: make test-fast on the touched tests is unit verification -> block names check-changed only", sent.length === 1 && /make check-changed/.test(sent[0] ?? "") && !/nothing has verified/.test(sent[0] ?? "")); }
  { const { handlers, sent } = makePi(); now += 30_000; editOk(handlers); now += 5_000; bash(handlers, "make check-backend-domain", "PASS"); handlers.turn_end({}, ctx);
    check("H3f: a narrow make check-<name> alone -> block", sent.length === 1); }
  { const { handlers, sent } = makePi(); now += 30_000; editOk(handlers); now += 5_000; bash(handlers, "make verify", "all green"); handlers.turn_end({}, ctx);
    check("H3g: root make verify satisfies both conditions -> silent", sent.length === 0); }
  { const { handlers, sent } = makePi(); now += 30_000; editOk(handlers); now += 5_000; bash(handlers, "cd backend && make verify", "all green"); handlers.turn_end({}, ctx);
    check("H3h: backend-scoped make verify is unit only -> block naming check-changed", sent.length === 1 && /make check-changed/.test(sent[0] ?? "")); }
}

{ // H3b: 실패한 검증은 마감을 풀지 않는다 — 빨간 검증 위의 "끝났다" 를 잡는 장치의 본체
  const { handlers, sent } = makePi();
  now += 30_000; editOk(handlers);
  now += 5_000; bash(handlers, "make lint", "1 error", true);
  handlers.turn_end({}, ctx);
  check("H3b: a failed unit verification does not release the finish", sent.length >= 1);
}

{ // H3c: 검증이 아닌 명령(cat·ls·git status)은 마감을 풀지 않는다
  const { handlers, sent } = makePi();
  now += 30_000; editOk(handlers);
  now += 5_000; bash(handlers, "cat backend/app/main.py", "...");
  handlers.turn_end({}, ctx);
  check("H3c: a non-verification command does not release the finish", sent.length === 1 && /nothing has verified your last change/.test(sent[0] ?? ""));
}

{ // H4: 검증이 편집보다 먼저면 덮은 게 아니다 — 다시 막는다
  const { handlers, sent } = makePi();
  bash(handlers, "make -C backend verify", "3 passed");
  now += 30_000; editOk(handlers);
  handlers.turn_end({}, ctx);
  check("H4: verification BEFORE the edit -> still blocked", sent.length === 1 && /nothing has verified your last change/.test(sent[0] ?? ""));
}

{ // H5: 서 있는 check-* 경고가 있으면 그 뒤에 검증이 다시 성공해야 한다
  const { handlers, sent } = makePi();
  now += 30_000; editOk(handlers);
  bash(handlers, "make verify", "green");            // 게이트 1회 (lastGateAt 세팅)
  now += 5_000; editOk(handlers);
  bash(handlers, "cat notice", "[check-backend-naming] found 1 issue in app/x.py");
  handlers.turn_end({}, ctx);
  check("H5: standing check-* notice -> FINISH-BLOCK", sent.length === 1 && /harness check notice/.test(sent[0] ?? ""));
}

{ // I: scope green (red cleared by a narrow success) -> finish-check still fires, once
  const { handlers, sent } = makePi();
  redFail(handlers);
  now += 30_000; bash(handlers, "make verify", "all green"); editOk(handlers);
  handlers.turn_end({}, ctx);
  check("I1: red cleared + gate seen -> prose finish is SILENT (soft check removed)", sent.length === 0);
  handlers.turn_end({}, ctx);
  check("I2: repeat finish stays silent", sent.length === 0);
}

{ // J: finishing while red -> existing red re-drive still fires
  const { handlers, sent } = makePi();
  editOk(handlers); redFail(handlers);
  handlers.turn_end({}, ctx);
  check("J: prose finish while red -> red re-drive", sent.length === 1 && /verification result was failing/.test(sent[0] ?? ""));
}





{ // O3: a test file exists early -> no nudge
  const { handlers, sent } = makePi();
  redFail(handlers); now += 10_000; bash(handlers, "make verify", "all ok");
  editOk(handlers, "app/models/a.py"); editOk(handlers, "tests/api/test_a.py"); editOk(handlers, "app/services/b.py"); editOk(handlers, "app/routers/c.py");
  for (let i = 0; i < 16; i++) { now += 60_000; editOk(handlers, "app/models/a.py"); turn(handlers); }
  check("O3: tests present -> no test nudge", sent.length === 0);
}

{ // O4: under the source threshold -> no nudge
  const { handlers, sent } = makePi();
  redFail(handlers); now += 10_000; bash(handlers, "make verify", "all ok");
  editOk(handlers, "app/models/a.py"); editOk(handlers, "app/services/b.py");
  for (let i = 0; i < 16; i++) { now += 60_000; editOk(handlers, "app/models/a.py"); turn(handlers); }
  check("O4: 2 src files -> no test nudge", sent.length === 0);
}

{ // P: REG-WATCH — registration import loss is announced immediately
  // 2026-11-01 기대 변경(제거): REG-WATCH 를 걷어냈다 — 발화 0 이었고 배선 줄 소실은 additive 가드·check-* 가 맡는다(decks/harness-history). 이제 침묵한다.
  const { mkdirSync, writeFileSync, rmSync } = await import("node:fs");
  const FIX = join(FIXROOT, "regfix");
  rmSync(FIX, { recursive: true, force: true });
  mkdirSync(FIX + "/backend/alembic", { recursive: true });
  mkdirSync(FIX + "/backend/tests", { recursive: true });
  const ENV = FIX + "/backend/alembic/env.py";
  writeFileSync(ENV, "from app.models.user import User  # noqa\nfrom app.models.batch import Batch  # noqa\nrun()\n");
  writeFileSync(FIX + "/backend/tests/conftest.py", "from app.models.batch import Batch  # noqa\n");
  process.chdir(FIX);
  const { handlers, sent } = makePi();
  // cwd stays at the fixture for the whole block — regCheck resolves against cwd
  // P1: an edit that drops the User import -> immediate message
  writeFileSync(ENV, "from app.models.batch import Batch  # noqa\nfrom app.models.notice import Notice  # noqa\nrun()\n");
  handlers.tool_result({ toolName: "edit", isError: false, input: { path: "backend/alembic/env.py" }, content: [{ type: "text", text: "ok" }] }, ctx);
  check("P1: dropped registration import -> silent (REG-WATCH removed)", sent.length === 0);
  // P2: same loss again -> no duplicate
  handlers.tool_result({ toolName: "edit", isError: false, input: { path: "backend/alembic/env.py" }, content: [{ type: "text", text: "ok" }] }, ctx);
  check("P2: same loss again -> silent", sent.length === 0);
  // P3: unrelated file edit -> silent
  handlers.tool_result({ toolName: "edit", isError: false, input: { path: "backend/app/models/notice.py" }, content: [{ type: "text", text: "ok" }] }, ctx);
  check("P3: unrelated edit silent", sent.length === 0);
  // P4: bash sed touching conftest with a dropped import -> caught via command match
  writeFileSync(FIX + "/backend/tests/conftest.py", "x = 1\n");
  handlers.tool_result({ toolName: "bash", isError: false, input: { command: "sed -i '' 'd' backend/tests/conftest.py" }, content: [{ type: "text", text: "ok" }] }, ctx);
  check("P4: bash sed loss on conftest -> silent", sent.length === 0);
  process.chdir(REPO);
}

{ // P5: REG-WATCH content-based trigger — no input path, file named only in the result text
  // 2026-11-01 기대 변경(제거): REG-WATCH 를 걷어냈다 — 발화 0 이었고 배선 줄 소실은 additive 가드·check-* 가 맡는다(decks/harness-history). 이제 침묵한다.
  const { mkdirSync, writeFileSync, rmSync } = await import("node:fs");
  const FIX = join(FIXROOT, "regfix3");
  rmSync(FIX, { recursive: true, force: true });
  mkdirSync(FIX + "/backend/alembic", { recursive: true });
  mkdirSync(FIX + "/backend/tests", { recursive: true });
  writeFileSync(FIX + "/backend/alembic/env.py", "from app.models.user import User  # noqa\nrun()\n");
  writeFileSync(FIX + "/backend/tests/conftest.py", "x = 1\n");
  process.chdir(FIX);
  const { handlers, sent } = makePi();
  writeFileSync(FIX + "/backend/alembic/env.py", "run()\n");
  handlers.tool_result({ toolName: "edit", isError: false, input: {}, content: [{ type: "text", text: "[backend/alembic/env.py#AB12] applied" }] }, ctx);
  check("P5: content-only trigger -> silent", sent.length === 0);
  process.chdir(REPO);
}

{ // Q1: full-gate success clears red regardless of Jaccard (stale-redSig fix)
  const { handlers, sent } = makePi();
  editOk(handlers);
  redFail(handlers, ".venv/bin/pytest -q tests/core/test_seed_api_actor.py -x");
  now += 30_000; bash(handlers, "make verify", "all green, 150 passed");
  handlers.turn_end({}, ctx); // prose finish
  check("Q1: narrow red + green full gate -> finish is silent (no stale re-drive)",
    sent.length === 0);
}



{ // R1: finish-block is uncapped and releases after a real gate run
  const { handlers, sent } = makePi();
  editOk(handlers, "a.py"); editOk(handlers, "b.py"); editOk(handlers, "c.py");
  handlers.turn_end({}, ctx); handlers.turn_end({}, ctx); handlers.turn_end({}, ctx);
  check("R1a: three gate-less finishes -> three blocks, third names the command",
    sent.length === 3 && /nothing has verified your last change/.test(sent[2] ?? "") && /single next action/.test(sent[2] ?? ""));
  now += 10_000; bash(handlers, "make verify", "all green, 150 passed");
  handlers.turn_end({}, ctx);
  check("R1b: after a gate run the finish is silent (block released)", sent.length === 3);
}

{ // R2: a harness notice standing after the last gate run blocks the finish
  const { handlers, sent } = makePi();
  editOk(handlers);
  now += 10_000; bash(handlers, "make verify", "all green");
  now += 10_000;
  handlers.tool_result({ toolName: "edit", isError: false, input: { path: "app/models/notice.py" },
    content: [{ type: "text", text: "wrote ok <system-notice> [check-backend-domain] 3 issue(s): - notice: missing repository file" }] }, ctx);
  handlers.turn_end({}, ctx);
  check("R2a: standing check-* notice after the gate -> FINISH-BLOCK",
    sent.length === 1 && /notice was raised after your last successful verification/.test(sent[0] ?? ""));
  now += 10_000; bash(handlers, "make verify", "all green again");
  handlers.turn_end({}, ctx);
  check("R2b: fresh gate after the notice -> finish is silent", sent.length === 1);
}

{ // S1: 사용자가 Esc 로 끊은 턴은 마감 신호가 아니다 (2026-08-30)
  // 중단된 턴에는 도구 결과가 없어 prose 판정이 참이 된다 — 가드가 없으면 마감 게이트가 사용자
  // 메시지를 밀어 넣어 방금 취소한 작업을 다시 굴린다(사용자에겐 Esc 가 안 먹는 것으로 보인다).
  const { handlers, sent } = makePi();
  editOk(handlers, "a.py"); editOk(handlers, "b.py"); editOk(handlers, "c.py");
  handlers.turn_end({ message: { role: "assistant", stopReason: "aborted" } }, ctx);
  check("S1a: aborted turn -> silent (Esc 가 막히지 않는다)", sent.length === 0);
  handlers.turn_end({ message: { role: "assistant", stopReason: "error" } }, ctx);
  // 오류 중단은 사용자가 멈춘 것이 아니다 — 미완인 채 조용히 끝나는 것을 막으려고 재개를 요청한다
  // (2026-09-01 실측: 벤치 셀이 18/26·게이트 빨강 상태로 32분 만에 종료, 마감 개입 0).
  check("S1b: errored turn -> session_stop 이어가기로 재개 요청(사용자 중단과 구분)",
    sent.length === 1 && /runtime error/.test(sent[0] ?? ""));
  check("S1b2: 재개 요청은 한 번만 — 다음 정착에서 다시 나가지 않는다", handlers.session_stop({}) === undefined);
  handlers.turn_end({ message: { role: "assistant", stopReason: "end_turn" } }, ctx);
  check("S1c: 정상 마감은 그대로 막힌다(가드가 게이트를 죽이지 않는다)",
    sent.length === 2 && /nothing has verified your last change/.test(sent[1] ?? ""));
}

{ // S2: 오류 중단의 재개 요청도 END_GATE_MAX 예산을 공유한다(무한 재구동 금지)
  const { handlers, sent } = makePi();
  editOk(handlers, "a.py"); editOk(handlers, "b.py"); editOk(handlers, "c.py");
  const err = () => handlers.turn_end({ message: { role: "assistant", stopReason: "error" } }, ctx);
  err(); err(); err();
  check("S2a: 오류 재개는 END_GATE_MAX(2) 까지만", sent.length === 2);
}

{ // S2b: omp 가 스스로 재시도하면 session_stop 이 오지 않는다 — 이어진 턴이 직전 판정을 지우고 예산도 쓰지 않는다
  const { handlers, sent } = makePi();
  editOk(handlers, "a.py");
  handlers.turn_end_raw({ message: { role: "assistant", stopReason: "error" } }, ctx);
  handlers.turn_end({ message: { role: "assistant", stopReason: "toolUse" }, toolResults: [{}] }, ctx);
  check("S2b: 재시도로 이어진 오류 -> 재개를 내지 않는다", handlers.session_stop({}) === undefined && sent.length === 0);
}

{ // S2c: 판정은 turn_end 에서 하되 말은 session_stop 에서만 한다(sendUserMessage 를 쓰지 않는다)
  const { handlers, sent } = makePi();
  editOk(handlers, "a.py");
  handlers.turn_end_raw({ message: { role: "assistant", stopReason: "end_turn" } }, ctx);
  const before = sent.length;
  const r = handlers.session_stop({});
  check("S2c: 마감 차단은 session_stop 의 이어가기로만 나간다", before === 0 && r?.continue === true && /nothing has verified/.test(r.additionalContext ?? ""));
}

{ // S3: 첫 변경 전의 오류 중단도 재개한다(2026-10-28 기대 변경 — 예전 "침묵"은 할 말이 없다는 가정이었는데,
  // 서버가 퇴화한 툴 호출을 오류로 끊은 세션 둘이 첫 편집 전이었고 둘 다 산출 0 으로 끝났다). 검증 요구는 하지 않는다.
  const { handlers, sent } = makePi();
  handlers.turn_end({ message: { role: "assistant", stopReason: "error" } }, ctx);
  check("S3: 변경 없는 오류 중단 -> '이어서 하라' 재개(검증 요구 없음)",
    sent.length === 1 && /before you changed anything/.test(sent[0] ?? "") && !/verified/.test(sent[0] ?? ""));
  handlers.turn_end({ message: { role: "assistant", stopReason: "error" } }, ctx);
  handlers.turn_end({ message: { role: "assistant", stopReason: "error" } }, ctx);
  check("S3b: 같은 END_GATE_MAX(2) 예산을 쓴다", sent.length === 2);
}

{ // P6: a Dep-alias replacement in services.py is announced (non-import wiring line)
  // 2026-11-01 기대 변경(제거): REG-WATCH 를 걷어냈다 — 발화 0 이었고 배선 줄 소실은 additive 가드·check-* 가 맡는다(decks/harness-history). 이제 침묵한다.
  const { mkdirSync, writeFileSync, rmSync } = await import("node:fs");
  const FIX = join(FIXROOT, "regfix6");
  rmSync(FIX, { recursive: true, force: true });
  mkdirSync(FIX + "/backend/app/dependencies", { recursive: true });
  mkdirSync(FIX + "/backend/alembic", { recursive: true });
  mkdirSync(FIX + "/backend/tests", { recursive: true });
  mkdirSync(FIX + "/backend/app", { recursive: true });
  writeFileSync(FIX + "/backend/alembic/env.py", "from app.models.user import User  # noqa\n");
  writeFileSync(FIX + "/backend/tests/conftest.py", "x = 1\n");
  writeFileSync(FIX + "/backend/app/main.py", "app.include_router(user_router)\n");
  writeFileSync(FIX + "/backend/app/dependencies/services.py",
    "UserServiceDep = Annotated[UserService, Depends(get_user_service)]\n");
  process.chdir(FIX);
  const { handlers, sent } = makePi();
  writeFileSync(FIX + "/backend/app/dependencies/services.py",
    "NoticeServiceDep = Annotated[NoticeService, Depends(get_notice_service)]\n");
  handlers.tool_result({ toolName: "edit", isError: false, input: { path: "backend/app/dependencies/services.py" }, content: [{ type: "text", text: "ok" }] }, ctx);
  check("P6: Dep-alias replacement in services.py -> silent", sent.length === 0);
  process.chdir(REPO);
}

{ // R3: 규모가 큰 변경도 단위 검증 + check-changed 로 마감한다 — 전수 게이트는 작업을 넘긴 뒤 한 번 돈다
  const { handlers, sent } = makePi();
  editOk(handlers, "a.py"); editOk(handlers, "b.py"); editOk(handlers, "c.py");
  now += 10_000; bash(handlers, "make -C backend verify", "all green");
  now += 10_000; bash(handlers, "make check-changed", "PASS");
  handlers.turn_end({}, ctx);
  check("R3: 3 files + backend unit gate green + check-changed -> finish is silent", sent.length === 0);
}





{ // B: 하드 finish-block 의 상한(2026-09-02 퇴행 루프 실측: 차단 104회가 캡을 태우고
  //    차단 프롬프트가 ctx 를 모델 창 밖으로 밀었다). 상한 뒤에는 빨간 채로 끝나게 둔다.
  const { handlers, sent } = makePi();
  editOk(handlers, "a.py"); editOk(handlers, "b.py"); editOk(handlers, "c.py");
  for (let i = 0; i < 20; i++) handlers.turn_end({}, ctx);
  check("B1: 무한 퇴행에도 차단은 상한(8)까지만", sent.length === 8);
  check("B2: 상한 도달 뒤의 종료 시도는 조용히 통과", (() => { const n = sent.length; handlers.turn_end({}, ctx); return sent.length === n; })());
}

{ // X: 프롬프트 간 상태 — 인터랙티브에서 프롬프트 하나 = omp 프로세스 하나다.
  // 실측(2026-08-29 4프롬프트 세션): 브리핑이 4회 반복됐고, p2·p3 가 게이트를 15회 돌았는데
  // p4 가 "이 세션은 풀 검증을 한 번도 안 돌렸다"며 다시 막았다.
  const p1 = makePi();                                    // 프롬프트 1 (상태 초기화)
  now += 30_000; editOk(p1.handlers, "a.py");
  bash(p1.handlers, "make verify", "all green");           // 게이트 통과
  p1.handlers.turn_end({}, ctx);
  check("X1: gate after the change -> finish is silent", p1.sent.length === 0);

  const p2 = makePiKeepState();                            // 프롬프트 2 (같은 트리, 새 프로세스)
  check("X2: the brief is not repeated in the next prompt", p2.sent.length === 0);
  p2.handlers.turn_end({}, ctx);
  check("X3: carried gate + no new change -> no finish block", p2.sent.length === 0);

  now += 30_000; editOk(p2.handlers, "b.py");              // 새 변경
  p2.handlers.turn_end({}, ctx);
  check("X4: a change after the carried verification -> blocked again",
    p2.sent.length === 1 && /nothing has verified your last change/.test(p2.sent[0] ?? ""));
}


{ // N: 축소판의 계약(2026-08-29). 남은 신호는 셋뿐이고, 건강한 세션은 아무 말도 듣지 않는다.
  { const handlers = {}; const sent = []; const steers = [];
    try { rmSync(".omp/state/discipline.json"); } catch { /* 없으면 그만 */ }
    registerDiscipline({
      on: settleOn(handlers, sent),
      sendUserMessage: (m) => sent.push(m),
      // steer 채널을 쓰면 실패한다 — 이 채널이 도구 호출 2,266건을 취소했다(코퍼스 부검).
      sendMessage: (...a) => { steers.push(a); },
    });
    now += 10_000; handlers.turn_end({ toolResults: [{}] }, ctx);
    check("N1: registering the extension sends nothing (no opening brief)", sent.length === 0);
    check("N2: the steer channel is never used", steers.length === 0);

    now += 30_000;
    for (let i = 0; i < 6; i++) editOk(handlers, `app/f${i}.py`);
    bash(handlers, "make verify", "all green, 150 passed");
    handlers.turn_end({}, ctx);
    check("N3: a healthy cell — six writes, a green root gate, a prose finish — receives zero messages",
      sent.length === 0 && steers.length === 0); }

}






{ // OMP: 컨텍스트 관리는 omp 소관이다 — 확장은 문맥을 만지지 않는다(2026-08-30 짝 비교 결론).
  // ON(상한 0.6) 3셀은 자체 종료 0/3·게이트 초록 0/3, OFF(상한 0) 3셀은 1/3·1/3 이었고 회귀는 6셀 모두 0.
  // 컷이 필요하다는 근거가 하나도 없었다. 원래 근거(ctx 45k→22k)는 개입이 도구 호출을 취소하며
  // 컨텍스트를 부풀리던 옛 하네스의 수치였다.
  const handlers = {}; const sent = [];
  try { rmSync(".omp/state/discipline.json"); } catch { /* 없으면 그만 */ }
  registerDiscipline({ on: (e, h) => { handlers[e] = h; }, sendUserMessage: (m) => sent.push(m) });
  check("OMP1: the extension registers no context handler", handlers.context === undefined);
  const usage = { getContextUsage: () => ({ tokens: 125_000, contextWindow: 131_072 }) };
  handlers.turn_end({ toolResults: [{}] }, usage);
  now += 5_000; editOk(handlers, "app/x.py");
  now += 30_000; handlers.turn_end({ toolResults: [{}] }, usage);
  check("OMP2: a nearly full window produces no message", sent.length === 0);
}

{ // T: 요구 규칙 점검 — 테스트를 쓴 세션의 첫 깨끗한 마감에 한 번(2026-11-03, 게이트 초록·레퍼런스 탈락 셀 넷의 공통 구멍).
  const green = (h) => { now += 10_000; bash(h, "make -C backend test-fast t=\"tests/services/test_a.py\"", "3 passed"); now += 5_000; bash(h, "make check-changed", "PASS"); };
  { const { handlers, sent } = makePi();
    now += 30_000; editOk(handlers, "app/services/a.py"); editOk(handlers, "tests/services/test_a.py");
    green(handlers); handlers.turn_end({}, ctx);
    check("T1: tests written + every check green + prose finish -> one requirement audit",
      sent.length === 1 && /audit your tests against the requirement/.test(sent[0] ?? ""));
    handlers.turn_end({}, ctx);
    check("T2: the audit is sent once — the next finish is silent", sent.length === 1);
    now += 30_000; editOk(handlers, "tests/services/test_a.py"); handlers.turn_end({}, ctx);
    check("T3: an assertion added after the audit is a change — the finish gate holds it until verified",
      sent.length === 2 && /nothing has verified your last change/.test(sent[1] ?? ""));
    green(handlers); handlers.turn_end({}, ctx);
    check("T4: verified after the audit -> finish is silent", sent.length === 2); }
  { const { handlers, sent } = makePi();
    now += 30_000; editOk(handlers, "app/services/a.py"); editOk(handlers, "tests/services/test_a.py");
    green(handlers); handlers.turn_end({}, ctx);
    handlers.session_compact?.({}); handlers.turn_end({}, ctx);
    check("T4b: a compaction while the audit is open -> the next finish re-sends it, saying the cut lost its findings",
      sent.length === 2 && /audit was cut by a context compaction/.test(sent[1] ?? "") && /audit your tests/.test(sent[1] ?? ""));
    handlers.session_compact?.({}); handlers.turn_end({}, ctx);
    check("T4c: the audit is re-sent once — a second compaction does not reopen it", sent.length === 2); }
  { const { handlers, sent } = makePi();
    now += 30_000; editOk(handlers, "app/services/a.py"); editOk(handlers, "tests/services/test_a.py");
    green(handlers); handlers.turn_end({}, ctx);
    now += 30_000; editOk(handlers, "tests/services/test_b.py"); green(handlers);
    handlers.session_compact?.({}); handlers.turn_end({}, ctx);
    check("T4e: a reopened audit names the tests the cut audit already wrote and asks only for the rules left",
      sent.length === 2 && /tests\/services\/test_b\.py/.test(sent[1] ?? "") && !/test_a\.py/.test(sent[1] ?? "") &&
      /audit only the rules none of them reaches/.test(sent[1] ?? "") && !/Do it once more/.test(sent[1] ?? "")); }
  { const { handlers, sent } = makePi();
    now += 30_000; editOk(handlers, "app/services/a.py"); editOk(handlers, "tests/services/test_a.py");
    green(handlers); handlers.turn_end({}, ctx);
    handlers.session_compact?.({}); now += 30_000; editOk(handlers, "tests/services/test_c.py"); green(handlers);
    handlers.turn_end({}, ctx);
    check("T4f: an audit the model carried on past the cut (a test written after it) is not re-sent", sent.length === 1); }
  { const { handlers, sent } = makePi();
    now += 30_000; editOk(handlers, "app/services/a.py"); editOk(handlers, "tests/services/test_a.py");
    green(handlers); handlers.turn_end({}, ctx); handlers.turn_end({}, ctx);
    handlers.session_compact?.({}); handlers.turn_end({}, ctx);
    check("T4d: a compaction after a finish closed the audit does not reopen it", sent.length === 1); }
  { const { handlers, sent } = makePi();
    now += 30_000; editOk(handlers, "app/services/a.py"); editOk(handlers, "tests/services/test_a.py");
    redFail(handlers, "make -C backend test-fast t=\"tests/services/test_a.py\""); handlers.turn_end({}, ctx);
    check("T5: a red finish is re-driven, not audited", sent.length === 1 && /verification result was failing/.test(sent[0] ?? "")); }
  { const { handlers, sent } = makePi();
    now += 30_000; editOk(handlers, "app/services/a.py"); green(handlers); handlers.turn_end({}, ctx);
    check("T6: no test written -> no audit (nothing to hold the rules)", sent.length === 0); }
  { const { mkdirSync: mk, writeFileSync: wf } = await import("node:fs");
    mk("docs", { recursive: true }); wf("docs/spec.md", "# Requirement\n- `grounded: bool = False`\n");
    const { handlers, sent } = makePi();
    handlers.before_agent_start?.({ prompt: "Implement the requirement in docs/spec.md." });
    now += 30_000; editOk(handlers, "app/services/a.py"); editOk(handlers, "tests/services/test_a.py");
    green(handlers); handlers.turn_end({}, ctx);
    check("T7: the audit names the requirement document the task named, to be re-read rather than the code",
      sent.length === 1 && /Re-read `docs\/spec\.md` now — the document, not your code/.test(sent[0] ?? "")); }
}

{ // V: 요구서가 산출물로 적은 파일 중 손대지 않은 것이 남은 깨끗한 마감 — 한 번 짚고, 다음 깨끗한 마감은 요구 규칙 점검으로 간다
  // (2026-11-04, 레퍼런스가 채점하는 테스트 파일을 통째로 건너뛴 셀 5/110). git 이 없는 트리는 판정하지 않는다(T1~T7 이 그 경우).
  const { mkdirSync: mk, writeFileSync: wf, rmSync: rm } = await import("node:fs");
  const { execFileSync: ex } = await import("node:child_process");
  const GIT = join(tmpdir(), "llm-bench-proof-deliverables");
  rm(GIT, { recursive: true, force: true }); mk(join(GIT, "docs"), { recursive: true }); mk(join(GIT, "tests"), { recursive: true });
  wf(join(GIT, "docs/spec.md"), "# Requirement\n\n## 산출물\n\n| 파일 | |\n|---|---|\n| `app/a.py` | 새로 |\n| `tests/test_a.py` | 수정 |\n");
  wf(join(GIT, "tests/test_a.py"), "def test_old():\n    pass\n");
  for (const a of [["init", "-q"], ["add", "-A"], ["-c", "user.email=p@x", "-c", "user.name=p", "commit", "-qm", "base"]]) ex("git", a, { cwd: GIT });
  process.chdir(GIT);
  const green = (h) => { now += 10_000; bash(h, "make -C backend test-fast t=\"tests/test_b.py\"", "3 passed"); now += 5_000; bash(h, "make check-changed", "PASS"); };
  { const { handlers, sent } = makePi();
    handlers.before_agent_start?.({ prompt: "Implement the requirement in docs/spec.md." });
    wf(join(GIT, "app.py"), "x = 1\n"); mk(join(GIT, "app"), { recursive: true }); wf(join(GIT, "app/a.py"), "x = 1\n");
    now += 30_000; editOk(handlers, "app/a.py"); editOk(handlers, "tests/test_b.py");
    green(handlers); handlers.turn_end({}, ctx);
    check("V1: a clean finish with a listed deliverable unchanged names it once, before the audit",
      sent.length === 1 && /deliverables you have not changed yet: `tests\/test_a\.py`/.test(sent[0] ?? "") && !/app\/a\.py/.test(sent[0] ?? ""));
    handlers.turn_end({}, ctx);
    check("V2: the next clean finish goes on to the requirement audit, the deliverables note is not repeated",
      sent.length === 2 && /audit your tests against the requirement/.test(sent[1] ?? "")); }
  { const { handlers, sent } = makePi();
    handlers.before_agent_start?.({ prompt: "Implement the requirement in docs/spec.md." });
    wf(join(GIT, "tests/test_a.py"), "def test_old():\n    pass\n\ndef test_new():\n    pass\n");
    now += 30_000; editOk(handlers, "app/a.py"); editOk(handlers, "tests/test_a.py");
    green(handlers); handlers.turn_end({}, ctx);
    check("V3: every listed deliverable changed -> straight to the audit", sent.length === 1 && /audit your tests/.test(sent[0] ?? "")); }
  process.chdir(STATEROOT);
}

{ // U: 초록 check-changed 뒤 개별 check-* 반복 — 두 번째에 한 번만 툴 결과에 덧붙인다(2026-11-03, 한 셀이 69회 손으로 돌렸다).
  const run = (h, cmd) => h.tool_result({ toolName: "bash", isError: false, input: { command: cmd }, content: [{ type: "text", text: "PASS" }] }, ctx);
  { const { handlers } = makePi();
    now += 30_000; editOk(handlers, "app/services/a.py");
    now += 10_000; bash(handlers, "make check-changed", "PASS");
    const r1 = run(handlers, "make check-backend-domain"); const r2 = run(handlers, "make check-backend-naming"); const r3 = run(handlers, "make check-backend-tests");
    check("U1: after a green check-changed the second single check carries one note, the first and third none",
      r1 === undefined && /\[checks\] `make check-changed` already ran/.test(JSON.stringify(r2?.content ?? "")) && r3 === undefined); }
  { const { handlers } = makePi();
    now += 30_000; editOk(handlers, "app/services/a.py");
    const r1 = run(handlers, "make check-backend-domain"); const r2 = run(handlers, "make check-backend-naming");
    check("U2: no green check-changed since the change -> single checks are legitimate, no note", r1 === undefined && r2 === undefined); }
  { const { handlers } = makePi();
    now += 30_000; editOk(handlers, "app/services/a.py"); now += 10_000; bash(handlers, "make check-changed", "PASS");
    const r1 = run(handlers, "make check-changed"); const r2 = run(handlers, "make check-changed");
    check("U3: re-running check-changed itself is not a single-check sweep", r1 === undefined && r2 === undefined); }
}

process.exit(failures ? 1 : 0);
