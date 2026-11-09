// check-changed 의 백엔드 스위트 단계 프루프.
// 근거: 마감 두 조건(단위 검증 + check-changed 초록)을 채우고 스스로 끝낸 셀이 채점 게이트에서 "커버리지 99 < 100" 하나로
// 빨간 경우가 과제 셋에 걸쳐 다섯 번 나왔다 — check-changed 는 바뀐 모듈을 직접 import 하는 테스트만 문턱 없이 돌았다.
// 계약: 백엔드 파이썬이 하나라도 바뀌면 스위트 전체를 커버리지 문턱째 돌고, 그 밖의 변경에는 돌지 않는다.
// 계약(지문, K): 서브트리 단계는 HEAD + 다른 서브트리를 뺀 작업 트리 변경이 마지막 초록과 같을 때만 건너뛴다 —
// 다른 서브트리만 바뀐 경우는 같고, 그 서브트리·바깥 파일·추적 안 된 파일 내용·HEAD 가 바뀌면 다르다.
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..");
const { SANDBOX_DIR } = await import(pathToFileURL(REPO + "/.claude/hooks/lib/sandbox.ts").href);
const path = `${REPO}/${SANDBOX_DIR}/.omp/hooks/lib/hook-changed-checks.ts`;
// 모듈은 불러올 때 cwd 로 프로젝트 루트를 정한다(post 훅 디렉터리를 읽는 selectChecks 가 쓴다).
process.chdir(`${REPO}/${SANDBOX_DIR}`);
const mod = await import(pathToFileURL(path).href);

let failures = 0;
const check = (name, cond) => { console.log(`${cond ? "PASS" : "FAIL"}  ${name}`); if (!cond) failures++; };

check("T1: a changed app module runs the suite", mod.runsBackendSuite(["backend/app/repositories/x.py"]));
check("T2: a changed or new test file runs the suite", mod.runsBackendSuite(["backend/tests/api/test_x.py"]));
check("T3: a new migration runs the suite", mod.runsBackendSuite(["backend/alembic/versions/15_x.py"]));
check("T4: frontend-only and docs-only changes do not", !mod.runsBackendSuite(["frontend/src/x.tsx", "docs/x.md", "backend/api/x.http"]));
check("T5: no git (unknown change set) runs it", mod.runsBackendSuite(null));
// S: 프런트 계약 검사는 백엔드와 맞대어 보므로 백엔드만 바뀌어도 골라져야 한다. 근거(2026-10-28): 백엔드 스키마·라우터만 고친
// 세션이 프런트 계약 회귀 17건으로 끝났는데, 그 검사들의 범위가 frontend/ 뿐이라 check-changed·이른 검사 어디서도 돌지 않았다.
{
  const picked = mod.selectChecks(["backend/app/schemas/agent/prompt.py", "backend/app/routers/agent.py"]);
  const need = ["check-frontend-api-layer", "check-frontend-contract", "check-frontend-domain", "check-frontend-i18n", "check-frontend-screens", "check-frontend-types"];
  check("S1: a backend-only change selects every frontend check that reads the backend", need.every((c) => picked.includes(c)));
  check("S2: a backend test-only change does not select them", !mod.selectChecks(["backend/tests/api/test_x.py"]).includes("check-frontend-contract"));
}
const src = readFileSync(path, "utf-8");
// 2026-11-10 기대 변경: 커버리지 안내문이 `test-fast … m=` 을 대므로 소스에 그 이름이 있다 — 실행 인자(argv)로 쓰지 않는 것만 본다.
check("T6: the suite runs through `make -C <subtree> test` (coverage gate) for the backend only, not the no-cov target",
  /"-C", d, "test"\]/.test(src) && /d === "backend" && runsBackendSuite/.test(src) && !/"test-fast"/.test(src));
check("T7: only a green result is remembered — a red one forgets the subtree's key",
  /if \(!ok\) \{[^}]*delete green\[d\]/.test(src) && /else if \(key !== null\) green\[d\] = key/.test(src));

const root = mkdtempSync(join(tmpdir(), "changed-key-proof-"));
const git = (...a) => execFileSync("git", a, { cwd: root, encoding: "utf-8" });
const put = (rel, body) => { mkdirSync(dirname(join(root, rel)), { recursive: true }); writeFileSync(join(root, rel), body); };
git("init", "-q"); git("config", "user.email", "p@x"); git("config", "user.name", "p");
put("backend/app/a.py", "a = 1\n"); put("frontend/src/b.ts", "export const b = 1;\n"); put("api/x.http", "GET /x\n");
git("add", "-A"); git("commit", "-qm", "base");
const key = (d) => mod.subtreeKey(root, d);
put("backend/app/a.py", "a = 2\n");
const k0 = key("backend"), f0 = key("frontend");
put("frontend/src/b.ts", "export const b = 2;\n");
check("K1: a frontend-only edit keeps the backend key", key("backend") === k0);
check("K2: ... and changes the frontend key", key("frontend") !== f0);
put("api/x.http", "GET /y\n");
check("K3: a file outside both subtrees (read by backend tests) changes the backend key", key("backend") !== k0);
const k1 = key("backend");
put("backend/tests/test_new.py", "def test_x():\n    assert True\n");
const k2 = key("backend");
check("K4: a new untracked file changes the key", k2 !== k1);
put("backend/tests/test_new.py", "def test_x():\n    assert False\n");
check("K5: editing an untracked file's content changes the key", key("backend") !== k2);
const k3 = key("backend");
check("K6: the key is stable when nothing changes", key("backend") === k3);
git("add", "-A"); git("commit", "-qm", "next");
check("K7: a new HEAD changes the key even with a clean tree", key("backend") !== k3);
// 프로젝트가 저장소의 하위 디렉터리일 때(샌드박스가 그렇다) 추적 안 된 파일이 있어도 지문이 나와야 한다.
const outer = mkdtempSync(join(tmpdir(), "changed-key-outer-"));
const gitO = (...a) => execFileSync("git", a, { cwd: outer, encoding: "utf-8" });
mkdirSync(join(outer, "proj", "backend"), { recursive: true }); writeFileSync(join(outer, "proj", "backend", "a.py"), "a = 1\n");
gitO("init", "-q"); gitO("config", "user.email", "p@x"); gitO("config", "user.name", "p"); gitO("add", "-A"); gitO("commit", "-qm", "base");
writeFileSync(join(outer, "proj", "backend", "new.py"), "b = 1\n");
check("K9: a project in a repo subdirectory with an untracked file still gets a key", typeof mod.subtreeKey(join(outer, "proj"), "backend") === "string");
check("K8: no git returns null (nothing is remembered)", mod.subtreeKey(mkdtempSync(join(tmpdir(), "nogit-")), "backend") === null);

console.log(failures ? `\n${failures} FAILED` : "\nall green");
process.exit(failures ? 1 : 0);
