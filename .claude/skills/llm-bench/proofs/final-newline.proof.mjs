// final-newline 확장의 경계: write 의 내용 끝에 줄바꿈이 없을 때만, 내용은 그대로 두고 줄바꿈 하나를 붙인다.
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..");
const { SANDBOX_DIR } = await import(pathToFileURL(REPO + "/.claude/hooks/lib/sandbox.ts").href);
const mod = await import(pathToFileURL(`${REPO}/${SANDBOX_DIR}/.omp/extensions/final-newline/final-newline.ts`).href);

let failures = 0;
const check = (name, cond) => { console.log(`${cond ? "PASS" : "FAIL"}  ${name}`); if (!cond) failures++; };

const h = {};
mod.registerFinalNewline({ on: (e, f) => { h[e] = f; } });
const call = (toolName, input) => h.tool_call({ toolName, input });

const r = call("write", { path: "a.py", content: "x = 1" });
check("F1: a write without a final newline gets exactly one", r?.input?.content === "x = 1\n");
check("F2: the other fields pass through unchanged", r?.input?.path === "a.py" && Object.keys(r.input).length === 2);
check("F3: the revision never blocks", r?.block === undefined);
check("F4: content that already ends in a newline is left alone", call("write", { path: "a.py", content: "x = 1\n" }) === undefined);
check("F5: empty content is left alone", call("write", { path: "a.py", content: "" }) === undefined);
check("F6: a partial edit is not touched", call("edit", { path: "a.py", content: "x" }) === undefined);
check("F7: reads and shell calls are not touched", call("read", { path: "a.py" }) === undefined && call("bash", { command: "ls" }) === undefined);
check("F8: a malformed input does not throw", call("write", null) === undefined && call("write", { content: 3 }) === undefined);
check("F9: a carriage-return ending still gets a newline", call("write", { path: "a", content: "x\r" })?.input?.content === "x\r\n");

console.log(failures ? `\n${failures} FAILED` : "\nall green");
process.exit(failures ? 1 : 0);
