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
  // 2026-10-30 기대 변경: 세는 단위가 "연속"에서 "마지막 성공 이후"로 바뀌었다 — 사이에 다른 실패가 끼어도 같은 호출은 쌓인다.
  check("R7: identical unsuccessful calls since the last success count even with other failures between", t.call("read", { path: "x" })?.block === true);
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

{
  // 2026-10-30(셀 32개 진단): 훅이 막은 호출은 tool_result 가 오지 않는다 — 같은 차단 호출 98회 동안 한 번도 발화하지 않았다.
  const h = {};
  mod.registerRepeatGuard({ on: (e, f) => { h[e] = f; } });
  const D = { command: "docker compose exec postgres psql -c 'UPDATE alembic_version'" };
  // 2026-10-31 기대 변경: 결과 없는 호출은 턴을 넘긴 뒤에야 실패로 센다(같은 턴의 병렬 호출은 아직 진행 중이다).
  const r1 = h.tool_call({ toolName: "bash", toolCallId: "b1", input: D }); h.turn_end();
  const r2 = h.tool_call({ toolName: "bash", toolCallId: "b2", input: D }); h.turn_end();
  const r3 = h.tool_call({ toolName: "bash", toolCallId: "b3", input: D });
  check("R11: calls a hook refused (no tool_result) are counted; the third is blocked", r1 === undefined && r2 === undefined && r3?.block === true);
  check("R12: the reason for a refused call says it was refused before running", /refused before it ran/.test(r3?.reason ?? ""));
  h.tool_result({ toolName: "read", toolCallId: "r1", input: { path: "Makefile" }, isError: false, content: [] });
  check("R13: any success clears the count", h.tool_call({ toolName: "bash", toolCallId: "b4", input: D }) === undefined);
}
{
  const h = {};
  mod.registerRepeatGuard({ on: (e, f) => { h[e] = f; } });
  for (const id of ["a1", "a2"]) {
    h.tool_call({ toolName: "bash", toolCallId: id, input: { command: "make check-changed" } });
    h.tool_result({ toolName: "bash", toolCallId: id, input: { command: "make check-changed" }, isError: true, content: [{ type: "text", text: "FAIL: x" }] });
  }
  check("R14: a call that ran and failed is counted once, not twice", h.tool_call({ toolName: "bash", toolCallId: "a3", input: { command: "make check-changed" } })?.block === true &&
    /FAIL: x/.test(mod.blockReason("bash", 2, "FAIL: x")));
}

{
  // 2026-10-31(r7): 한 배치의 같은 read 다섯 개 — 앞 둘이 성공했는데 셋이 막혔다. 진행 중인 호출은 실패가 아니다.
  const h = {};
  mod.registerRepeatGuard({ on: (e, f) => { h[e] = f; } });
  const R = { path: "a.py" };
  const calls = ["p1", "p2", "p3", "p4", "p5"].map((id) => h.tool_call({ toolName: "read", toolCallId: id, input: R }));
  check("R15: identical calls in one parallel batch all run", calls.every((r) => r === undefined));
  for (const id of ["p1", "p2", "p3", "p4", "p5"]) h.tool_result({ toolName: "read", toolCallId: id, input: R, isError: false, content: [] });
  h.turn_end();
  check("R16: a refused call that never got a result still counts after its turn ends",
    (h.tool_call({ toolName: "bash", toolCallId: "q1", input: { command: "x" } }), h.turn_end(),
     h.tool_call({ toolName: "bash", toolCallId: "q2", input: { command: "x" } }), h.turn_end(),
     h.tool_call({ toolName: "bash", toolCallId: "q3", input: { command: "x" } }))?.block === true);
}

