// verdict-route 확장 프루프(2026-12-05). 근거: 한 코더가 14셀에서 검사 소스(.omp/hooks/)를 192회 읽었고(다른 코더는 6회),
// 두 셀은 55회·24회를 읽으며 쓰기 0 으로 끝났다 — 판정을 검사 실행이 아니라 소스 읽기로 예측했다.
// 계약: 마지막 파일 편집 성공 이후 검사 소스를 3번 읽으면 턴 끝에 사용자 역할로 한 번 말하고, 그 뒤 6번마다 다시 말한다.
// 막지 않는다. 편집이 성공하면 다시 센다. 검사를 실행하는 호출은 세지 않는다.
import { resolve, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..");
const { SANDBOX_DIR } = await import(pathToFileURL(REPO + "/.claude/hooks/lib/sandbox.ts").href);
const mod = await import(pathToFileURL(`${REPO}/${SANDBOX_DIR}/.omp/extensions/verdict-route/verdict-route.ts`).href);

let failures = 0;
const check = (name, cond) => { console.log(`${cond ? "PASS" : "FAIL"}  ${name}`); if (!cond) failures++; };

function harness() {
  const h = {}; const sent = [];
  mod.registerVerdictRoute({ on: (e, f) => { h[e] = f; }, sendUserMessage: (t) => sent.push(t) });
  return {
    sent,
    result: (toolName, input, isError = false) => h.tool_result({ toolName, input, isError, content: [] }),
    end: () => h.turn_end(),
  };
}
const SRC = { path: ".omp/hooks/post/check-x.ts" };

{
  const t = harness();
  const r1 = t.result("read", SRC); t.result("read", { path: ".omp/hooks/lib/y.ts" }); t.end();
  check("V1: two check-source reads say nothing and never alter the result", t.sent.length === 0 && r1 === undefined);
  t.result("bash", { command: "sed -n '1,80p' .omp/hooks/post/check-x.ts" }); t.end();
  check("V2: the third read since the last edit is told once, at turn end", t.sent.length === 1);
  check("V3: the text names the count and the route that answers", t.sent[0].includes("3 times") && t.sent[0].includes("make check-changed"));
  t.end();
  check("V4: the same tell is not repeated on the next turn", t.sent.length === 1);
  for (let i = 0; i < 5; i++) t.result("read", SRC);
  t.end();
  check("V5: five more reads stay quiet", t.sent.length === 1);
  t.result("grep", { pattern: "executionLog", path: ".omp/hooks" }); t.end();
  check("V6: the sixth read after a tell is told again", t.sent.length === 2 && t.sent[1].includes("9 times"));
}
{
  const t = harness();
  t.result("read", SRC); t.result("read", SRC);
  t.result("write", { path: "backend/app/a.py", content: "x = 1\n" });
  t.result("read", SRC); t.result("read", SRC); t.end();
  check("V7: a successful edit starts the count again", t.sent.length === 0);
  t.result("edit", { input: "[a.py#AB12]" }, true);
  t.result("read", SRC); t.end();
  check("V8: a failed edit does not", t.sent.length === 1);
}
{
  const t = harness();
  for (const command of ["make check-changed", "make check-product-areas", "node .omp/hooks/post/check-x.ts", "ls .omp/hooks/post"]) t.result("bash", { command });
  for (const path of ["backend/app/main.py", ".omp/rules/product-areas.md", "frontend/src/lib/api/hooks/useBatch.ts"]) t.result("read", { path });
  t.end();
  check("V9: running a check, listing, and reading rules or app code are not counted", t.sent.length === 0);
  check("V10: a piped shell reader on a check source is counted", mod.readsCheckSource("bash", { command: "cd . && grep -n foo .omp/hooks/lib/y.ts | head" }));
}
{
  const t = harness();
  t.result("read", SRC); t.result("read", SRC); t.result("read", SRC);
  t.result("write", { path: "a.py", content: "" }); t.end();
  check("V11: an edit in the same turn withdraws the tell", t.sent.length === 0);
}

console.log(failures ? `\n${failures} FAILED` : "\nall green");
process.exit(failures ? 1 : 0);
