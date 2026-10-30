// check-changed 끝 요약 프루프(2026-10-30, 하네스 루프). 근거: 빨간 검사 실행의 절반은 도구 결과 가운데 생략으로
// FAIL 줄이 보이지 않았고, 한 세션은 실패한 테스트 하나를 "커버리지 99%" 로만 보고 50분을 커버리지 탓으로 썼다.
// 계약: 빨간 단계의 출력에서 판정을 가르는 줄(실패 테스트·커버리지 문턱 미달·빠진 줄·타입·린트 오류)만 고르고,
// 통과 줄·진행 점·문턱 달성 줄은 고르지 않는다. 초록 검사는 접고 FAIL 은 끝에 센다.
import { resolve, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..");
const { SANDBOX_DIR } = await import(pathToFileURL(REPO + "/.claude/hooks/lib/sandbox.ts").href);
const { diagnosticLines, compactChecks } = await import(pathToFileURL(`${REPO}/${SANDBOX_DIR}/.omp/hooks/lib/hook-changed-checks.ts`).href);

let failures = 0;
const check = (name, cond) => { console.log(`${cond ? "PASS" : "FAIL"}  ${name}`); if (!cond) failures++; };

const SUITE = [
  "........................................................................ [ 43%]",
  "ERROR: Coverage failure: total of 99 is less than fail-under=100",
  "Name                         Stmts   Miss  Cover   Missing",
  "app/services/fleet/lot.py       40      2    95%   31-32",
  "TOTAL                        10095      2    99%",
  "=========================== short test summary info ============================",
  "FAILED tests/core/test_x.py::test_execute[search-a] - AssertionError: 502",
  "Required test coverage of 100% not reached. Total coverage: 99.98%",
  "1 failed, 812 passed in 22.80s",
].join("\n");
const d = diagnosticLines(SUITE);
check("D1: the failing test, the coverage verdict and the uncovered file row are picked",
  d.includes("FAILED tests/core/test_x.py::test_execute[search-a] - AssertionError: 502") &&
  d.includes("ERROR: Coverage failure: total of 99 is less than fail-under=100") &&
  d.some((l) => l.startsWith("app/services/fleet/lot.py")) &&
  d.some((l) => l.startsWith("Required test coverage of 100% not reached")));
check("D2: progress dots, the header, TOTAL and the pass count are not",
  !d.some((l) => l.startsWith("....") || l.startsWith("Name") || l.startsWith("TOTAL") || l.includes("812 passed")));
check("D3: a coverage line that reached its threshold is not a diagnostic",
  diagnosticLines("Required test coverage of 100% reached. Total coverage: 100.00%").length === 0);
check("D4: pyright, tsc (--pretty) and ruff errors are picked",
  diagnosticLines([
    "  /x/app/services/a.py:57:21 - error: \"Foo\" is not defined (reportUndefinedVariable)",
    "src/layouts/nav.tsx:79:51 - error TS2322: Type '\"vehicle\"' is not assignable to type 'Icon'.",
    "I001 [*] Import block is un-sorted or un-formatted",
    "  --> tests/services/test_a.py:3:1",
    "0 errors, 0 warnings, 0 informations",
  ].join("\n")).length === 4);

const compact = compactChecks([
  "node .omp/hooks/post/check-a.ts",
  "==> check-a", "    PASS: fine",
  "==> check-b", "    FAIL: b.py: bad", "make[1]: *** [check-b] Error 1",
].join("\n"));
check("C1: green checks fold, the FAIL is kept and counted at the end",
  !compact.includes("PASS: fine") && compact.includes("FAIL: b.py: bad") && /check-changed: 1 FAIL/.test(compact));

console.log(failures ? `\n${failures} FAILED` : "\nall green");
process.exit(failures ? 1 : 0);