{
  // 2026-10-31(r10): 같은 python -c 를 44턴 잇달아 보내 같은 출력(소요 시간 줄만 다름)을 받으며 11분을 썼다.
  // 계약: 직전 결과와 같은 호출이 같은 출력을 2턴 잇달아 받았으면 다음 같은 호출을 막는다. 사이에 다른 호출이 끝나면 다시 센다.
  const h = {};
  mod.registerRepeatGuard({ on: (e, f) => { h[e] = f; } });
  const P = { command: "python -c 'print(src)'" };
  const run = (id, wall) => { const r = h.tool_call({ toolName: "bash", toolCallId: id, input: P });
    if (!r) h.tool_result({ toolName: "bash", toolCallId: id, input: P, isError: false, content: [{ type: "text", text: `27: def f()\nWall time: ${wall} seconds` }] });
    h.turn_end(); return r; };
  check("R17: the first two identical successful calls run", run("s1", "1.17") === undefined && run("s2", "1.15") === undefined);
  const r = run("s3", "1.16");
  check("R18: the third identical call after two identical outputs is blocked, timings aside", r?.block === true && /same output 2 times/.test(r.reason));
  h.tool_call({ toolName: "read", toolCallId: "o1", input: { path: "b.py" } });
  h.tool_result({ toolName: "read", toolCallId: "o1", input: { path: "b.py" }, isError: false, content: [] }); h.turn_end();
  check("R19: another finished call in between clears it", run("s4", "1.2") === undefined);
  const T = { command: "make test" };
  const test = (id, text) => { const r = h.tool_call({ toolName: "bash", toolCallId: id, input: T });
    if (!r) h.tool_result({ toolName: "bash", toolCallId: id, input: T, isError: false, content: [{ type: "text", text }] }); h.turn_end(); return r; };
  test("t1", "1 failed"); test("t2", "2 failed");
  check("R20: a changed output is not a repeat", test("t3", "2 failed") === undefined);
  const B = { path: "c.py" };
  for (const id of ["m1", "m2", "m3"]) h.tool_call({ toolName: "read", toolCallId: id, input: B });
  for (const id of ["m1", "m2", "m3"]) h.tool_result({ toolName: "read", toolCallId: id, input: B, isError: false, content: [{ type: "text", text: "x" }] });
  h.turn_end();
  check("R21: identical calls of one parallel batch count once", h.tool_call({ toolName: "read", toolCallId: "m4", input: B }) === undefined);
}

{
  // 되읽기 알림(decks/harness-history): "unchanged since your read 151 calls ago" 의 숫자가 호출마다 늘어 같은 범위 read 12연속이 막히지 않았다.
  // 계약: 출력 비교는 "N calls ago" 의 N 을 빼고 본다.
  const h = {};
  mod.registerRepeatGuard({ on: (e, f) => { h[e] = f; } });
  const R = { path: "backend/app/x.py:195-220" };
  const read = (id, n) => { const r = h.tool_call({ toolName: "read", toolCallId: id, input: R });
    if (!r) h.tool_result({ toolName: "read", toolCallId: id, input: R, isError: false, content: [{ type: "text", text: `[backend/app/x.py: unchanged since your read ${n} calls ago — the content is above]` }] });
    h.turn_end(); return r; };
  read("d1", 151); read("d2", 152);
  check("R21b: a re-read notice whose call count grows is still the same output — the third is blocked", read("d3", 153)?.block === true);
}

{
  // 파이썬 logging 시각(decks/harness-history): `2026-11-05 20:59:29,221` 의 쉼표 밀리초가 남아 같은 bash 19연속이 막히지 않았다.
  // 계약: 출력 비교는 쉼표 밀리초 시각도 뺀다.
  const h = {};
  mod.registerRepeatGuard({ on: (e, f) => { h[e] = f; } });
  const B = { command: "python -c 'probe()'" };
  const run = (id, ms) => { const r = h.tool_call({ toolName: "bash", toolCallId: id, input: B });
    if (!r) h.tool_result({ toolName: "bash", toolCallId: id, input: B, isError: false, content: [{ type: "text", text: `2026-11-05 20:59:29,${ms} INFO sqlalchemy.engine.Engine INSERT INTO t\nCreated version 1` }] });
    h.turn_end(); return r; };
  run("p1", "221"); run("p2", "981");
  check("R21c: an output differing only in a comma-millisecond log time is the same output — the third is blocked", run("p3", "582")?.block === true);
}

{
  // 임의 식별자(decks/harness-history, r134 vehicle): 출력의 uuid4 와 객체 주소만 달라 같은 디버그 스크립트 19회(6·6·7연속)가 막히지 않았다.
  // 계약: 출력 비교는 uuid 와 0x 주소도 뺀다. 개수 같은 맨 숫자가 다르면 다른 출력이다.
  const h = {};
  mod.registerRepeatGuard({ on: (e, f) => { h[e] = f; } });
  const B = { command: "python -c 'probe()'" };
  const run = (id, text) => { const r = h.tool_call({ toolName: "bash", toolCallId: id, input: B });
    if (!r) h.tool_result({ toolName: "bash", toolCallId: id, input: B, isError: false, content: [{ type: "text", text }] });
    h.turn_end(); return r; };
  const out = (id, addr, n) => `Created row id: ${id}\nGot row: <app.models.x.X object at 0x${addr}>\n${n} passed`;
  run("u1", out("bcb2b555-d4b9-484d-ad8d-6d22545d6dd7", "10764bed0", 3)); run("u2", out("3ab4d217-772b-4695-ab0d-a5c0dea7ff9e", "107807ed0", 3));
  check("R21d: an output differing only in a uuid and an object address is the same output — the third is blocked", run("u3", out("f7854f9c-ecd3-4d72-8aa3-627cb7e4538b", "105627ed0", 3))?.block === true);
  const g = {};
  mod.registerRepeatGuard({ on: (e, f) => { g[e] = f; } });
  const count = (id, n) => { const r = g.tool_call({ toolName: "bash", toolCallId: id, input: B });
    if (!r) g.tool_result({ toolName: "bash", toolCallId: id, input: B, isError: false, content: [{ type: "text", text: out("bcb2b555-d4b9-484d-ad8d-6d22545d6dd7", "10764bed0", n) }] });
    g.turn_end(); return r; };
  count("n1", 3); count("n2", 4);
  check("R21e: an output whose count differs is a different output — the third runs", count("n3", 5) === undefined);
}

