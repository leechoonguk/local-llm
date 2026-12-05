// 규칙 문서 절 단위 읽기 프루프(2026-10-25). 근거: 셀 세션의 첫 3분에 컨텍스트 21k → 73k, 읽기가 툴 출력의 83%,
// 1197줄 backend-agent.md 를 과제가 두세 절만 가리켰는데도 통째로 읽었다. RULES.md 문단만으로는 첫 읽기가 바뀌지 않았다(A2 셀).
import { resolve, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..");
const { SANDBOX_DIR } = await import(pathToFileURL(REPO + "/.claude/hooks/lib/sandbox.ts").href);
const SB = `${REPO}/${SANDBOX_DIR}`;
const mod = await import(pathToFileURL(SB + "/.omp/hooks/pre/strict-rule-sections.ts").href);

let failures = 0;
const check = (name, cond) => { console.log(`${cond ? "PASS" : "FAIL"}  ${name}`); if (!cond) failures++; };
const call = (toolName, input) => { let h; mod.default({ on: (_e, f) => { h = f; } }); return h({ toolName, input }); };
process.chdir(SB);
const blocked = (r) => !!r && r.block === true;

const whole = call("read", { path: `${SB}/.omp/rules/backend-agent.md` });
check("S1: a whole read of a long rulebook is blocked", blocked(whole));
check("S2: the block hands back the section index with ranges",
  /Adding A Role \(Agent Or Subagent\)/.test(whole?.reason ?? "") && /^\s+\d+-\d+\s+Tool Contract$/m.test(whole?.reason ?? ""));
check("S3: a ranged read passes", !blocked(call("read", { path: `${SB}/.omp/rules/backend-agent.md:1049-1073` })));
check("S4: a relative path and rule:// are the same rulebook",
  blocked(call("read", { path: ".omp/rules/backend-agent.md" })) && blocked(call("read", { path: "rule://backend-agent" })));
check("S5: rule:// with a range passes", !blocked(call("read", { path: "rule://backend-agent:166-258" })));
check("S6: cat of the whole rulebook is the same read", blocked(call("bash", { command: `cat ${SB}/.omp/rules/backend-agent.md` })));
check("S7: grep for its headings passes (that is how to find a section)",
  !blocked(call("bash", { command: "grep -n '^## ' .omp/rules/backend-agent.md" })));
check("S8: a short rulebook may be read whole", !blocked(call("read", { path: ".omp/rules/duplicate-blocks.md" })));
check("S9: an ordinary source file is untouched", !blocked(call("read", { path: "backend/app/main.py" })));
check("S10: a whole rulebook later in a `;` list is the same read",
  blocked(call("read", { path: `backend/app/main.py;${SB}/.omp/rules/backend-agent.md` })));
check("S11: a `;` list of ranged rulebook and source parts passes",
  !blocked(call("read", { path: `.omp/rules/backend-agent.md:166-258;backend/app/main.py` })));
// 2026-12-05: 하네스 자체를 다루는 문서는 .omp/maintainer/ 로 옮겼다(규칙 목록에 실리지 않는다) — 읽는 방식은 규칙 문서와 같다.
const maintainer = call("read", { path: ".omp/maintainer/omp-hooks.md" });
check("S12: a whole read of a long maintainer document is blocked and the index names its own directory",
  blocked(maintainer) && /\.omp\/maintainer\/omp-hooks\.md:\d+-\d+/.test(maintainer?.reason ?? "") && !/\.omp\/rules\/omp-hooks/.test(maintainer?.reason ?? ""));
check("S13: a ranged maintainer read and a short maintainer document pass",
  !blocked(call("read", { path: ".omp/maintainer/omp-hooks.md:1-40" })) && !blocked(call("read", { path: ".omp/maintainer/root-makefile.md" })));
check("S14: cat of a long maintainer document is the same read; rule:// does not reach that directory",
  blocked(call("bash", { command: "cat .omp/maintainer/omp-hooks.md" })) && !blocked(call("read", { path: "rule://omp-hooks" })));

console.log(failures ? `\n${failures} FAILED` : "\nall green");
process.exit(failures ? 1 : 0);
