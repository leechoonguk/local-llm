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

function harness(outputs) {
  const h = {};
  let now = 0, runs = 0;
  mod.registerEarlyChecks({ on: (e, f) => { h[e] = f; } }, async () => outputs[runs++] ?? "", () => now);
  // 핸들러가 undefined 를 돌려주면 결과는 원래 내용 그대로다.
  const result = (ev) => { const r = h.tool_result(ev); return (r?.content ?? ev.content).map((c) => c.text).join(""); };
  return {
    advance: (m) => { now += m * MIN; },
    edit: (isError = false, path = "") => result({ toolName: "edit", input: path ? { path } : {}, isError, content: [{ type: "text", text: "ok" }] }),
    read: () => result({ toolName: "read", input: {}, isError: false, content: [{ type: "text", text: "body" }] }),
    bash: (command, out) => result({ toolName: "bash", input: { command }, isError: false, content: [{ type: "text", text: out }] }),
    note: () => result({ toolName: "progress_note", input: {}, isError: false, content: [{ type: "text", text: "saved" }] }),
    runs: () => runs,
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

console.log(failures ? `\n${failures} FAILED` : "\nall green");
process.exit(failures ? 1 : 0);
