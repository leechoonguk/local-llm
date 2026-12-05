// checkpoint 확장 프루프(2026-10-26). 근거: 셀 시간의 39% 가 평균 75~81k 컨텍스트로 느려진 디코드, 36% 가 툴 출력
// 재프리필이었다(A3·shake 7셀 1,944턴 회귀). 계약 — 피험자가 todo 경계에서 쓴 인계 메모가 다음 압축의 요약이 되고(요약
// 호출 없음), 메모가 없으면 상한까지 압축을 미루다 omp 기본 경로에 넘긴다. 빈 메모·바뀐 파일 누락 메모는 거부한다.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..");
const { SANDBOX_DIR } = await import(pathToFileURL(REPO + "/.claude/hooks/lib/sandbox.ts").href);
const mod = await import(pathToFileURL(`${REPO}/${SANDBOX_DIR}/.omp/extensions/checkpoint/checkpoint.ts`).href);

// 2026-12-06: 방식 스위치(`CHECKPOINT_NOTE`)가 띄운 쪽 환경에 남아 있어도 기존 케이스는 기본 방식으로 돈다 — 메모 없는 방식은 C55~C60 이 직접 세운다.
delete process.env.CHECKPOINT_NOTE;

let failures = 0;
const check = (name, cond) => { console.log(`${cond ? "PASS" : "FAIL"}  ${name}`); if (!cond) failures++; };

process.chdir(mkdtempSync(join(tmpdir(), "checkpoint-proof-")));
const stub = (kind) => (...a) => ({ kind, a });
const Type = { Object: stub("object"), Array: stub("array"), String: stub("string"), Optional: (x) => x };
function harness() {
  const h = {}; let tool = null; const sent = [];
  mod.registerCheckpoint({ typebox: { Type }, registerTool: (t) => { tool = t; }, on: (e, f) => { h[e] = f; }, sendUserMessage: (m) => sent.push(m) });
  return {
    tool, sent,
    result: (toolName, input) => h.tool_result({ toolName, input, isError: false }),
    call: (toolName, input) => h.tool_call?.({ toolName, input }),
    turnEnd: (pct) => h.turn_end({}, { getContextUsage: () => ({ tokens: pct * 1310.72, contextWindow: 131072 }) }),
    compact: (pct) => h.session_before_compact({
      preparation: { firstKeptEntryId: "k1", tokensBefore: Math.round(pct * 1310.72) },
      branchEntries: [{ type: "message", message: { role: "user", content: [{ type: "text", text: "Add the SUMMARY role. It is not there yet." }] } }],
    }, { getContextUsage: () => ({ tokens: pct * 1310.72, contextWindow: 131072 }) }),
    note: (over = {}) => tool.execute("id", { done: ["model CHECK"], changed_files: ["backend/app/models/agent/prompt.py"], decisions: ["summarizer shares the planner Toolkit"], contracts: ["every route needs CurrentUserDep"], remaining: ["runner wiring"], next: "wire runner.py", red: [], ...over }),
  };
}

{
  const t = harness();
  // 2026-10-26 실셀: 툴 이름이 `checkpoint` 였을 때 OMP 가 내장 탐색 checkpoint 로 읽고 "MUST `rewind`" 를 주입해 세션이 캡까지 돌았다.
  check("C0: the tool is registered top-level under a name OMP does not own", t.tool?.name === "progress_note" && !["checkpoint", "rewind"].includes(t.tool.name) && t.tool.loadMode === "essential");
  t.result("edit", { path: "backend/app/models/agent/prompt.py#0D77" });
  check("C1: a note with no `next` is refused", (await t.note({ next: " " })).isError === true);
  t.result("write", { path: "backend/app/schemas/agent/prompt.py" });
  // 2026-10-29 계약 변경: 빠진 파일은 거절하지 않고 하네스가 채운다(도구 결과로 이미 안다) — 메모 거절 45% 가 재작성 턴이었다.
  const miss = await t.note({ changed_files: undefined, remaining: undefined, decisions: undefined });
  check("C2: a note that leaves out changed files and list fields is saved, with the files filled in", miss.isError === false);
  const ok = await t.note({ changed_files: ["backend/app/models/agent/prompt.py", "backend/app/schemas/agent/prompt.py"] });
  check("C3: a complete note is saved", ok.isError === false && /wire runner\.py/.test(ok.content[0].text));
  t.result("edit", { path: "backend/app/agent/roles/runner.py" });
  const r = t.compact(52);
  const s = r?.compaction?.summary ?? "";
  check("C4: with a fresh note the compaction is the note, no summary call", r?.compaction?.firstKeptEntryId === "k1" && r.compaction.tokensBefore > 0);
  check("C5: the summary keeps the task verbatim, the next step and the contracts",
    s.includes("Add the SUMMARY role. It is not there yet.") && s.includes("wire runner.py") && s.includes("every route needs CurrentUserDep"));
  check("C6: it lists every changed file, and those changed after the note", /schemas\/agent\/prompt\.py/.test(s) && /Changed after the checkpoint[\s\S]*roles\/runner\.py/.test(s));
  check("C7: the note is spent — the next compaction below the ceiling holds", t.compact(55)?.cancel === true);
}
{
  const t = harness();
  check("C8: no note at 60% -> compaction is held", t.compact(60)?.cancel === true);
  check("C9: no note past the ceiling -> omp's default compaction runs", t.compact(85) === undefined);
}
{
  const t = harness();
  t.result("edit", { path: "backend/app/x.py" });
  t.result("todo", { op: "done", task: "x" }); t.turnEnd(20);
  check("C10: a finished todo item at 20% is not nudged", t.sent.length === 0);
  t.result("todo", { op: "done", task: "y" }); t.turnEnd(45);
  check("C11: a finished todo item at 45% is nudged once", t.sent.length === 1 && /progress_note/.test(t.sent[0]));
  t.turnEnd(46);
  check("C12: no second nudge without another finished item", t.sent.length === 1);
}

{
  // 2026-10-26 실셀(probe): 피험자가 todo 를 한 번도 안 써서 권유가 0회, 압축은 85번 미뤄지기만 했다.
  const t = harness();
  t.result("edit", { path: "backend/app/x.py" });
  check("C13: a held compaction asks for a note on the next turn even without todo", t.compact(41)?.cancel === true && (t.turnEnd(41), t.sent.length === 1));
  t.compact(43); t.turnEnd(43);
  check("C14: holding a few points higher does not ask again", t.sent.length === 1);
  t.compact(52); t.turnEnd(52);
  check("C15: ten points further it asks once more", t.sent.length === 2);
}

