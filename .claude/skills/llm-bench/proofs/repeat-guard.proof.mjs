// repeat-guard 확장 프루프(2026-10-27, 하네스 루프 반복 4). 근거: 셀 16개(과제 5개)에서 같은 툴·같은 입력의 실패를 3회 이상
// 잇달아 보낸 구간이 나왔고, 최장은 content 없는 write 58회 연속·같은 edit 거부 41회 연속(16분)이었다.
// 계약: 같은 입력으로 2회 연달아 실패한 호출의 다음 같은 호출을 실행하지 않고 직전 오류와 함께 막는다. 성공·다른 입력은 다시 센다.
import { resolve, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..");
const { SANDBOX_DIR } = await import(pathToFileURL(REPO + "/.claude/hooks/lib/sandbox.ts").href);
const mod = await import(pathToFileURL(`${REPO}/${SANDBOX_DIR}/.omp/extensions/repeat-guard/repeat-guard.ts`).href);

let failures = 0;
const check = (name, cond) => { console.log(`${cond ? "PASS" : "FAIL"}  ${name}`); if (!cond) failures++; };

function harness() {
  const h = {};
  mod.registerRepeatGuard({ on: (e, f) => { h[e] = f; } });
  return {
    call: (toolName, input) => h.tool_call({ toolName, input }),
    fail: (toolName, input, text = "content is required for a.py.") => h.tool_result({ toolName, input, isError: true, content: [{ type: "text", text }] }),
    ok: (toolName, input) => h.tool_result({ toolName, input, isError: false, content: [] }),
  };
}
const W = { path: "a.py", i: "service" };

{
  const t = harness();
  check("R1: the first and second identical calls run", t.call("write", W) === undefined && (t.fail("write", W), t.call("write", W) === undefined));
  t.fail("write", W);
  const r = t.call("write", W);
  check("R2: the third identical call after two identical failures is blocked", r?.block === true);
  check("R3: the reason names the tool, the count and the last error, and asks for a changed call",
    r.reason.includes("`write`") && r.reason.includes("2 times") && r.reason.includes("content is required") && r.reason.includes("Change the call"));
  check("R4: a changed input is not blocked", t.call("write", { ...W, content: "x = 1\n" }) === undefined);
  check("R5: key order does not make two inputs differ", t.call("write", { i: "service", path: "a.py" })?.block === true);
}
{
  const t = harness();
  t.fail("bash", { command: "make test" }); t.ok("edit", { input: "[a.py#AB12]\nPUT 1.=1:\n+x" }); t.fail("bash", { command: "make test" });
  check("R6: a success in between resets the count (rerun after a fix)", t.call("bash", { command: "make test" }) === undefined);
}
{
  const t = harness();
  t.fail("read", { path: "x" }); t.fail("read", { path: "y" }); t.fail("read", { path: "x" });
  check("R7: only consecutive identical failures count", t.call("read", { path: "x" }) === undefined);
}
{
  const t = harness();
  t.fail("write", W); t.fail("write", W);
  check("R8: the same input on another tool is not blocked", t.call("edit", W) === undefined);
  check("R9: a long error is cut in the reason", mod.blockReason("edit", 2, "e".repeat(2000)).length < 1000);
}

{
  // 다른 확장(edit-headers)이 tool_call 에서 입력을 고치면 tool_result 는 고친 입력을 싣는다 — 키는 호출 id 로 원래 입력을 따른다.
  const h = {};
  mod.registerRepeatGuard({ on: (e, f) => { h[e] = f; } });
  const orig = { input: "[a.py#AB12]\nPUT 3,4:\n+x" }, fixed = { input: "[a.py#AB12]\nPUT 3.=4:\n+x" };
  for (const id of ["c1", "c2"]) {
    h.tool_call({ toolName: "edit", toolCallId: id, input: orig });
    h.tool_result({ toolName: "edit", toolCallId: id, input: fixed, isError: true, content: [{ type: "text", text: "anchor mismatch" }] });
  }
  check("R10: a call whose input another extension rewrote is still counted by its original input",
    h.tool_call({ toolName: "edit", toolCallId: "c3", input: orig })?.block === true);
}

console.log(failures ? `\n${failures} FAILED` : "\nall green");
process.exit(failures ? 1 : 0);
