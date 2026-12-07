// 화면 검사의 열 훑기 프루프(check-frontend-screens 의 checkColumnTable·checkServerSort). 근거(decks/harness-history): 목록 화면에
// 함수 매개변수 타입 `field: 'a' | 'b'` 가 열 객체 밖에 있자 두 훑기 고리가 뒤로 돌아가 검사가 멈추지 않았고, 채점 게이트가
// 900초에 끊겼다. 작업 중 check-changed 도 끝나지 않아 세션은 결과를 기다린다며 끝났다.
// 계약: 열 객체 밖의 표지가 있어도 두 검사가 끝나고, 열 객체 안의 판정은 그대로다.
import { spawnSync } from "node:child_process";
import { resolve, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..");
const { SANDBOX_DIR } = await import(pathToFileURL(REPO + "/.claude/hooks/lib/sandbox.ts").href);
const MOD = pathToFileURL(`${REPO}/${SANDBOX_DIR}/.omp/hooks/post/check-frontend-screens.ts`).href;

let failures = 0;
const check = (name, cond) => { console.log(`${cond ? "PASS" : "FAIL"}  ${name}`); if (!cond) failures++; };

// 열 객체 둘(하나는 sized 없이), 그 뒤에 객체 밖 표지 둘 — 타입 별칭과 함수 매개변수.
const SCREEN = `
const columns = [
  { ...sized('plate'), headerName: t('x.plate'), field: 'plate' },
  { headerName: t('x.note'), field: 'note', width: 120 },
];
type Edit = { field: 'plate' | 'note' };
function problemOf(field: 'plate' | 'note', value: string) { return value ? null : field; }
`;
// 고리가 멈추지 않으면 프루프도 멈추므로 자식 프로세스에서 시간 제한을 걸고 돈다.
const run = (fn) => spawnSync(process.execPath, ["--input-type=module", "-e",
  `const m = await import(${JSON.stringify(MOD)}); console.log(JSON.stringify(m.${fn}("frontend/src/sections/x/XList.tsx", ${JSON.stringify(SCREEN)})));`],
  { encoding: "utf-8", timeout: 20_000 });

const table = run("checkColumnTable");
check("S1 column scan finishes when a field marker sits outside any column object", table.status === 0 && table.signal === null);
const issues = table.status === 0 ? JSON.parse(table.stdout.trim().split("\n").at(-1)) : [];
check("S2 the column without sized(...) is still reported", issues.some((i) => /column 'note' is not spread from sized/.test(i)));
check("S3 the column spread from sized(...) is not reported", !issues.some((i) => /column 'plate' is not spread/.test(i)));
const sort = run("checkServerSort");
check("S4 server-sort scan finishes on the same screen", sort.status === 0 && sort.signal === null);

console.log(failures ? `\n${failures} FAILED` : "\nall green");
process.exit(failures ? 1 : 0);
