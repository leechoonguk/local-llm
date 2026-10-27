// edit-headers 확장 프루프(2026-10-27, 하네스 루프 반복 3). 근거: 10셀 `edit` 981회 중 180회가 "payload line has no preceding
// hunk header" 로 거부됐고 그중 111회가 쉼표 범위였다(6과제). 한 셀은 같은 거부를 14회 연속 되풀이했다.
// 반복 5 보강: 헤더 끝 `\` 46건·`PUT N+1:` 22건(전 과제) — 앞 것은 본문 줄마다 붙어 있어 그 헤더의 본문에서 하나씩 떼고,
// 뒤 것은 "N 행 다음" 삽입 `PUT >N:` 으로.
// 계약: 헤더 줄의 쉼표 범위와 `CUT N:M` 만 `N.=M` 으로 바꾸고, 본문·역범위·다른 모양·다른 툴은 그대로 둔다.
import { resolve, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..");
const { SANDBOX_DIR } = await import(pathToFileURL(REPO + "/.claude/hooks/lib/sandbox.ts").href);
const mod = await import(pathToFileURL(`${REPO}/${SANDBOX_DIR}/.omp/extensions/edit-headers/edit-headers.ts`).href);

let failures = 0;
const check = (name, cond) => { console.log(`${cond ? "PASS" : "FAIL"}  ${name}`); if (!cond) failures++; };
const n = (s) => mod.normalizeHeaders(s).text;
const H = "[app/x.py#AB12]\n";

check("E1: `PUT N,M:` becomes `PUT N.=M:`", n(`${H}PUT 66,78:\n+x`) === `${H}PUT 66.=78:\n+x`);
check("E2: a trailing separator+number after the comma range is dropped", n(`${H}PUT 66,78.=66:\n+`) === `${H}PUT 66.=78:\n+`);
check("E3: `CUT N,M` and `CUT N, M @reg` keep the register", n(`${H}CUT 66,78`) === `${H}CUT 66.=78` && n(`${H}CUT 3, 9 @dups`) === `${H}CUT 3.=9 @dups`);
check("E4: `CUT N:M` becomes a range; `PUT N:` (body header) is untouched", n(`${H}CUT 4:7`) === `${H}CUT 4.=7` && n(`${H}PUT 4:\n+y`) === `${H}PUT 4:\n+y`);
check("E5: body rows are never rewritten", n(`${H}PUT 1.=1:\n+PUT 2,3:`) === `${H}PUT 1.=1:\n+PUT 2,3:`);
check("E6: a reversed range is left for OMP's diagnosis", n(`${H}PUT 9,3:\n+z`) === `${H}PUT 9,3:\n+z`);
check("E7: valid headers pass through with fixed=0", mod.normalizeHeaders(`${H}PUT 5.=7:\n+a\nPUT >9:\n+b\nCUT 2-3`).fixed === 0);
check("E8: every header in a multi-section input is fixed", mod.normalizeHeaders(`${H}PUT 1,2:\n+a\n[app/y.py#CD34]\nCUT 5,6`).fixed === 2);

check("E11: a third number that is neither endpoint is not guessed; a dangling separator is dropped", n(`${H}PUT 66,78-80:\n+x`) === `${H}PUT 66,78-80:\n+x` && n(`${H}PUT 65,69.:\n+x`) === `${H}PUT 65.=69:\n+x`);
check("E12: indented headers and CRLF lines are fixed like OMP reads them",
  n(`${H}  PUT 1,2:\r\n+a`) === `${H}  PUT 1.=2:\r\n+a` && n(`${H}CUT 3,4\r`) === `${H}CUT 3.=4\r` && n(`${H}CUT 5:6\r`) === `${H}CUT 5.=6\r`);

check("E13: `PUT N+1:` and `PUT N+:` mean after line N — they become `PUT >N:`", n(`${H}PUT 305+1:\n+a`) === `${H}PUT >305:\n+a` && n(`${H}PUT 42+:\n+b`) === `${H}PUT >42:\n+b`);
check("E14: a trailing `\\` on a header is dropped, and one trailing `\\` on each of its body rows",
  n(`${H}PUT 63*:\\\n+def f():\\\n+    return 1\\\n+`) === `${H}PUT 63*:\n+def f():\n+    return 1\n+`);
check("E15: body rows of a header without the trailing `\\` keep their backslashes", n(`${H}PUT 2.=2:\n+x = a + \\\n+    b`) === `${H}PUT 2.=2:\n+x = a + \\\n+    b`);
check("E16: stripping stops at the next header or section", n(`${H}PUT 1*:\\\n+a\\\nPUT 9.=9:\n+b\\`) === `${H}PUT 1*:\n+a\nPUT 9.=9:\n+b\\`);
check("E17: a genuine continuation under a `\\` header keeps one backslash", n(`${H}PUT 4*:\\\n+x = a + \\\\\n+    b\\`) === `${H}PUT 4*:\n+x = a + \\\n+    b`);

check("E18: one genuine continuation under a stray `\\` header keeps its backslash", n(`${H}PUT 5.=6:\\\n+cmd \\\n+  --x`) === `${H}PUT 5.=6:\n+cmd \\\n+  --x`);
check("E19: every row but the last ending in `\\` (3+ rows) is the model's pattern and is stripped", n(`${H}PUT 1*:\\\n+a\\\n+b\\\n+`) === `${H}PUT 1*:\n+a\n+b\n+`);
check("E20: `PUT N+1 @reg` (paste) becomes `PUT >N @reg`", n(`${H}PUT 7+1 @fn`) === `${H}PUT >7 @fn`);

// 확장 진입점: edit 툴 입력만 바꾸고, 바꿀 것이 없으면 입력을 돌려주지 않는다.
let handler = null;
mod.registerEditHeaders({ on: (e, f) => { if (e === "tool_call") handler = f; } });
const out = handler({ toolName: "edit", input: { input: `${H}PUT 2,4:\n+q`, i: "intent" } });
check("E9: the edit input is rewritten and other fields are kept", out?.input?.input === `${H}PUT 2.=4:\n+q` && out.input.i === "intent");
check("E10: valid edits and other tools are not touched",
  handler({ toolName: "edit", input: { input: `${H}PUT 2.=4:\n+q` } }) === undefined &&
  handler({ toolName: "bash", input: { command: "sed -n 66,78p f" } }) === undefined);

console.log(failures ? `\n${failures} FAILED` : "\nall green");
process.exit(failures ? 1 : 0);