{
  // v2 (2026-10-26 C 셀): 첫 쓰기 전 리셋이 같은 읽기를 되풀이하게 했고(files=0 메모 2장), 세션 권유 6회가 바닥나자 컨텍스트가 100k 로 돌아갔다.
  const t = harness();
  t.compact(45); t.result("todo", { op: "done", task: "read siblings" }); t.turnEnd(45);
  check("C16: in the reading phase (no write yet) nothing is nudged, compaction is only held", t.sent.length === 0 && t.compact(46)?.cancel === true);
  t.result("write", { path: "backend/app/y.py" });
  // 2026-12-05: 읽기 단계에서 미뤄 둔 압축은 첫 쓰기 자리에서 바로 메모를 청하지 않는다 — 첫 쓰기 때의 사용률에서 10점 더 차야 청한다.
  t.compact(47); t.turnEnd(47);
  check("C16b: the first write after a held reading phase is not asked for a note on the spot", t.sent.length === 0);
  t.compact(52); t.turnEnd(52);
  check("C16c: nor a few points later", t.sent.length === 0);
  for (const pct of [57, 67, 77, 79]) { t.compact(pct); t.turnEnd(pct); }
  check("C17: ignored nudges stop at three in a row", t.sent.length === 3);
  await t.note({ changed_files: ["backend/app/y.py"] });
  t.result("todo", { op: "done", task: "z" }); t.turnEnd(41);
  const whileFresh = t.sent.length;
  t.compact(52);                                     // 메모가 압축으로 쓰였다 — 이제 새 메모가 필요하다
  // 2026-10-30 기대 변경: 리셋 직후 첫 turn_end 가 기준 사용률을 잰다(여기 41%) — 이음매 권유는 그보다 NUDGE_GAIN(15점) 위에서다.
  t.result("todo", { op: "done", task: "w" }); t.turnEnd(41);
  const rightAfterReset = t.sent.length;
  t.result("todo", { op: "done", task: "v" }); t.turnEnd(57);
  check("C18: no nudge while the note is fresh; once it is spent the reset count lets the next seam nudge again",
    whileFresh === 3 && rightAfterReset === 3 && t.sent.length === 4);
}
{
  const t = harness();
  // 2026-11-01 기대 변경(제거): todo 에 메모 항목을 심던 장치를 걷어냈다 — 심은 항목을 거쳐 쓰인 메모가 363개 중 3개
  // (decks/harness-history). 케이스는 남기고 기대를 "무동작(입력 그대로)"으로 바꾼다. 권유(C10~C18·C21~C23)는 그대로다.
  const r = t.call("todo", { op: "init", list: [{ phase: "model", items: ["CHECK", "schema"] }, { phase: "tests", items: ["runner test", "Write a progress_note for this phase"] }] });
  check("C19: todo init is left untouched (no planted note item)", r === undefined);
  check("C19b: (no planting) the list is not rewritten, so no duplicate can be introduced", r?.input === undefined);
  const own = t.call("todo", { op: "init", list: [{ phase: "a", items: ["x", "Write a progress_note for this phase"] }, { phase: "b", items: ["y", "Write a progress_note for this phase"] }] });
  check("C19c: the model's own note items are not renamed", own === undefined);
  check("C20: append and other ops pass untouched",
    t.call("todo", { op: "append", list: [{ phase: "fix", items: ["a"] }] }) === undefined && t.call("todo", { op: "done", task: "a" }) === undefined);
  check("C19d: the top-level phase/items shape is not planted", t.call("todo", { op: "init", phase: "Read", items: ["a1", "a2"] }) === undefined
    && t.call("todo", { op: "append", phase: "Build", items: ["b1"] }) === undefined);
  check("C19e: appending to a phase is left alone", t.call("todo", { op: "append", phase: "Build", items: ["b2"] }) === undefined);
  check("C19f: a phaseless init is not planted", t.call("todo", { op: "init", items: ["i1", "i2"] }) === undefined);
  check("C19g: a phaseless append is left alone", t.call("todo", { op: "append", items: ["i3"] }) === undefined);
  // 모델이 스스로 만든 메모 항목을 메모 없이 끝냈다고 표시하면 여전히 바로 짚는다(권유는 유지).
  t.result("edit", { path: "backend/app/z.py" });
  t.result("todo", { op: "done", task: 'Write a progress_note after phase "model"' }); t.turnEnd(12);
  check("C21: marking a progress_note item done without a note is caught at once, whatever the usage", t.sent.length === 1 && /without writing the note/.test(t.sent[0]));
}

