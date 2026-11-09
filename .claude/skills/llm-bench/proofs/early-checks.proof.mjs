// early-checks 확장 프루프(2026-10-28, 하네스 루프). 근거: 7과제 세션에서 첫 check-changed 가 셀 wall 의 45~89% 지점에 돌았고,
// 그때 드러난 FAIL 71건은 해당 파일을 처음 쓴 뒤 중앙값 18분(p75 33분) 지나서야 모델에게 닿았다.
// 계약: 간격이 지났고 그 사이 파일 편집이 있으면 검사를 뒤에서 띄우고(모델은 기다리지 않는다), 끝난 뒤 첫 툴 결과에
// 아직 알리지 않은 FAIL 줄만 붙인다. 초록·이미 본 위반은 조용하다. 모델이 직접 돌린 check-changed 출력은 본 것으로 센다.
import { resolve, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..");
const { SANDBOX_DIR } = await import(pathToFileURL(REPO + "/.claude/hooks/lib/sandbox.ts").href);
const mod = await import(pathToFileURL(`${REPO}/${SANDBOX_DIR}/.omp/extensions/early-checks/early-checks.ts`).href);

let failures = 0;
const check = (name, cond) => { console.log(`${cond ? "PASS" : "FAIL"}  ${name}`); if (!cond) failures++; };
const MIN = 60_000;
const settle = () => new Promise((r) => setTimeout(r, 0));

function harness(outputs, origin = () => "untouched") {
  const h = {}; const sent = [];
  let now = 0, runs = 0;
  mod.registerEarlyChecks({ on: (e, f) => { h[e] = f; }, sendUserMessage: (m) => sent.push(m) }, async () => outputs[runs++] ?? "", () => now, origin);
  // 핸들러가 undefined 를 돌려주면 결과는 원래 내용 그대로다.
  const result = (ev) => { const r = h.tool_result(ev); return (r?.content ?? ev.content).map((c) => c.text).join(""); };
  return {
    advance: (m) => { now += m * MIN; },
    edit: (isError = false, path = "") => result({ toolName: "edit", input: path ? { path } : {}, isError, content: [{ type: "text", text: "ok" }] }),
    read: () => result({ toolName: "read", input: {}, isError: false, content: [{ type: "text", text: "body" }] }),
    bash: (command, out) => result({ toolName: "bash", input: { command }, isError: false, content: [{ type: "text", text: out }] }),
    note: () => result({ toolName: "progress_note", input: {}, isError: false, content: [{ type: "text", text: "saved" }] }),
    runs: () => runs,
    turnEnd: () => h.turn_end?.({}, {}),
    sent,
  };
}
const RED = "==> check-backend-batch\n    FAIL: job.py: raw session usage forbidden\n==> check-backend-migrations\n    FAIL: 15_x.py: filename must name the table it seeds\n";

check("E1: FAIL lines are extracted, trimmed and de-duplicated; FAILED (pytest) is not a FAIL line",
  mod.failLines(RED + "    FAIL: job.py: raw session usage forbidden\nFAILED tests/x.py::t\n").join("|") ===
    "job.py: raw session usage forbidden|15_x.py: filename must name the table it seeds");
{
  const t = harness([RED]);
  t.edit();
  check("E2: nothing runs before the interval has passed", t.runs() === 0);
  t.advance(5); t.read();
  check("E3: after the interval, with an edit in between, one background run starts", t.runs() === 1);
  await settle();
  const n = t.read();
  check("E4: the next tool result carries the new violations and says to fix them now",
    n.includes("[early check]") && n.includes("2 new violation(s)") && n.includes("filename must name the table") && n.includes("Fix these now"));
  check("E5: the notice is delivered once", t.read() === "body");
  t.advance(5); t.read();
  check("E6: no run without an edit since the last run", t.runs() === 1);
}
{
  const t = harness([RED, RED]);
  t.edit(); t.advance(5); t.edit(); await settle(); t.read();
  t.edit(); t.advance(5); t.read(); await settle();
  check("E7: the same violations are not announced twice", t.runs() === 2 && t.read() === "body");
}
{
  const t = harness(["==> check-backend-batch\n    PASS: ok\n"]);
  t.edit(); t.advance(5); t.read(); await settle();
  check("E8: a green run is silent", t.read() === "body");
}
{
  const t = harness([RED]);
  t.edit(); t.advance(5);
  t.bash("make check-changed", RED);
  check("E9: the model's own check-changed resets the clock and the edit count (no duplicate run)", t.runs() === 0);
  t.edit(); t.advance(5); t.read(); await settle();
  check("E10: violations the model already saw in its own run are not announced", t.read() === "body");
}
{
  const t = harness([RED]);
  t.edit(true); t.advance(5); t.read();
  check("E11: a failed edit does not count as a change", t.runs() === 0);
}
{
  const many = Array.from({ length: 20 }, (_, i) => `    FAIL: f${i}.py: bad`).join("\n");
  const t = harness([many]);
  t.edit(); t.advance(5); t.read(); await settle();
  const n = t.read();
  check("E12: a long list is capped and points at make check-changed for the rest", n.includes("and 8 more") && n.includes("make check-changed"));
}

{
  // 2026-10-31(r7, 세션 39개 중 8개): 이 세션이 고친 테스트의 같은 노드가 거듭 빨갰고, 모델은 제품 코드를 그 기대에 맞췄다.
  check("E13: failing node ids are read from FAILED and ERROR lines",
    JSON.stringify(mod.failedNodes("FAILED tests/a.py::test_x[1] - AssertionError\nERROR tests/b.py::t - E\n1 failed")) === JSON.stringify(["tests/a.py::test_x[1]", "tests/b.py::t"]));
  // 2026-11-01 기대 변경(제거): `[test loop]` 는 배선을 끊었다 — 발화 열네 번에 행동 변화 0(decks/harness-history). 함수는 남아
  // 아래 두 케이스는 함수 자체를 고정하고, 배선이 침묵하는지는 E20 이 본다.
  check("E14: a test file this session did not change gets no notice", mod.testLoopText("tests/a.py::test_x", 3, "") === null);
  const t = mod.testLoopText("tests/a.py::test_x", 3, "--- a/x\n+++ b/x\n-    assert a == 3\n+    assert a == 4\n");
  check("E15: the notice names the node, says HEAD passed, and shows the diff",
    t.includes("`tests/a.py::test_x` has failed 3 times") && /At HEAD this test passed/.test(t) && t.includes("+    assert a == 4") && /new test of its own/.test(t));
}
{
  // 2026-10-31(r7): 75분 동안 lint 를 한 번도 안 돌린 세션 — 이른 검사가 ruff 를 넣어 테스트 파일의 E501 을 알린다.
  const { lintLines } = await import(pathToFileURL(`${REPO}/${SANDBOX_DIR}/.omp/hooks/lib/hook-changed-checks.ts`).href);
  check("E16: lint lines cover only changed backend python files that exist", lintLines(["frontend/a.ts", "backend/app/missing.py"], `${REPO}/${SANDBOX_DIR}`).length === 0);
}

{
  // 2026-10-31(r8, 세션 6개): progress_note 결과에 붙은 알림은 곧 리셋이 지웠고, 이미 본 것으로 쳐져 다시 오지 않았다.
  // 계약: progress_note 결과에는 붙이지 않고 다음 툴 결과까지 들고 간다.
  const t = harness([RED]);
  t.edit(); t.advance(5); t.read(); await settle();
  const r = t.note();
  check("E17: a pending notice skips the progress_note result and lands on the next one", r === "saved" && t.read().includes("[early check]"));
}

{
  // 2026-10-31(r9, 세션 6개): 알림 줄의 최대 30% 가 검사 시작 뒤 고친 파일을 가리켰다(방금 채운 리비전에 "비었다, 지워라").
  // 계약: 검사가 시작된 뒤 고친 파일을 지목한 줄은 버리고, 다음 검사에 여전히 빨가면 새 위반으로 다시 온다.
  const t = harness([RED, RED]);
  t.edit(); t.advance(5); t.read();
  t.edit(false, "backend/alembic/versions/15_x.py");
  await settle();
  const n = t.read();
  check("E18: a line about a file edited after the run started is dropped", n.includes("raw session usage") && !n.includes("15_x.py"));
  t.advance(5); t.read(); await settle();
  check("E19: still red at the next run, it comes back as new", t.read().includes("15_x.py"));
}

{
  // 2026-11-01 기대 변경(제거): 이 세션이 고친 테스트가 세 번 빨개도 툴 결과에 `[test loop]` 가 붙지 않는다.
  const t = harness([]);
  const red = "FAILED tests/a.py::test_x - AssertionError\n1 failed";
  let out = "";
  for (let i = 0; i < 3; i++) out = t.bash("make test-fast t=tests/a.py", red);
  check("E20: a test failing three times gets no [test loop] tail on the tool result", out === red && !out.includes("[test loop]"));
}

{
  // 빨강 나이(decks/harness-history): 시간 초과 넷이 같은 부류 — 자기 대본 테스트의 빨강을 45~56분 쫓으며 check-changed 0회.
  // 계약: 같은 실패가 검증 실행 3회 이상·RED_AGE_MS 이상 이어지면 그 실패마다 한 번, 턴 끝에 사용자 역할 메시지로 낸다.
  // 기대 변경: 문턱 8분→5분 — 막힌 세션이 같은 실패를 12분 쫓는 동안 신호가 0회였다(decks/harness-history). 아래 시각(4+5분)은
  // 두 문턱 모두에서 같은 결과라 그대로 둔다; 5분 경계는 E31 이 본다.
  const red = "FAILED tests/agent/test_report.py::test_flow - AssertionError: 3 != 2\n1 failed";
  const t = harness([]);
  t.bash("make test-fast t=tests/agent/test_report.py", red); t.advance(4);
  t.bash("make test-fast t=tests/agent/test_report.py", red); t.advance(5);
  t.turnEnd();
  check("E21: two runs over nine minutes are silent", t.sent.length === 0);
  const out = t.bash("make test-fast t=tests/agent/test_report.py", red);
  check("E22: the tool result itself is untouched", out === red);
  t.turnEnd();
  check("E23: the third run past eight minutes sends one user message at turn end",
    t.sent.length === 1 && t.sent[0].includes("tests/agent/test_report.py::test_flow") && /failing for 9 minutes, across 3/.test(t.sent[0]) &&
    /requirement document/.test(t.sent[0]) && /make check-changed/.test(t.sent[0]));
  t.advance(10); t.bash("make test-fast t=tests/agent/test_report.py", red); t.turnEnd();
  check("E24: the same failure is told once per session", t.sent.length === 1);
}
{
  const red = "FAILED tests/a.py::test_x - AssertionError\n1 failed";
  const t = harness([]);
  for (let i = 0; i < 3; i++) { t.bash("pytest tests/a.py", red); t.advance(1); }
  t.turnEnd();
  check("E25: three runs inside three minutes are silent (young red)", t.sent.length === 0);
}
{
  // 기대 변경: 실행 문턱 3회→2회(decks/harness-history — 좁은 단위 테스트만 도는 동안 커버리지 빨강이 15분 늦게 닿았다). 옛 시각
  // (5분 뒤 두 번째 실행)은 이제 그 자리에서 발화하므로, 두 사실을 각각 4분 안쪽 실행으로 다시 세운다.
  const red = "FAILED tests/a.py::test_x - AssertionError\n1 failed";
  const t = harness([]);
  t.bash("pytest tests/a.py", red); t.advance(4);
  t.bash("pytest tests/b.py", "1 passed");                 // 다른 파일만 돌린 초록은 지우지 않는다
  t.bash("pytest tests/a.py", red); t.advance(1); t.bash("pytest tests/a.py", red); t.turnEnd();
  check("E26: another file's green does not reset the age", t.sent.length === 1 && /failing for 5 minutes, across 3/.test(t.sent[0]));
  const u = harness([]);
  u.bash("pytest tests/a.py", red); u.advance(4); u.bash("pytest tests/a.py", red);
  u.bash("pytest tests/a.py", "1 passed");                 // 같은 파일이 초록 — 나이가 처음부터 다시 센다
  u.advance(1); u.bash("pytest tests/a.py", red); u.advance(4); u.bash("pytest tests/a.py", red); u.turnEnd();
  check("E26b: a green run of the same file resets the age", u.sent.length === 0);
  u.advance(1); u.bash("pytest tests/a.py", red); u.turnEnd();
  check("E27: after the reset the failure ages again and is told", u.sent.length === 1);
}
{
  // 실행 문턱 2회(decks/harness-history): 처음 본 실행과 5분 뒤 다시 본 실행이면 말한다 — 그 사이 좁은 검증만 돌았어도.
  const red = "FAILED tests/a.py::test_x - AssertionError\n1 failed";
  const t = harness([]);
  t.bash("pytest tests/a.py", red); t.advance(5); t.bash("pytest tests/a.py", red); t.turnEnd();
  check("E25b: two runs five minutes apart are told", t.sent.length === 1 && /failing for 5 minutes, across 2/.test(t.sent[0]));
}
{
  // 커버리지 문턱 문구(decks/harness-history): 15분 빨강이던 빠진 한 줄은 스스로 예외를 던지는 함수 뒤의 도달 불가 분기였다.
  // 계약: 커버리지 FAIL 이면 "도달 가능한가부터 — 아니면 지우고, 가능하면 그 층의 테스트에서 직접" 을, 다른 검사 FAIL 은 규칙 절 문구를 낸다.
  const cc = "==> check-x\n    FAIL: report.py: offered tools empty\n  FAIL Required test coverage of 100% not reached. Total coverage: 99.99%\n";
  const t = harness([]);
  t.bash("make check-changed", cc); t.advance(5); t.bash("make check-changed", cc); t.turnEnd();
  t.advance(1); t.bash("make check-changed", cc); t.turnEnd();
  const cov = t.sent.find((m) => m.includes("Required test coverage")) ?? "";
  const rule = t.sent.find((m) => m.includes("offered tools empty")) ?? "";
  check("E28c: a coverage FAIL gets the reachability wording — delete an unreachable branch, else call it from that layer's test",
    t.sent.length === 2 && /can be reached at all/.test(cov) && /delete the branch instead of adding tests/.test(cov)
    && /directly from a test of that layer/.test(cov) && !/rule section/.test(cov) && /rule section/.test(rule) && /the document wins/.test(rule));
}
{
  // 커버리지 문턱은 전수 실행만 다시 보인다(decks/harness-history): 첫 문턱 빨강 뒤 부분 실행 30여 회 동안 셈이 1 에 머물렀다.
  // 계약: 문턱 빨강을 본 뒤의 부분 검증(test-fast m=·단일 노드)도 못 지운 실행으로 세고, check-changed 초록은 지운다.
  const cc = "==> check-verify\n  FAIL Required test coverage of 100% not reached. Total coverage: 99.99%\n";
  const part = "1 passed in 2.1s\napp/agent/roles/runner.py   90   1   99%   212\n";
  { const t = harness([]);
    t.bash("make check-changed", cc); t.advance(5);
    // 2026-11-10 기대 변경: 커버리지 표 타깃이 test-fast 로 합쳐졌다 — 부분 실행은 `test-fast … m=` 이다(E28d·E28e).
    t.bash("make -C backend test-fast t=\"tests/agent/roles/test_runner.py::test_x\" m=\"app/agent/roles/runner.py\"", part); t.turnEnd();
    check("E28d: a partial run after a coverage FAIL ages it — told without a second check-changed",
      t.sent.length === 1 && /can be reached at all/.test(t.sent[0] ?? "")); }
  { const t = harness([]);
    t.bash("make check-changed", cc); t.advance(1); t.bash("make check-changed", "==> check-verify\n    PASS\n");
    t.advance(5); t.bash("make -C backend test-fast t=\"tests/a.py\" m=\"app/a.py\"", part); t.turnEnd();
    check("E28e: a green check-changed clears the coverage FAIL — later partial runs do not age it", t.sent.length === 0); }
}
{
  const cc = "==> check-backend-agent\n    FAIL: report.py: offered tools empty\ncheck-changed: 1 FAIL\n";
  const t = harness([]);
  for (let i = 0; i < 3; i++) { t.bash("make check-changed", cc); t.advance(5); }
  t.turnEnd();
  check("E28: the same check-changed FAIL line across three runs and ten minutes is told",
    t.sent.length === 1 && t.sent[0].includes("report.py: offered tools empty"));
  // 문구 두 갈래(decks/harness-history): 발화 넷 중 셋이 검사 FAIL 줄이었고, 한 세션은 검사의 "자기 클래스만 부른다 — `_` 를 붙여라"
  // 처방을 따라 요구 문서가 고정한 메서드를 개명했다. 계약: 검사 FAIL 줄이면 그 규칙 절을 열어 처방대로 고치되 문서가 이름을
  // 고정했으면 문서가 이긴다고(호출자를 배선, 개명·삭제 금지) 말한다 — 테스트 노드 문구(기대값·실패 메시지·diff)와 다르다.
  check("E28b: a check FAIL line gets the rule-section wording and 'the document wins', not the test wording",
    /rule section/.test(t.sent[0]) && /the document wins/.test(t.sent[0]) && /instead of renaming or deleting/.test(t.sent[0]) && !/recount the expected value/.test(t.sent[0]));
  t.bash("make check-changed", "check-changed: GREEN\n");
  for (let i = 0; i < 3; i++) { t.bash("make check-changed", cc); t.advance(5); }
  t.turnEnd();
  check("E29: a failure already told is not told again even after it cleared and returned", t.sent.length === 1);
}
{
  const t = harness([]);
  for (let i = 0; i < 4; i++) { t.bash("ls tests", "FAILED tests/a.py::test_x"); t.advance(5); }
  t.turnEnd();
  check("E30: a non-verification command never ages a failure", t.sent.length === 0);
}
{
  // clears() 를 좁힌다(decks/harness-history): 막힌 세션의 핵심 노드가 12분 동안 11회 빨갰는데, 같은 파일의 *다른* 노드만 고른 초록
  // 실행 둘이 시계를 되돌려 신호가 0회였다. 계약: 그 노드를 고른 실행·파일 전체·스위트 전체의 초록만 지운다. 5분 경계도 여기서 본다.
  const red = "FAILED tests/agent/test_report.py::test_flow - AssertionError\n1 failed";
  const t = harness([]);
  t.bash("make test-fast t=tests/agent/test_report.py::test_flow", red); t.advance(2);
  t.bash("make test-fast t=tests/agent/test_report.py::test_other", "1 passed");       // 같은 파일, 다른 노드 — 지우지 않는다
  t.bash("make test-fast t=tests/agent/test_report.py::test_flow", red); t.advance(2);
  t.bash("pytest tests/agent/test_report.py -k test_other", "1 passed");                // -k 로 좁힌 초록 — 지우지 않는다
  t.bash("make test-fast t=tests/agent/test_report.py::test_flow", red); t.turnEnd();
  check("E31: another node's green in the same file does not reset the age; at 4 minutes it is still young", t.sent.length === 0);
  t.advance(1); t.bash("make test-fast t=tests/agent/test_report.py::test_flow", red); t.turnEnd();
  check("E31b: at five minutes and four runs the failure is told", t.sent.length === 1 && /failing for 5 minutes, across 4/.test(t.sent[0]));
  check("E32: a green run that selects the node itself, the whole file, or the suite clears it; a prefix-sharing node does not",
    mod.clears("tests/agent/test_report.py::test_flow[1]", "make test-fast t=tests/agent/test_report.py::test_flow")
    && mod.clears("tests/agent/test_report.py::test_flow", "make test-fast t=tests/agent/test_report.py")
    && mod.clears("tests/agent/test_report.py::test_flow", "make -C backend test")
    && !mod.clears("tests/agent/test_report.py::test_flow", "make test-fast t=tests/agent/test_report.py::test_flow_other")
    && !mod.clears("tests/agent/test_report.py::test_flow", "make test-fast t=tests/agent/test_report.py::test_flow_other tests/agent/test_report.py"));
  check("E33: a check FAIL line is cleared only by check-changed",
    mod.clears("report.py: offered tools empty", "make check-changed") && !mod.clears("report.py: offered tools empty", "make test-fast t=tests/agent/test_report.py"));
}

{
  // 거른 출력·실패 종료는 빨강을 지우지 않는다(decks/harness-history): `| head -50` 로 자른 출력과 `make -v` 가 같은 노드의 33분 빨강을
  // "실패 줄이 안 보임"으로 세 번 지웠다. 지우는 실행은 성공 종료 + `N passed` 요약 + failed/errors 없음.
  const red = "FAILED tests/agent/test_report.py::test_flow - AssertionError\n1 failed, 3 passed";
  const t = harness([]);
  t.bash("make test-fast t=tests/agent/test_report.py", red); t.advance(3);
  t.bash("make test-fast t=tests/agent/test_report.py | head -50", "tests/agent/test_report.py::test_flow\n  File app/x.py, line 3");
  t.advance(3); t.bash("make test-fast t=tests/agent/test_report.py", red); t.turnEnd();
  check("E34: an output cut before its summary does not reset the age — the failure is told at six minutes", t.sent.length === 1);
  check("E34b: only a clean run qualifies to clear",
    mod.cleanRun("4 passed in 1.2s", false, "pytest tests/a.py") && !mod.cleanRun("4 passed", true, "pytest tests/a.py")
    && !mod.cleanRun("1 failed, 3 passed", false, "pytest tests/a.py") && !mod.cleanRun("collected 4 items", false, "pytest tests/a.py")
    && mod.cleanRun("==> check-backend-batch\n", false, "make check-changed") && !mod.cleanRun(RED, false, "make check-changed"));
}

{
  // 이 세션이 더한 테스트의 빨강은 이웃의 통과하는 테스트에서 다시 출발하라고 말한다(decks/harness-history — 자기 흐름 테스트를 새로 쓴
  // 셀이 알림 뒤에도 라이브러리 소스를 읽으며 막혔다). 원래 있던 테스트의 빨강은 일반 문구 그대로다.
  const red = "FAILED tests/agent/test_report.py::test_flow - AssertionError\n1 failed";
  const told = (origin) => {
    const t = harness([], () => origin);
    t.bash("make test-fast t=tests/agent/test_report.py", red); t.advance(5);
    t.bash("make test-fast t=tests/agent/test_report.py", red); t.turnEnd();
    return t.sent[0] ?? "";
  };
  check("E35: an added test's red says to restart from the nearest passing test and change only what the requirement changes",
    /one you added/.test(told("added")) && /nearest existing test/.test(told("added")) && /make check-changed/.test(told("added")));
  // 기대 추가: 지우지 말라는 말 — 첫 판에서 모델이 요구서가 시킨 테스트를 통째로 지웠다(decks/harness-history).
  check("E35c: the added-test advice says to keep the test and not delete or weaken it", /keep it/.test(told("added")) && /do not delete it/.test(told("added")));
  check("E35b: an existing test's red keeps the general wording", told("untouched") !== "" && !/one you added/.test(told("untouched")));
  // 2026-11-04(13차 판 에이전트 역할): 원래 있던 테스트를 이 세션이 고친 빨강 — HEAD 의 통과한 몸통에서 다시 출발하라고 한다.
  check("E35d: a changed existing test's red points at its passing HEAD body and adds only what the requirement adds",
    /passed at HEAD/.test(told("changed")) && told("changed").includes("git show HEAD:./backend/tests/agent/test_report.py") &&
    /scripted reply for each new model call/.test(told("changed")) && !/one you added/.test(told("changed")));
  check("E35e: outside a git repository a failure is untouched", mod.testOrigin("tests/a.py::test_x", "/") === "untouched");
  check("E36: outside a git repository nothing counts as added", mod.addedInSession("tests/a.py::test_x", "/") === false);
}

{
  // 라이브러리 안 들여다보기(decks/harness-history): 첫 판은 이 세션이 더하거나 고친 테스트의 빨강을 말한 뒤 그 빨강이 남은 채 설치 소스를
  // 읽을 때만 테스트마다 한 번 되짚었다. 기대 변경 — 빨강과 묶지 않고 횟수로 센다: 테스트를 지워 빨강을 없앤 셀이 다시 설치 소스로 돌아가
  // 막힘 판정까지 갔다. 계약: 설치 소스 읽기와 `python -c` 속성 캐기를 함께 세어 세 번째에, 그 뒤 열두 번마다 방법 둘을 말한다.
  const red = "FAILED tests/agent/test_report.py::test_flow - AssertionError\n1 failed";
  const lib = "cat backend/.venv/lib/python3.14/site-packages/deepagents/graph.py";
  const probe = "cd backend && .venv/bin/python -c \"from deepagents import x; print(dir(x))\"";
  const run = (origin) => {
    const t = harness([], () => origin);
    const before = t.bash(lib, "src");
    t.bash("make test-fast t=tests/agent/test_report.py", red); t.advance(5);
    t.bash("make test-fast t=tests/agent/test_report.py", red); t.turnEnd();
    return { t, before, second: t.bash(probe, "src"), third: t.bash(lib, "src"), fourth: t.bash(lib, "src") };
  };
  const added = run("added");
  check("E37: the third look inside a library gets the reminder, and it names both ways to assert at this project's own call",
    /\[library internals\]/.test(added.third) && /3 times/.test(added.third) && /what the double was offered/.test(added.third) &&
    /monkeypatch\.setattr/.test(added.third) && /recorded arguments/.test(added.third));
  check("E37b: the first two looks and the one after the reminder are untouched",
    added.before === "src" && added.second === "src" && added.fourth === "src");
  check("E37c: the reminder does not wait for a red test of this session's own", /\[library internals\]/.test(run("untouched").third));
  const quiet = harness([], () => "added");
  for (let i = 0; i < 3; i++) quiet.bash(lib, "src");
  const between = Array.from({ length: 11 }, () => quiet.bash(lib, "src"));
  check("E37d: after the first reminder it comes back every twelfth look, not in between",
    between.every((text) => text === "src") && /15 times/.test(quiet.bash(lib, "src")));
  check("E37e: a cache directory under node_modules, a project import and a plain python -c are not looks inside a library",
    !mod.readsLibrary("bash", "rm -rf node_modules/.vite && make typecheck") && !mod.readsLibrary("bash", ".venv/bin/python -c \"import app.main\"") &&
    !mod.readsLibrary("read", "backend/app/agent/roles/report.py") && mod.readsLibrary("read", "frontend/node_modules/i18next/index.d.ts") &&
    mod.readsLibrary("bash", "python -c \"import inspect, x; print(inspect.getsource(x))\""));
}

// 더한 테스트의 빨강 알림은 같은 파일의 가장 가까운 기존 테스트를 이름으로 짚는다 — 이름이 없으면 일반형.
{
  const named = mod.redAgeText("tests/a.py::test_x", 8, 14, "added", "test_y (tests/a.py:12)");
  const plain = mod.redAgeText("tests/a.py::test_x", 8, 14, "added", null);
  check("E38a: an added test's red-age notice names the nearest existing test", named.includes("`test_y (tests/a.py:12)`") && !named.includes("nearest existing test"));
  check("E38b: without a sibling it falls back to the general wording", plain.includes("nearest existing test") && plain.includes("keep it"));
  check("E38c: a file absent at HEAD gives no sibling", mod.nearestPassingTest("tests/nope_never.py::test_x", REPO) === null);
}

console.log(failures ? `\n${failures} FAILED` : "\nall green");
process.exit(failures ? 1 : 0);
