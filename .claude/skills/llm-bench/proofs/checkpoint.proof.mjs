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

let failures = 0;
const check = (name, cond) => { console.log(`${cond ? "PASS" : "FAIL"}  ${name}`); if (!cond) failures++; };

process.chdir(mkdtempSync(join(tmpdir(), "checkpoint-proof-")));
const stub = (kind) => (...a) => ({ kind, a });
const Type = { Object: stub("object"), Array: stub("array"), String: stub("string") };
function harness() {
  const h = {}; let tool = null; const sent = [];
  mod.registerCheckpoint({ typebox: { Type }, registerTool: (t) => { tool = t; }, on: (e, f) => { h[e] = f; }, sendUserMessage: (m) => sent.push(m) });
  return {
    tool, sent,
    result: (toolName, input) => h.tool_result({ toolName, input, isError: false }),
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
  const miss = await t.note();
  check("C2: a note that leaves out a changed file is refused and names it", miss.isError === true && /schemas\/agent\/prompt\.py/.test(miss.content[0].text));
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
  check("C13: a held compaction asks for a note on the next turn even without todo", t.compact(41)?.cancel === true && (t.turnEnd(41), t.sent.length === 1));
  t.compact(43); t.turnEnd(43);
  check("C14: holding a few points higher does not ask again", t.sent.length === 1);
  t.compact(52); t.turnEnd(52);
  check("C15: ten points further it asks once more", t.sent.length === 2);
}

console.log(failures ? `\n${failures} FAILED` : "\nall green");
process.exit(failures ? 1 : 0);