{
  // 2026-10-30(셀 32개 진단): 리셋이 4.4분 간격으로 317회 — 리셋 직후가 이미 22–30% 라 절대 35% 이음매가 곧바로 다시 권했다.
  const t = harness();
  t.turnEnd(28);                                       // 시작 직후 기준 28%
  t.result("write", { path: "backend/app/a.py" });
  t.result("todo", { op: "done", task: "a" }); t.turnEnd(38);
  check("C22: a seam only a few points above the post-reset baseline does not nudge", t.sent.length === 0);
  t.result("todo", { op: "done", task: "b" }); t.turnEnd(44);
  check("C23: a seam NUDGE_GAIN above the baseline nudges", t.sent.length === 1);
}
{
  // 리셋 요약은 마지막 검증 결과를 도구 기록에서 싣는다 — 압축 직후 "초록이었다"는 기억으로 마감을 주장한 세션이 있었다.
  const h = {}; let tool = null;
  mod.registerCheckpoint({ typebox: { Type }, registerTool: (x) => { tool = x; }, on: (e, f) => { h[e] = f; }, sendUserMessage: () => {} });
  h.tool_result({ toolName: "write", input: { path: "backend/app/a.py" }, isError: false });
  h.tool_result({ toolName: "bash", input: { command: "make check-changed" }, isError: true,
    content: [{ type: "text", text: "==> check-x\n    FAIL: a.py: bad\ncheck-changed: 1 FAIL\n" }] });
  await tool.execute("id", { done: ["a"], next: "fix a.py" });
  const sum = h.session_before_compact({ preparation: { firstKeptEntryId: "k", tokensBefore: 1 }, branchEntries: [] },
    { getContextUsage: () => ({ tokens: 50000, contextWindow: 131072 }) })?.compaction?.summary ?? "";
  check("C24: the reset summary carries the last check-changed verdict and its FAIL lines",
    /check-changed` was RED/.test(sum) && sum.includes("FAIL: a.py: bad"));
  check("C25: the verification block says what has not run", /has not run yet/.test(mod.verificationState(null, null, 3)));
}
{
  // 위치 줄(decks/harness-history): 커버리지 한 줄이 게이트 FAIL 원인이던 세션에서 요약은 문턱 줄만 싣고 check-changed 끝의 위치 줄
  // (`app/…py:211: <원문> — in fn()`)을 뺐다. 계약: 위치 줄·커버리지 문턱·실패 테스트 노드·검사 FAIL 줄·반복 안내가 요약에 실리고, 통과 줄은 안 실린다.
  const h = {}; let tool = null;
  mod.registerCheckpoint({ typebox: { Type }, registerTool: (x) => { tool = x; }, on: (e, f) => { h[e] = f; }, sendUserMessage: () => {} });
  h.tool_result({ toolName: "write", input: { path: "backend/app/a.py" }, isError: false });
  const out = [
    "check-changed: RED — checks: 1 FAIL in 1 check (40 checks green); backend test suite",
    "==> check-backend-agent", "    FAIL: report.py: offered tools empty",
    "tests/agent/test_a.py ....  [100%]", "1 failed, 220 passed",
    "check-changed: 1 FAIL in 1 check (40 checks green)",
    "  iterate on one module: make -C backend test-fast t=<the test file> m=app/agent/roles/runner.py (lists its unreached lines, no threshold).",
    "  FAILED tests/agent/roles/test_runner.py::test_flow - AssertionError",
    "  FAIL Required test coverage of 100% not reached. Total coverage: 99.99%",
    "  app/agent/roles/runner.py    120      1    99%   211",
    "  app/agent/roles/runner.py:211: raise AgentPromptMissingError(REPORT_MISSING_CODE) — in _report()",
  ].join("\n");
  h.tool_result({ toolName: "bash", input: { command: "make check-changed" }, isError: true, content: [{ type: "text", text: out }] });
  await tool.execute("id", { done: ["a"], next: "cover runner.py:211" });
  const sum = h.session_before_compact({ preparation: { firstKeptEntryId: "k", tokensBefore: 1 }, branchEntries: [] },
    { getContextUsage: () => ({ tokens: 50000, contextWindow: 131072 }) })?.compaction?.summary ?? "";
  const block = sum.slice(sum.indexOf("## Last verification"));
  check("C24b: the gate block keeps the uncovered location line, the coverage threshold, the failing node and the check FAIL",
    block.includes("app/agent/roles/runner.py:211: raise AgentPromptMissingError(REPORT_MISSING_CODE) — in _report()")
    && block.includes("Required test coverage of 100% not reached") && block.includes("FAILED tests/agent/roles/test_runner.py::test_flow")
    && block.includes("FAIL: report.py: offered tools empty") && block.includes("iterate on one module:") && !block.includes("220 passed"));
}

{
  // 2026-10-31(r7): 요약의 단위 검증 줄이 라우팅 래퍼째 150자에서 잘려 테스트 대상이 사라졌고(리셋 10회), 무엇이 빨간지 없었다.
  const wrapped = `set -o pipefail; cd backend && { out=$(make -C /x/sandbox/backend test-fast t="tests/agent/roles/test_runner.py -x" 2>&1); s=$?; printf '%s\\n' "$out" | tail -30; (exit $s); }`;
  check("C26: the unit verification is recorded as the make target the model meant",
    mod.intentOf(wrapped) === `make -C backend test-fast t="tests/agent/roles/test_runner.py -x"`);
  const lines = mod.failureLines("....F\nE       assert 'a' in 'b'\nFAILED tests/x.py::test_a - AssertionError\n1 failed, 3 passed");
  check("C27: a red unit run keeps the failing node and assertion, not the counts",
    lines.length === 2 && lines.includes("FAILED tests/x.py::test_a - AssertionError") && !lines.some((l) => l.includes("passed")));
  // 2026-10-31(r7): 리셋 0.5분 뒤 아무 일 없이 쓴 메모로 6분 뒤 다시 리셋해 그 사이 관찰을 잃었다.
  const h = {}; let tool = null;
  mod.registerCheckpoint({ typebox: { Type }, registerTool: (x) => { tool = x; }, on: (e, f) => { h[e] = f; }, sendUserMessage: () => {} });
  const ctx = { getContextUsage: () => ({ tokens: 50000, contextWindow: 131072 }) };
  const compact = () => h.session_before_compact({ preparation: { firstKeptEntryId: "k", tokensBefore: 1 }, branchEntries: [] }, ctx);
  h.tool_result({ toolName: "write", input: { path: "backend/app/a.py" }, isError: false });
  await tool.execute("id", { done: ["a"], next: "b" });
  check("C28a: a note after work is fresh — compaction uses it", !!compact()?.compaction);
  await tool.execute("id", { done: ["a"], next: "b" });
  check("C28b: a note written after a reset with no work since is not fresh — compaction waits", compact()?.cancel === true);
  h.tool_result({ toolName: "bash", input: { command: "make lint" }, isError: false, content: [] });
  await tool.execute("id", { done: ["a", "lint"], next: "c" });
  check("C28c: after a command the next note is fresh again", !!compact()?.compaction);
}

{
  // 2026-10-31(r8, 세션 14개): 요약의 done 이 메모마다 말을 바꾼 같은 항목의 합집합으로 불었다(마지막 요약 177항목).
  // 2026-10-31 기대 변경(r9: 모델이 마지막 메모에 지금까지 전부를 다시 적어 "앞 메모 8개" 상한이 0회 발화): 메모에는 새 항목만
  // 적고, 요약은 모든 메모의 항목을 줄 단위로 합쳐 최근 30개를 싣고 나머지는 개수로 말한다.
  const t = harness();
  for (let i = 0; i < 35; i++) { t.result("write", { path: `backend/app/m${i}.py` }); await t.note({ done: [`step ${i}`], changed_files: [] }); }
  t.result("edit", { path: "backend/app/x.py" });
  const s = t.compact(52)?.compaction?.summary ?? "";
  check("C29a: the newest done items are carried", /- step 34\n/.test(s) && /- step 5\n/.test(s));
  check("C29b: past the cap the oldest are counted, not shown", !/- step 4\n/.test(s) && /5 older done items omitted/.test(s));
  check("C29c: changed files appear once, in the tool-log section", (s.match(/backend\/app\/m5\.py/g) ?? []).length === 1);
}

{
  // 2026-10-31(r9 ledger, 메모 14개): 모델이 목록을 `- a\n- b` 문자열 하나로 넘겨 메모 하나가 항목 하나가 됐고, 요약이 앞 메모
  // 8개를 통째로 다시 실었다(Done 150줄). 계약: 줄마다 한 항목, 글머리표와 요약이 붙인 `(earlier note)` 표시는 떼고 중복을 지운다.
  const t = harness();
  t.result("write", { path: "backend/app/a.py" });
  await t.note({ done: "- read the skill\n- migration 15", changed_files: [] });
  t.result("write", { path: "backend/app/b.py" });
  await t.note({ done: "- read the skill\n- (earlier note) migration 15\n- migration 16", changed_files: [] });
  t.result("edit", { path: "backend/app/b.py" });
  const s = t.compact(52)?.compaction?.summary ?? "";
  const done = (s.split("### Done\n")[1] ?? "").split("\n###")[0];
  check("C30: a list passed as one string is split into items and repeats collapse",
    done.trim().split("\n").join("|") === "- read the skill|- migration 15|- migration 16");
}

{
  // 2026-11-01(diag13, 4세션): remaining 이 메모마다 통째로 갈려 앞 메모에만 적힌 스펙 항목(빠진 테스트 파일 등)이 리셋을 넘으며 사라졌다.
  // 계약: 앞 메모의 남은 항목 중 마지막 메모에 없고 done 에도 없는 것은 `(earlier note)` 를 달고 잇는다. 끝낸 것은 잇지 않는다.
  // 요약 끝줄은 요구 문서를 다시 읽으라고 말한다(다시 읽지 말라로만 끝나지 않는다).
  const t = harness();
  t.result("write", { path: "backend/app/a.py" });
  await t.note({ done: ["model"], remaining: ["tests/test_report.py", "flow test", "types mirror"], changed_files: [] });
  t.result("write", { path: "backend/app/b.py" });
  await t.note({ done: ["types mirror"], remaining: ["runner wiring"], changed_files: [] });
  t.result("edit", { path: "backend/app/b.py" });
  const s = t.compact(52)?.compaction?.summary ?? "";
  const rem = (s.split("### Remaining\n")[1] ?? "").split("\n###")[0].trim().split("\n");
  // 2026-11-01 기대 변경(되돌림, diag14): 잇기는 문구가 조금만 달라도 끝난 항목을 되살려 유령 항목이 22개까지 쌓였고 살린 산출물은
  // 0이었다. 요구 문서 재독 끝줄도 재독을 늘리지 못했다. 계약은 다시 "마지막 메모의 remaining 만, 끝줄은 범위 재독"이다.
  check("C31: only the last note's open items are shown — earlier notes are not carried",
    rem.join("|") === "- runner wiring");
  // 2026-11-01 기대 변경: 끝줄은 "값은 위 요구 문서에서" + 범위 재독(요구 문서가 요약에 원문으로 실린다 — C32).
  check("C31b: the summary ends with the ranged re-read line, not a document re-read", /Re-read other files only by the range you need/.test(s) && !/re-read the part of those documents/.test(s));
}

{
  // 2026-11-01(세션 10개): 첫 리셋 뒤 요구 문서의 값·범위("라우터 없음")가 사라져 형제 파일 값을 베끼거나 금지 산출물에 92분을 썼다.
  // 계약: 과제 원문이 가리키는 .md 는 원문째 싣고, .omp/ 아래 규칙·스킬과 없는 파일은 싣지 않는다.
  const { writeFileSync: wf, mkdirSync: md } = await import("node:fs");
  const d = mkdtempSync(join(tmpdir(), "reqdoc-"));
  md(join(d, ".omp", "skills", "x"), { recursive: true });
  wf(join(d, "spec.md"), "# Spec\n## Out of scope\n- no router");
  wf(join(d, ".omp", "skills", "x", "SKILL.md"), "skill body");
  const docs = mod.requirementDocs(`1. Read .omp/skills/x/SKILL.md\n2. Read \`${join(d, "spec.md")}\` and ./missing.md`, d);
  check("C32: the named requirement document is carried verbatim", docs.includes("## Out of scope\n- no router"));
  check("C32b: project rulebooks and missing files are not", !docs.includes("skill body") && !docs.includes("missing.md"));
}
{
  // 상한은 인용에만(decks/harness-history): 상한을 조금 넘는 스펙 하나가 "읽지 않음" 으로 빠져 리셋마다 원문·산출물 줄·이름 줄을 함께 잃었다.
  // 계약: 큰 문서도 전문으로 읽어 산출물·이름을 계산하고, 요약의 원문 인용만 상한 안에서 잘라 나머지를 읽을 경로를 한 줄로 남기며, hooklog 에 한 줄.
  const { writeFileSync: wf, readFileSync: rf } = await import("node:fs");
  const d = mkdtempSync(join(tmpdir(), "bigdoc-"));
  const filler = Array.from({ length: 400 }, (_, i) => `- rule ${i}: keep the ledger rows in the order the feed sends them, line padding padding.`);
  const spec = ["# Spec", "## Behaviour", ...filler,
    "## Names (fixed)", "- `TailOnlyService`, `tail_only_rows(offset)`",
    "## Deliverables", "| File | New/Modified |", "|---|---|", "| `backend/app/services/tail_only.py` | new |"].join("\n");
  wf(join(d, "spec.md"), spec);
  const logFile = join(d, "hook.log");
  const prevLog = process.env.STUCK_RESET_LOG; process.env.STUCK_RESET_LOG = logFile;
  const prev = process.cwd(); process.chdir(d);
  const task = "Do the task. Read `spec.md` first.";
  const files = mod.requirementDocFiles(task, d);
  check("C32c: a document over the quote cap is still read whole — deliverables and fixed names come from its tail",
    spec.length > 16000 && files.length === 1 && mod.deliverablePatterns(files[0].text).includes("backend/app/services/tail_only.py")
    && mod.fixedNames(files[0].text).includes("TailOnlyService"));
  const h = {}; let tool = null;
  mod.registerCheckpoint({ typebox: { Type }, registerTool: (x) => { tool = x; }, on: (e, f) => { h[e] = f; }, sendUserMessage: () => {} }, () => true);
  h.before_agent_start?.({ prompt: task });
  const scoped = h.tool_result({ toolName: "edit", input: { path: "backend/app/models/domain.py" }, isError: false, content: [{ type: "text", text: "ok" }] }, {});
  await tool.execute("id", { done: ["a"], next: "b" });
  const sum = h.session_before_compact({ preparation: { firstKeptEntryId: "k", tokensBefore: 1 },
    branchEntries: [{ type: "message", message: { role: "user", content: [{ type: "text", text: task }] } }] },
    { getContextUsage: () => ({ tokens: 50000, contextWindow: 131072 }) })?.compaction?.summary ?? "";
  process.chdir(prev);
  if (prevLog === undefined) delete process.env.STUCK_RESET_LOG; else process.env.STUCK_RESET_LOG = prevLog;
  const quoted = sum.slice(sum.indexOf("## Requirement documents"), sum.indexOf("## Your checkpoint"));
  check("C32d: the summary quotes the document only up to the cap and says where the rest is",
    quoted.includes("- rule 0:") && !quoted.includes("TailOnlyService") && quoted.length < 17000
    && /truncated: the first \d+ of \d+ characters of this document — read the rest of [^\n]*spec\.md by section/.test(quoted));
  // 기대 변경: 편집마다 붙던 `[scope]` 알림을 걷어냈다(decks/harness-history) — 범위 밖 편집의 결과는 원래 내용 그대로다.
  check("C32e: the deliverables line and the names line are computed from the whole document; the edit result is untouched",
    /not changed yet: backend\/app\/services\/tail_only\.py/.test(sum) && /defines yet: `TailOnlyService`, `tail_only_rows`/.test(sum)
    && scoped === undefined);
  check("C32f: going over the cap leaves one hooklog line", /requirement doc over the quote cap: [^\n]*spec\.md \d+ chars, quoted \d+/.test(rf(logFile, "utf-8")));
}