{
  // 막힌 호출만 되풀이하는 고리(decks/harness-history): 같은 호출 하나만 든 턴이 23·38번 막히며 리셋을 넘어 이어졌다.
  // 계약: 다른 호출이 끝나기 전에 같은 호출을 세 번째 막으면 턴 끝에 사용자 역할로 한 번 말한다. 같은 호출은 다시 말하지 않는다.
  const h = {}; const sent = [];
  mod.registerRepeatGuard({ on: (e, f) => { h[e] = f; }, sendUserMessage: (m) => sent.push(m) });
  const P = { command: "python -c 'probe()'" };
  h.tool_call({ toolName: "bash", toolCallId: "p1", input: P }); h.tool_result({ toolName: "bash", toolCallId: "p1", input: P, isError: true, content: [{ type: "text", text: "boom" }] }); h.turn_end();
  h.tool_call({ toolName: "bash", toolCallId: "p2", input: P }); h.tool_result({ toolName: "bash", toolCallId: "p2", input: P, isError: true, content: [{ type: "text", text: "boom" }] }); h.turn_end();
  for (const id of ["b1", "b2"]) { h.tool_call({ toolName: "bash", toolCallId: id, input: P }); h.turn_end(); }
  check("R22: two blocks are not told", sent.length === 0);
  h.tool_call({ toolName: "bash", toolCallId: "b3", input: P }); h.turn_end();
  check("R22b: the third block in a row is told once, at turn end, as a user message", sent.length === 1 && sent[0].includes("refused 3 times") && sent[0].includes("`bash`"));
  for (const id of ["b4", "b5", "b6"]) { h.tool_call({ toolName: "bash", toolCallId: id, input: P }); h.turn_end(); }
  check("R22c: the same call is not told again", sent.length === 1);
}

{
  // R22 의 모양에는 막은 호출의 결과가 없었다 — 실제로는 omp 가 막은 호출마다 오류 tool_result 를 내고, 그것이 차단 횟수를
  // 지워 고지가 0회였다(decks/harness-history: 같은 호출 35회 연속 차단, 7분). 계약: 막은 호출의 결과는 횟수를 지우지 않는다.
  const h = {}; const sent = [];
  mod.registerRepeatGuard({ on: (e, f) => { h[e] = f; }, sendUserMessage: (m) => sent.push(m) });
  const P = { command: "python -c 'probe()'" };
  for (const id of ["q1", "q2"]) { h.tool_call({ toolName: "bash", toolCallId: id, input: P }); h.tool_result({ toolName: "bash", toolCallId: id, input: P, isError: true, content: [{ type: "text", text: "boom" }] }); h.turn_end(); }
  for (const id of ["k1", "k2", "k3"]) {
    const r = h.tool_call({ toolName: "bash", toolCallId: id, input: P });
    h.tool_result({ toolName: "bash", toolCallId: id, input: P, isError: true, content: [{ type: "text", text: r?.reason ?? "" }] });
    h.turn_end();
  }
  check("R22d: blocked calls answered by error results still reach the third-block tell", sent.length === 1 && sent[0].includes("refused 3 times"));
  const R = { path: "Makefile" };
  h.tool_call({ toolName: "read", toolCallId: "ok1", input: R }); h.tool_result({ toolName: "read", toolCallId: "ok1", input: R, isError: false, content: [] });
  check("R22e: a call that ran still clears the count", h.tool_call({ toolName: "bash", toolCallId: "k4", input: P }) === undefined);
}

console.log(failures ? `\n${failures} FAILED` : "\nall green");
process.exit(failures ? 1 : 0);
