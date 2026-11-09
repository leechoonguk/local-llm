// check-changed 끝 요약 프루프(2026-10-30, 하네스 루프). 근거: 빨간 검사 실행의 절반은 도구 결과 가운데 생략으로
// FAIL 줄이 보이지 않았고, 한 세션은 실패한 테스트 하나를 "커버리지 99%" 로만 보고 50분을 커버리지 탓으로 썼다.
// 계약: 빨간 단계의 출력에서 판정을 가르는 줄(실패 테스트·커버리지 문턱 미달·빠진 줄·타입·린트 오류)만 고르고,
// 통과 줄·진행 점·문턱 달성 줄은 고르지 않는다. 초록 검사는 접고 FAIL 은 끝에 센다.
import { resolve, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..");
const { SANDBOX_DIR } = await import(pathToFileURL(REPO + "/.claude/hooks/lib/sandbox.ts").href);
const { diagnosticLines, compactChecks, coverageContext } = await import(pathToFileURL(`${REPO}/${SANDBOX_DIR}/.omp/hooks/lib/hook-changed-checks.ts`).href);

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

// 2026-10-30(셀 32개 진단): 커버리지 문턱 미달은 셀마다 ~20분 — 빠진 줄 번호만 보고 그 줄과 닿을 테스트를 추측했다.
// 계약: 빠진 줄마다 원문과 감싼 함수를 붙이고, 그 함수를 아무도 부르지 않으면 지우라고 말한다.
{
  const { mkdtempSync, mkdirSync, writeFileSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const be = mkdtempSync(`${tmpdir()}/cov-proof-`);
  mkdirSync(`${be}/app/services`, { recursive: true }); mkdirSync(`${be}/tests`, { recursive: true });
  writeFileSync(`${be}/app/services/lot.py`, "def used(x):\n    return x\n\n\ndef dead(x):\n    if x:\n        return 1\n    return 2\n");
  writeFileSync(`${be}/tests/test_lot.py`, "from app.services.lot import used\n\n\ndef test_used():\n    assert used(1) == 1\n");
  const ctx = coverageContext(["app/services/lot.py       8      2    75%   6-7"], be);
  // 2026-10-31 기대 변경: 빠진 줄 2개 뒤에 test-cov 안내 한 줄이 붙어 길이가 3 이다(V4).
  check("V1: each uncovered line is shown with its source and enclosing function",
    ctx.length === 3 && ctx[0].startsWith("app/services/lot.py:6: if x:") && ctx[0].includes("dead()"));
  check("V2: a function nothing calls is named as code to delete", ctx[0].includes("nothing calls: delete it"));
  // 2026-11-01 기대 변경: 안내 끝에 "그 층의 테스트로 직접 부르고, 라우터·화면을 만들지 말라" 가 붙는다(빠진 줄을 보고 금지 라우터를 만든 판).
  // 2026-11-10 기대 변경: 커버리지 표 타깃이 test-fast 로 합쳐졌다 — 안내는 `test-fast t=… m=…` 을 댄다.
  check("V4: the uncovered file is named in a test-fast m= command to iterate on it alone",
    ctx[2].startsWith("iterate on one module: make -C backend test-fast t=<the test file> m=app/services/lot.py (lists its unreached lines, no threshold).") &&
    /do not add a router or a screen/.test(ctx[2]));
  // 2026-11-09(r133 파생 53분): 빠진 줄이 가드 뒤의 한 줄일 때 모델은 그 줄에 닿는 조건을 25분 동안 찾았다.
  // 계약: 빠진 줄에 그것을 감싼 분기·루프와, 같은 함수에서 먼저 빠져나가는 가드를 붙인다. 가드가 없는 줄에는 아무것도 붙이지 않는다.
  writeFileSync(`${be}/app/services/walk.py`, [
    "def build(demand, rows):", "    out = []", "    if not demand:", "        return out", "    for row in rows(", "        1,", "    ):",
    "        if row not in demand:", "            continue", "        out.append(row)", "    return out", "", "",
    "def plain(x):", "    return x", ""].join("\n"));
  writeFileSync(`${be}/tests/test_walk.py`, "from app.services.walk import build, plain\n");
  const reach = coverageContext(["app/services/walk.py      10      2    80%   9, 15"], be);
  check("V5: an uncovered line names the branch and loop around it and the guard that leaves before it",
    reach[0].startsWith("app/services/walk.py:9: continue — in build(); reached only under line 8 `if row not in demand:` inside line 5 `for row in rows(`") &&
    reach[0].endsWith("and only when line 3 `if not demand:` did not leave first"));
  check("V6: a line with no branch around it and no guard before it gets no reach text",
    reach[1] === "app/services/walk.py:15: return x — in plain()");
  check("V3: rows without missing lines and non-coverage lines add nothing",
    coverageContext(["TOTAL  10  0  100%", "FAILED tests/x.py::t - assert 1"], be).length === 0);
}

console.log(failures ? `\n${failures} FAILED` : "\nall green");
process.exit(failures ? 1 : 0);