{
  // 산출물 대조(decks/harness-history): 범위 밖 제품 파일 편집이 열 판 중 일곱 판에서 신호 없이 납품됐다.
  // 계약: 요구 문서의 Deliverables 절 백틱 경로로 (a) 리셋 요약에 "아직 안 바뀐 산출물"·"산출물 밖 app/·src/ 변경" 두 줄,
  // (b) 산출물 밖의 HEAD 추적 app/ 파일을 처음 고칠 때 그 툴 결과에 한 줄. 문서나 절이 없으면 침묵.
  const { writeFileSync: wf } = await import("node:fs");
  const spec = [
    "# Spec", "## Deliverables", "", "Seven in all (see `reference/x.manifest.json`).", "",
    "| File | New/Modified |", "|---|---|",
    "| `backend/app/models/fleet/{__init__,lot}.py` | new |",
    "| `backend/alembic/versions/<n>_add_lot_table.py` | new |",
    "| `backend/app/core/scheduler.py` | modified — `BATCH_JOBS` |",
    "| `models/vehicle.py`, `tests/{api,services}/test_vehicle.py` | new |",
    "## Out of scope", "- `backend/app/routers/lot.py` (no router)",
  ].join("\n");
  const pats = mod.deliverablePatterns(spec);
  check("C33: deliverable paths come from the section's table — braces expanded, names and prose paths left out, other sections ignored",
    JSON.stringify(pats) === JSON.stringify(["backend/app/models/fleet/__init__.py", "backend/app/models/fleet/lot.py",
      "backend/alembic/versions/<n>_add_lot_table.py", "backend/app/core/scheduler.py", "models/vehicle.py", "tests/api/test_vehicle.py", "tests/services/test_vehicle.py"]));
  check("C33b: placeholders match one path segment and short paths match by tail",
    mod.matchesDeliverable("backend/alembic/versions/15_add_lot_table.py", pats) && mod.matchesDeliverable("backend/app/models/vehicle.py", pats)
    && !mod.matchesDeliverable("backend/app/models/fleet/domain.py", pats));
  check("C33c: a document without a Deliverables section yields nothing", mod.deliverablePatterns("# Spec\n## Files\n| `a/b.py` |").length === 0);
  const st = mod.deliverableState(pats, ["backend/app/models/fleet/lot.py", "backend/app/models/domain.py", "frontend/src/App.tsx", "backend/tests/x.py"]);
  check("C34: the summary lines name deliverables not changed yet and app/·src/ files changed outside them",
    /not changed yet: backend\/app\/models\/fleet\/__init__\.py, backend\/alembic/.test(st) && !/not changed yet:[^\n]*fleet\/lot\.py/.test(st)
    && /outside the deliverables: backend\/app\/models\/domain\.py, frontend\/src\/App\.tsx$/.test(st));
  check("C34b: no deliverables -> no section", mod.deliverableState([], ["backend/app/x.py"]) === "");

  const d = mkdtempSync(join(tmpdir(), "scope-"));
  wf(join(d, "spec.md"), spec);
  const prev = process.cwd(); process.chdir(d);
  const make = (taskText, tracked) => {
    const h = {}; let tool = null;
    mod.registerCheckpoint({ typebox: { Type }, registerTool: (x) => { tool = x; }, on: (e, f) => { h[e] = f; }, sendUserMessage: () => {} }, tracked);
    h.before_agent_start?.({ prompt: taskText });
    const edit = (path) => (h.tool_result({ toolName: "edit", input: { path }, isError: false, content: [{ type: "text", text: "ok" }] }, {})?.content ?? [{ text: "ok" }]).map((c) => c.text).join("");
    return { h, edit, tool: () => tool };
  };
  const tracked = (rel) => rel !== "backend/app/models/fleet/new_helper.py";
  const t = make("Do the task. Read `spec.md` first.", tracked);
  check("C35: editing a deliverable is silent", t.edit("backend/app/core/scheduler.py") === "ok");
  const n = t.edit("backend/app/models/domain.py");
  // 기대 변경: `[scope]` 알림 제거(decks/harness-history) — 범위 밖 기존 파일의 첫 편집도 조용하다. 범위 밖 변경은 리셋 요약 줄(C34)이 맡는다.
  check("C36: first edit of a tracked app/ file outside the deliverables is silent", n === "ok");
  check("C37: the same file again is silent", t.edit("backend/app/models/domain.py") === "ok");
  check("C38: a new (untracked) file and a file outside app/ are silent",
    t.edit("backend/app/models/fleet/new_helper.py") === "ok" && t.edit("backend/tests/test_x.py") === "ok");
  await t.tool().execute("id", { done: ["scheduler"], next: "lot model" });
  const sum = t.h.session_before_compact({ preparation: { firstKeptEntryId: "k", tokensBefore: 1 },
    branchEntries: [{ type: "message", message: { role: "user", content: [{ type: "text", text: "Do the task. Read `spec.md` first." }] } }] },
    { getContextUsage: () => ({ tokens: 50000, contextWindow: 131072 }) })?.compaction?.summary ?? "";
  check("C39: the reset summary carries the two deliverable lines",
    /## Deliverables vs\. changes/.test(sum) && /not changed yet: [^\n]*fleet\/lot\.py/.test(sum) && /outside the deliverables: [^\n]*models\/domain\.py/.test(sum));
  const q = make("Do the task. No document named.", () => true);
  check("C40: without a requirement document every edit is silent", q.edit("backend/app/models/domain.py") === "ok");
  wf(join(d, "plain.md"), "# Plain\n## Notes\n- `backend/app/core/scheduler.py`");
  const r = make("Read `plain.md`.", () => true);
  check("C41: a document without a Deliverables section is silent", r.edit("backend/app/models/domain.py") === "ok");
  process.chdir(prev);
}

{
  // 이름 대조(decks/harness-history): 정답을 놓친 세션들의 결함은 전부 문서가 고정한 이름·시그니처·타입이었고, 문서가 요약에 원문으로
  // 실려 있어도 형제 파일·자기 테스트·검사 처방이 이겼다(고정 메서드를 `_` 로 개명, 고정 인자 삭제). 계약: 이름을 고정하는 절의 백틱에서
  // 호출 꼴·CamelCase·밑줄 든 snake_case 를 뽑고, 트리가 정의·import·문자열로 쓰지 않는 이름만 리셋 요약에 한 줄로 싣는다.
  const spec = [
    "# Spec", "## Behaviour", "- `ignored_call(x)` is prose outside a fixed section",
    "## Names (fixed — the tests call these)",
    "| Where | Name |", "|---|---|",
    "| `app.models.vehicle` | `Vehicle` |",
    "| `app.repositories.vehicle.VehicleRepository` | `get(id) -> Vehicle \\| None`, `create(internal)` |",
    "| `app.agent.roles.prompt` | `summary_prompt(rules, tools, today)`, `async def sync_ledger() -> int`, `Feed(\"x\")` |",
    "| `app.services.vehicle` | module constant `PLATE_TAKEN_CODE = \"plate_taken\"`, query `plate`, `list_vehicles`·`count_vehicles`, `_private_helper` |",
    "## 역할 (fixed — do not invent)", "- the screen name is `Summarizer`; the tool is `library_get_title`; type `None`",
    "## Out of scope", "- `OutOfScopeThing`",
  ].join("\n");
  const names = mod.fixedNames(spec);
  check("C42: fixed names are the call forms (last dotted piece, def prefix stripped), CamelCase and underscored snake_case from fixed sections only",
    JSON.stringify(names) === JSON.stringify(["Vehicle", "VehicleRepository", "get", "create", "summary_prompt", "sync_ledger", "Feed",
      "list_vehicles", "count_vehicles", "Summarizer", "library_get_title"]));
  check("C42b: constants, bare lowercase words, module paths, private names, builtin types and other sections are left out",
    !names.some((n) => ["PLATE_TAKEN_CODE", "plate", "vehicle", "_private_helper", "None", "ignored_call", "OutOfScopeThing"].includes(n)));
  const { writeFileSync: wf, mkdirSync: md } = await import("node:fs");
  const d = mkdtempSync(join(tmpdir(), "names-"));
  md(join(d, "backend", "app", "x"), { recursive: true }); md(join(d, "frontend", "src"), { recursive: true });
  wf(join(d, "backend", "app", "x", "a.py"), "from langchain_core.tools import (\n    BaseTool,\n    Feed,\n)\n\nclass Vehicle:\n    plate: str = \"\"\n\n    def get(self, id):\n        return None\n\nVehicleRepository = Vehicle\nTOOL = StructuredTool(name=\"library_get_title\")\n");
  wf(join(d, "frontend", "src", "t.ts"), "import { x } from './y';\nexport interface Summarizer { a: 1 }\nconst count_vehicles = 1;\n");
  const known = mod.definedNames(d);
  check("C43: definitions, multi-line imports, string literals and TypeScript declarations count as known",
    ["Vehicle", "get", "VehicleRepository", "BaseTool", "Feed", "library_get_title", "Summarizer", "count_vehicles", "x", "plate"].every((n) => known.has(n)));
  const line = mod.namesState(names, known);
  check("C44: the summary line names only the fixed names nothing defines yet, in document order",
    /^## Names vs\. definitions/.test(line) && /nothing in the tree defines yet: `create`, `summary_prompt`, `sync_ledger`, `list_vehicles` — define them under exactly these names/.test(line)
    && !/Vehicle`/.test(line) && /does not override them/.test(line));
  check("C44b: all names defined -> no section; more than fifteen are counted",
    mod.namesState(["Vehicle", "get"], known) === "" && /\(\+5 more\)/.test(mod.namesState(Array.from({ length: 20 }, (_, i) => `missing_${i}`), known)));
}

{
  // 산출물 대조를 도구 로그에서 작업 트리(HEAD diff + 미추적)로(decks/harness-history): `make migrate-gen` 이 만든 리비전은 도구 로그 밖이라
  // 두 과제에서 리셋마다 "안 바뀜" 오탐이 났고, 지운 뒤 HEAD 와 같아진 테스트 파일은 도구 로그에 남아 산출물 누락이 두 리셋 동안
  // 보이지 않았다. 리비전 파일 이름은 번호만 맞춘다 — 슬러그는 migrate-gen 이 메시지에서 짓고 채점도 번호로 맞춘다.
  const { spawnSync } = await import("node:child_process");
  const { writeFileSync: wf, mkdirSync: md, rmSync } = await import("node:fs");
  const d = mkdtempSync(join(tmpdir(), "gitdeliv-"));
  const git = (...a) => spawnSync("git", ["-c", "user.name=p", "-c", "user.email=p@x", ...a], { cwd: d, encoding: "utf-8" });
  for (const sub of ["backend/app/core", "backend/app/models/fleet", "backend/alembic/versions"]) md(join(d, sub), { recursive: true });
  const spec = [
    "# Spec", "## Names (fixed)", "- `Lot`, `list_lots(offset)`, `LotService`",
    "## Deliverables", "| File | New/Modified |", "|---|---|",
    "| `backend/app/models/fleet/lot.py` | new |",
    "| `backend/alembic/versions/<n>_add_lot_table.py` | new |",
    "| `backend/alembic/versions/16_seed_lot_rows.py` | new |",
    "| `backend/app/core/scheduler.py` | modified |",
  ].join("\n");
  wf(join(d, "spec.md"), spec);
  wf(join(d, "backend", "app", "core", "scheduler.py"), "class Lot:\n    pass\n");
  wf(join(d, "backend", "app", "models", "domain.py"), "d = 1\n");
  git("init", "-q"); git("add", "-A"); git("commit", "-q", "-m", "base");
  const prev = process.cwd(); process.chdir(d);
  const h = {}; let tool = null;
  mod.registerCheckpoint({ typebox: { Type }, registerTool: (x) => { tool = x; }, on: (e, f) => { h[e] = f; }, sendUserMessage: () => {} });
  const task = "Do the task. Read `spec.md` first.";
  h.before_agent_start?.({ prompt: task });
  const edit = (path) => h.tool_result({ toolName: "edit", input: { path }, isError: false, content: [{ type: "text", text: "ok" }] }, {});
  const compact = () => h.session_before_compact({ preparation: { firstKeptEntryId: "k", tokensBefore: 1 },
    branchEntries: [{ type: "message", message: { role: "user", content: [{ type: "text", text: task }] } }] },
    { getContextUsage: () => ({ tokens: 50000, contextWindow: 131072 }) })?.compaction?.summary ?? "";
  edit("backend/app/models/fleet/lot.py");                                                   // 도구 로그에만 — 파일은 되돌려져 디스크에 없다
  wf(join(d, "backend", "alembic", "versions", "15_add_lot_table_auto_slug.py"), "");          // migrate-gen 이 만든 리비전 — 도구 사건 없음
  wf(join(d, "backend", "alembic", "versions", "16_seed_lot_rows_with_longer_slug.py"), "");  // 번호만 같은 리비전
  wf(join(d, "backend", "app", "models", "domain.py"), "d = 2\n");                             // 범위 밖 수정 — 도구 사건 없음
  await tool.execute("id", { done: ["lot"], next: "scheduler" });
  const s1 = compact();
  check("C45: deliverables are compared against the working tree — a reverted file is 'not changed yet', a generated revision is not",
    /## Deliverables vs\. changes \(requirement document, working tree\)/.test(s1) && /not changed yet: backend\/app\/models\/fleet\/lot\.py, backend\/app\/core\/scheduler\.py$/m.test(s1));
  check("C45b: a file changed on disk without a tool event shows among the changes outside the deliverables", /outside the deliverables: backend\/app\/models\/domain\.py$/m.test(s1));
  check("C45c: revision deliverables match by number, whatever slug the generator chose",
    mod.matchesDeliverable("backend/alembic/versions/16_seed_lot_rows_with_longer_slug.py", ["backend/alembic/versions/16_seed_lot_rows.py"])
    && !mod.matchesDeliverable("backend/alembic/versions/17_seed_lot_rows.py", ["backend/alembic/versions/16_seed_lot_rows.py"]));
  check("C46: the reset summary carries the names line for fixed names the tree does not define, and not for ones it does",
    /Names the requirement fixes that nothing in the tree defines yet: `list_lots`, `LotService`/.test(s1) && !/yet: [^\n]*`Lot`/.test(s1));
  wf(join(d, "backend", "app", "core", "scheduler.py"), "class Lot:\n    pass\n\n\ndef list_lots(offset):\n    return []\n\n\nLotService = Lot\n");
  h.tool_result({ toolName: "bash", input: { command: "make lint" }, isError: false, content: [] });
  await tool.execute("id", { done: ["names"], next: "tests" });
  const s2 = compact();
  check("C46b: once the names are defined the section disappears", !/Names vs\. definitions/.test(s2) && /## Deliverables vs\. changes/.test(s2));
  process.chdir(prev);
  rmSync(d, { recursive: true, force: true });
}

{
  // 2026-11-11 기대 추가(C47~C53): 리셋이 지운 형제 — 리셋 뒤 새 파일의 첫 write 는, 같은 층에서 리셋 전에 읽은 파일이 있고
  // 리셋 뒤로 그 층을 읽지 않았으면 한 번 붙잡힌다. r120~r140: 그렇게 쓴 파일은 층마다 뒤 이은 수정이 더 많았고(app 5.8회 대
  // 3.5회, tests 7.6회 대 3.7회), 원장 서비스를 손으로 짠 첫 write 6건이 전부 이 경우였다. 붙잡힌 write 의 생성은 중앙값 14초.
  const { mkdirSync, writeFileSync } = await import("node:fs");
  const SIB = "backend/app/services/library/ledger_title.py", NEW = "backend/app/services/fleet/ledger_parking_lot.py";
  const blocked = (r) => !!r && r.block === true;
  const BODY = Array.from({ length: 12 }, (_, i) => `x${i} = ${i}`).join("\n");
  const withBody = (h) => { const call = h.call; h.call = (name, input) => call(name, { content: BODY, ...input }); return h; };
  const t = withBody(harness());
  t.result("read", { path: `${SIB}:1-40` });
  t.result("read", { path: "backend/app/services/user.py" });
  t.result("read", { path: "backend/app/models/library/ledger_title.py" });
  check("C47: before any reset a new file is not held", !blocked(t.call("write", { path: NEW })));
  t.result("write", { path: "backend/app/models/fleet/ledger_parking_lot.py" });
  await t.note();
  t.compact(52);
  const held = t.call("write", { path: NEW });
  check("C48: after a reset the first new file in a layer read only before it is held, naming the closest sibling first",
    blocked(held) && new RegExp("read before the reset: `" + SIB.replace(/[.]/g, "\\.") + "`, `backend/app/services/user\\.py`").test(held.reason) && /held once/.test(held.reason));
  {
    const w = withBody(harness());
    w.result("read", { path: SIB }); w.result("edit", { path: "backend/app/x.py" }); w.compact(85);
    check("C48a: a package index or a file of a few lines is not held and does not spend the hold — the file after it is",
      !blocked(w.call("write", { path: "backend/app/services/fleet/__init__.py" })) &&
      !blocked(w.call("write", { path: "backend/app/services/fleet/tiny.py", content: "A = 1\n" })) && blocked(w.call("write", { path: NEW })));
  }
  check("C48b: the same write sent again goes through, and so does the next new file in that layer",
    !blocked(t.call("write", { path: NEW })) && !blocked(t.call("write", { path: "backend/app/services/fleet/ledger_parking_contract.py" })));
  check("C49: a layer where nothing was read before the reset is not held — nothing was lost there",
    !blocked(t.call("write", { path: "backend/app/batch/sync_fleet_ledger_parking_lot.py" })));
  check("C49b: files outside the layered trees and edits are not held",
    !blocked(t.call("write", { path: "backend/app/main2.py" })) && !blocked(t.call("edit", { path: "backend/app/models/fleet/x.py" })));
  t.result("read", { path: "backend/app/models/library/ledger_title.py" });
  check("C50: a layer read again after the reset is not held", !blocked(t.call("write", { path: "backend/app/models/fleet/ledger_parking_contract.py" })));
  {
    // 세션이 쓴 파일은 형제가 아니다 — 리셋 전에 읽은 것이 제 파일뿐이면 붙잡지 않는다. 이미 있는 파일을 덮는 write 도 아니다.
    const u = withBody(harness());
    u.result("write", { path: "backend/app/schemas/fleet/parking_lot.py" });
    u.result("read", { path: "backend/app/schemas/fleet/parking_lot.py" });
    u.result("read", { path: "backend/tests/services/test_user.py" });
    await u.note(); u.compact(52);
    check("C51: only the session's own file was read in that layer -> not held",
      !blocked(u.call("write", { path: "backend/app/schemas/fleet/parking_contract.py" })));
    mkdirSync("backend/tests/services", { recursive: true });
    writeFileSync("backend/tests/services/test_exists.py", "");
    check("C51b: overwriting a file that exists is not held; a new test file in the same layer is",
      !blocked(u.call("write", { path: "backend/tests/services/test_exists.py" })) && blocked(u.call("write", { path: "backend/tests/services/test_new.py" })));
  }
  {
    // 리셋 뒤에도 남는 구간의 읽기는 아직 보인다.
    const h = {}; let tool = null;
    mod.registerCheckpoint({ typebox: { Type }, registerTool: (x) => { tool = x; }, on: (e, f) => { h[e] = f; }, sendUserMessage: () => {} });
    h.tool_result({ toolName: "read", input: { path: SIB }, isError: false });
    h.tool_result({ toolName: "read", input: { path: "frontend/src/sections/library/TitleList.tsx" }, isError: false });
    h.tool_result({ toolName: "write", input: { path: "backend/app/models/fleet/a.py" }, isError: false });
    await tool.execute("id", { done: ["model"], next: "service" });
    h.session_before_compact({ preparation: { firstKeptEntryId: "k2", tokensBefore: 1 }, branchEntries: [
      { id: "k0", type: "message", message: { role: "user", content: [{ type: "text", text: "task" }] } },
      { id: "k1", type: "message", message: { role: "assistant", content: [{ type: "toolCall", name: "read", arguments: { path: "frontend/src/sections/library/TitleList.tsx" } }] } },
      { id: "k2", type: "message", message: { role: "assistant", content: [{ type: "toolCall", name: "read", arguments: { path: SIB } }] } },
    ] }, { getContextUsage: () => ({ tokens: 70000, contextWindow: 131072 }) });
    check("C52: a read inside the kept tail still counts — that layer is not held, the one read before the tail is",
      !blocked(h.tool_call({ toolName: "write", input: { path: NEW, content: BODY } })) &&
      blocked(h.tool_call({ toolName: "write", input: { path: "frontend/src/sections/fleet/LotList.tsx", content: BODY } })));
  }
  {
    const v = withBody(harness());
    v.result("read", { path: SIB });
    v.result("edit", { path: "backend/app/x.py" });
    check("C53: omp's default compaction (no note, past the ceiling) is a reset too",
      v.compact(85) === undefined && blocked(v.call("write", { path: NEW })));
  }
  {
    // 2026-11-11 기대 추가(C54): 이름 붙이는 형제는 파일명 뒷머리가 겹쳐도 앞선다. r120~r141 재생: 앞머리만 볼 때 뒤가 같은 형제
    // (`library_portal` ← `city_mobility_portal`, `user.service` ← `vehicle.service`)가 붙잡기 60건 중 3건에서 셋 밖으로 밀렸다.
    const lost = ["backend/app/schemas/library/ledger_title.py", "backend/app/schemas/library_portal.py", "backend/app/schemas/batch/schedule.py",
      "backend/app/schemas/library/title.py", "backend/app/schemas/library/holding.py", "backend/app/schemas/library/ledger_loan_stat.py"];
    const named = mod.lostSiblings("backend/app/schemas/city_mobility_portal.py", lost);
    const ts = mod.lostSiblings("frontend/src/lib/api/services/vehicle.service.ts",
      ["frontend/src/lib/api/services/user.service.ts", "frontend/src/lib/hooks/useUser.ts", "frontend/src/lib/api/endpoints.ts", "frontend/src/lib/queryKeys.ts"]);
    check("C54: a sibling whose name ends alike is named first; a shared start still ranks, ties go to the latest read",
      named.length === 3 && named[0] === "backend/app/schemas/library_portal.py" && ts[0] === "frontend/src/lib/api/services/user.service.ts" &&
      mod.lostSiblings("backend/app/services/fleet/ledger_parking_lot.py", ["backend/app/services/library/ledger_title.py", "backend/app/services/user.py"])[0] === "backend/app/services/library/ledger_title.py");
  }
}

{
  // 2026-12-06 기대 추가(C55~C60): 메모 없는 방식(`CHECKPOINT_NOTE=off`) — 대조 팔. 141세션에서 메모 턴이 벽시계의 4~8% 였고 메모는
  // 요약 17~19k 자 중 2.8~6.5k 자뿐(나머지는 하네스가 모델 없이 만든다), 첫 쓰기 전 보류가 컨텍스트를 54→80% 로 끌고 간 세션이
  // 있었는데, 메모가 리셋 뒤 다시 읽기를 줄이는지 견줄 대조가 한 번도 없었다. 계약: 권유 0, 보류 0(임계에서 바로 요약, omp 기본
  // 요약으로도 안 넘긴다), 요약은 하네스가 아는 절만, 스스로 쓴 메모는 싣는다, 리셋이 지운 형제 붙잡기는 그대로. 변수는 등록할 때
  // 한 번 읽으므로 하네스를 만들기 전에 세우고 뒤에 되돌린다. 미설정·다른 값은 기존 동작(C59).
  const prevMode = process.env.CHECKPOINT_NOTE;
  const withMode = (value) => {
    if (value === undefined) delete process.env.CHECKPOINT_NOTE; else process.env.CHECKPOINT_NOTE = value;
    try { return harness(); } finally { if (prevMode === undefined) delete process.env.CHECKPOINT_NOTE; else process.env.CHECKPOINT_NOTE = prevMode; }
  };
  const t = withMode("off");
  check("C55: note-free — the tool is still registered, so tool lists do not differ", t.tool?.name === "progress_note");
  // 2026-12-06 기대 변경: 읽기 단계의 리셋은 메모 없는 방식에서도 미룬다 — 첫 실세션이 읽는 도중 지워져 같은 읽기를 되풀이했다.
  check("C56a: note-free — in the reading phase a compaction is held below the ceiling, as in the note mode", t.compact(46)?.cancel === true && t.sent.length === 0);
  const early = t.compact(85);
  check("C56a2: note-free — past the ceiling it is supplied even before any write",
    early?.cancel !== true && typeof early?.compaction?.summary === "string" && early.compaction.firstKeptEntryId === "k1");
  t.turnEnd(30);
  t.result("write", { path: "backend/app/models/fleet/lot.py" });
  t.result("todo", { op: "done", task: "model" }); t.turnEnd(46);
  t.result("edit", { path: "backend/app/services/fleet/lot.py" });
  t.result("todo", { op: "done", task: "service" }); t.turnEnd(60);
  const mid = t.compact(60);
  t.result("todo", { op: "done", task: 'Write a progress_note after phase "model"' }); t.turnEnd(70);
  t.result("bash", { command: "make lint" });
  for (const pct of [75, 85, 95]) { t.result("todo", { op: "done", task: `t${pct}` }); t.turnEnd(pct); }
  const late = t.compact(85);
  check("C55b: note-free — no nudge across rising usage with writes, finished todo items and compactions", t.sent.length === 0);
  check("C56b: note-free — compactions at 60% and past the ceiling at 85% return a summary, never cancel or omp's default",
    mid?.cancel !== true && !!mid?.compaction?.summary && late !== undefined && late?.cancel !== true && !!late?.compaction?.summary);
  const s = late?.compaction?.summary ?? "";
  check("C57: note-free — the summary keeps the task verbatim, the changed-file list, the verification block and the closing instruction",
    s.includes("Add the SUMMARY role. It is not there yet.")
    && /## Files changed this session \(tool log\)\n- backend\/app\/models\/fleet\/lot\.py\n- backend\/app\/services\/fleet\/lot\.py/.test(s)
    && /## Last verification \(tool log\)/.test(s) && /make lint` passed/.test(s)
    && /Re-read other files only by the range you need; a rulebook only by section\.$/.test(s));
  check("C57b: note-free with no note — no checkpoint heading, no 'changed after the checkpoint', and nothing points at a checkpoint",
    !/Your checkpoint/.test(s) && !/Changed after the checkpoint/.test(s) && !/checkpoint/i.test(s) && /^The context was reset\. /.test(s)
    && !/Your checkpoint/.test(early.compaction.summary) && /- \(none\)/.test(early.compaction.summary));
  // 사용률을 못 읽을 때(0)도 요약을 낸다 — 기본 방식은 이 자리에서 omp 기본 요약으로 넘긴다.
  check("C56c: note-free — unknown usage still gets the summary", !!t.compact(0)?.compaction?.summary);
  await t.note({ next: "wire the lot router" });
  const own = t.compact(52)?.compaction?.summary ?? "";
  check("C58: note-free — a note the model wrote on its own is carried as before",
    /^The context was reset at a checkpoint you wrote\./.test(own) && /## Your checkpoint\n### Done\n- model CHECK/.test(own)
    && own.includes("wire the lot router") && own.includes("the documents win") && t.sent.length === 0);
  check("C58b: note-free — the own note stays in later summaries and still nothing is held", (() => {
    const again = t.compact(48);
    return again?.cancel !== true && /wire the lot router/.test(again?.compaction?.summary ?? "");
  })());
  {
    // 리셋이 지운 형제 붙잡기는 메모와 무관하다 — 메모 없는 리셋 뒤에도 같은 자리에서 한 번 붙잡는다.
    const SIB = "backend/app/services/library/ledger_title.py", NEW = "backend/app/services/fleet/ledger_parking_lot.py";
    const BODY = Array.from({ length: 12 }, (_, i) => `x${i} = ${i}`).join("\n");
    const w = withMode("off");
    w.result("read", { path: SIB });
    const before = w.call("write", { path: NEW, content: BODY });
    w.compact(85);                                     // 쓰기 결과가 아직 없다(읽기 단계) — 상한을 넘겨야 리셋된다
    const held = w.call("write", { path: NEW, content: BODY });
    check("C60: note-free — the blind-write hold after a reset works as before, once per layer",
      before === undefined && held?.block === true && held.reason.includes(SIB) && w.call("write", { path: NEW, content: BODY }) === undefined);
  }
  for (const value of [undefined, "on", "OFF", ""]) {
    const d = withMode(value);
    d.result("edit", { path: "backend/app/x.py" });
    const held = d.compact(41)?.cancel === true; d.turnEnd(41);
    check(`C59: CHECKPOINT_NOTE ${value === undefined ? "unset" : JSON.stringify(value)} — the note is asked for and waited for as before`,
      held && d.sent.length === 1 && /progress_note/.test(d.sent[0]) && d.compact(85) === undefined);
  }
  check("C59b: the variable is restored after the note-free cases", process.env.CHECKPOINT_NOTE === prevMode);
  if (process.env.PROOF_SHOW) console.log(`---- note-free summary ----\n${s}\n----`);
}

console.log(failures ? `\n${failures} FAILED` : "\nall green");
process.exit(failures ? 1 : 0);
