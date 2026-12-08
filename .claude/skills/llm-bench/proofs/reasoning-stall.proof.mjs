// reasoning-stall 확장 프루프(2026-12-05). 근거: 두 코더에서 같은 모양의 실패 — 추론 상한에 닿은 턴이 결론 없이 읽기 하나만 내고
// 끝나 다음 턴이 같은 물음을 다시 풀었다(쓰기 0 으로 끝난 셀: 11턴 중 8턴 상한 / 자기 테스트를 못 고친 셀: 같은 가설 8회 반복).
// 계약: 마지막 파일 편집 성공 이후 "긴 추론(1500 토큰 이상) + 편집 없음" 턴이 2번 쌓이면 턴 끝에 사용자 역할로 한 번 말하고,
// 그 뒤 3번마다 다시 말한다. 막지 않는다. 편집이 성공하면 다시 센다. 짧은 턴은 세지도 지우지도 않는다.
import { resolve, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..");
const { SANDBOX_DIR } = await import(pathToFileURL(REPO + "/.claude/hooks/lib/sandbox.ts").href);
const mod = await import(pathToFileURL(`${REPO}/${SANDBOX_DIR}/.omp/extensions/reasoning-stall/reasoning-stall.ts`).href);

let failures = 0;
const check = (name, cond) => { console.log(`${cond ? "PASS" : "FAIL"}  ${name}`); if (!cond) failures++; };

function harness() {
  const h = {}; const sent = [];
  mod.registerReasoningStall({ on: (e, f) => { h[e] = f; }, sendUserMessage: (t) => sent.push(t) });
  return {
    sent,
    result: (toolName, isError = false) => h.tool_result({ toolName, isError, content: [] }),
    call: (toolName, input = {}) => h.tool_call({ toolName, input }),
    turn: (reasoning) => h.turn_end({ message: { usage: { reasoningTokens: reasoning }, content: [] } }),
    raw: (message) => h.turn_end({ message }),
    request: (payload) => h.before_provider_request({ payload }),
    compact: () => h.session_compact({}),
  };
}

{
  const t = harness();
  t.result("read"); t.turn(2047);
  check("S1: one long no-edit turn says nothing", t.sent.length === 0);
  t.result("read"); t.turn(120);
  check("S2: a short turn neither counts nor tells", t.sent.length === 0);
  t.result("grep"); t.turn(2047);
  check("S3: the second long no-edit turn since the last edit is told once", t.sent.length === 1 && t.sent[0].includes("last 2"));
  check("S4: the text asks for one settling action", t.sent[0].includes("smallest edit") && t.sent[0].includes("one sentence"));
  t.turn(2047); t.turn(1600);
  check("S5: the next two long turns stay quiet", t.sent.length === 1);
  t.turn(2047);
  check("S6: the third long turn after a tell is told again", t.sent.length === 2 && t.sent[1].includes("last 5"));
}
{
  const t = harness();
  t.turn(2047);
  t.result("edit"); t.turn(2047);
  check("S7: a long turn that edited a file is not counted and starts the count again", t.sent.length === 0);
  t.turn(2047);
  check("S8: so the next long no-edit turn is the first again", t.sent.length === 0);
  t.result("write", true); t.turn(2047);
  check("S9: a failed edit does not count as a change", t.sent.length === 1);
}
{
  const t = harness();
  t.turn(1499); t.turn(1499); t.turn(900);
  check("S10: reasoning under the threshold never tells", t.sent.length === 0);
  const thinking = "x".repeat(1500 * 4);
  t.raw({ content: [{ type: "thinking", thinking }] }); t.raw({ content: [{ type: "thinking", thinking }] });
  check("S11: without reported usage the thinking length stands in", t.sent.length === 1);
  check("S12: a message with nothing in it is not long", mod.reasoningTokens(undefined) === 0 && mod.reasoningTokens({ content: "plain" }) === 0);
}

{
  // 2026-12-05: 알림 세 번을 받고도 매 턴 "이제 쓴다"로 시작해 읽기를 낸 세션(30턴, 쓰기 0) — 네 번째 긴 턴부터 읽기만 하는 호출을 막는다.
  const t = harness();
  t.turn(2047); t.turn(2047); t.turn(2047);
  check("S13: three long no-edit turns do not block reading yet", t.call("read", { path: "a.ts" }) === undefined);
  t.turn(2047);
  const r = t.call("read", { path: "a.ts" });
  check("S14: from the fourth, a read is returned unrun with the way out", r?.block === true && r.reason.includes("4 long") && r.reason.includes("Write the file"));
  check("S15: grep, glob and a shell reader are reads too", t.call("grep", { pattern: "x" })?.block === true && t.call("glob", {})?.block === true
    && t.call("bash", { command: "cd /p && sed -n '1,80p' src/a.ts; ls src" })?.block === true);
  check("S16: running something is not blocked", t.call("bash", { command: "make check-changed" }) === undefined
    && t.call("bash", { command: "cd /p && make -C frontend typecheck 2>&1 | tail -5" }) === undefined
    && t.call("bash", { command: "backend/.venv/bin/python -c 'print(1)'" }) === undefined);
  check("S17: writing is never blocked", t.call("write", { path: "a.ts", content: "" }) === undefined && t.call("edit", {}) === undefined);
  t.result("write"); 
  check("S18: one successful edit opens reading again", t.call("read", { path: "a.ts" }) === undefined);
}

{
  // 2026-12-06: 상한이 LONG_REASONING 보다 낮으면(1024) 잘린 턴이 1023 에서 멈춰 한 번도 "길다"가 되지 않았다 — 16턴 동안 침묵.
  // 같은 천장에서 두 번 잘리면 천장을 상한으로 보고, 잘린 턴은 추론/LONG_REASONING 만큼 쌓는다(1023 → 0.68).
  const t = harness();
  t.turn(300); t.turn(1023);
  check("S19: the first turn at a new ceiling is not yet a cut", t.sent.length === 0);
  t.turn(1023); t.turn(120); t.turn(1023);
  check("S20: two cuts at a low ceiling weigh less than two long turns", t.sent.length === 0);
  t.turn(1023);
  check("S21: the third cut at a low ceiling is told", t.sent.length === 1 && t.sent[0].includes("last 3"));
  t.turn(1023); t.turn(1022);
  check("S22: five cuts do not block reading yet", t.call("read", { path: "a.ts" }) === undefined);
  t.turn(1023);
  const r = t.call("read", { path: "a.ts" });
  check("S23: the sixth cut blocks reading", r?.block === true && r.reason.includes("6 long"));
  t.result("edit");
  check("S24: an edit clears the weight but the ceiling stays known", t.call("read", { path: "a.ts" }) === undefined);
  t.turn(1023);   // 편집을 낸 그 턴은 세지 않는다
  t.turn(1023); t.turn(1023); t.turn(1023);
  check("S25: after the edit, three cuts are told again from the start", t.sent.length === 2 && t.sent[1].includes("last 3"));
}
{
  // 상한 없이 길이가 들쭉날쭉한 짧은 추론은 천장이 아니다.
  const t = harness();
  for (const r of [200, 640, 410, 900, 880, 1200, 730, 1400, 1100, 1380]) t.turn(r);
  check("S26: varied short reasoning with no repeated ceiling never counts", t.sent.length === 0 && t.call("read", {}) === undefined);
}

{
  // 2026-12-08: 읽기가 네 번 막힌 세션이 매 턴 설계를 처음부터 다시 풀다 상한에서 잘려 쓰기 0 으로 끝났다 — 막는 동안에는 추론 없이 보낸다.
  const t = harness();
  const responses = { model: "m", input: [{ role: "user" }], max_output_tokens: 8192 };
  t.turn(2047); t.turn(2047); t.turn(2047);
  check("S27: before reading is blocked the request goes out unchanged", t.request(responses) === undefined);
  t.turn(2047);
  const q = t.request(responses);
  check("S28: while reading is blocked a Responses request is sent without reasoning", q?.reasoning?.effort === "none" && q.model === "m" && q.input === responses.input);
  check("S29: an existing reasoning object keeps its other fields", t.request({ ...responses, reasoning: { summary: "auto", effort: "high" } })?.reasoning?.summary === "auto");
  check("S30: a request of another shape is left alone", t.request({ model: "m", messages: [] }) === undefined && t.request(undefined) === undefined);
  t.turn(0);
  check("S31: a turn without reasoning does not lift it", t.request(responses)?.reasoning?.effort === "none");
  t.result("edit");
  check("S32: one successful edit brings reasoning back", t.request(responses) === undefined);
  // 읽기가 막힌 채 압축된 세션이 추론 없는 28턴 동안 막힌 읽기만 되풀이했다 — 압축 뒤의 읽기는 필요한 읽기다.
  t.turn(2047); // 편집이 난 턴 — 세지 않는다
  t.turn(2047); t.turn(2047); t.turn(2047); t.turn(2047);
  check("S33: blocked again after four more long turns", t.call("read", {})?.block === true && t.request(responses)?.reasoning?.effort === "none");
  t.compact();
  check("S34: a compaction opens reading and brings reasoning back", t.call("read", {}) === undefined && t.request(responses) === undefined);
  const told = t.sent.length;
  t.turn(2047);
  check("S35: and the count starts over", t.sent.length === told && t.call("read", {}) === undefined);
}

console.log(failures ? `\n${failures} FAILED` : "\nall green");
process.exit(failures ? 1 : 0);
