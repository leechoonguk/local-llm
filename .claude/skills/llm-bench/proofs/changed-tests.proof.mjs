// check-changed 의 백엔드 스위트 단계 프루프.
// 근거: 마감 두 조건(단위 검증 + check-changed 초록)을 채우고 스스로 끝낸 셀이 채점 게이트에서 "커버리지 99 < 100" 하나로
// 빨간 경우가 과제 셋에 걸쳐 다섯 번 나왔다 — check-changed 는 바뀐 모듈을 직접 import 하는 테스트만 문턱 없이 돌았다.
// 계약: 백엔드 파이썬이 하나라도 바뀌면 스위트 전체를 커버리지 문턱째 돌고, 그 밖의 변경에는 돌지 않는다.
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..");
const { SANDBOX_DIR } = await import(pathToFileURL(REPO + "/.claude/hooks/lib/sandbox.ts").href);
const path = `${REPO}/${SANDBOX_DIR}/.omp/hooks/lib/hook-changed-checks.ts`;
const mod = await import(pathToFileURL(path).href);

let failures = 0;
const check = (name, cond) => { console.log(`${cond ? "PASS" : "FAIL"}  ${name}`); if (!cond) failures++; };

check("T1: a changed app module runs the suite", mod.runsBackendSuite(["backend/app/repositories/x.py"]));
check("T2: a changed or new test file runs the suite", mod.runsBackendSuite(["backend/tests/api/test_x.py"]));
check("T3: a new migration runs the suite", mod.runsBackendSuite(["backend/alembic/versions/15_x.py"]));
check("T4: frontend-only and docs-only changes do not", !mod.runsBackendSuite(["frontend/src/x.tsx", "docs/x.md", "backend/api/x.http"]));
check("T5: no git (unknown change set) runs it", mod.runsBackendSuite(null));
const src = readFileSync(path, "utf-8");
check("T6: the suite runs through `make -C backend test` (coverage gate), not the no-cov target",
  /"-C", "backend", "test"\]/.test(src) && !/test-fast/.test(src));

console.log(failures ? `\n${failures} FAILED` : "\nall green");
process.exit(failures ? 1 : 0);
