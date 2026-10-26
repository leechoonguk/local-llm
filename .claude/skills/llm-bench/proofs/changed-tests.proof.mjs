// check-changed 의 "바뀐 코드에 걸린 테스트" 선택 프루프(2026-10-27, 하네스 루프 반복 2).
// 근거(반복 1, 7과제 n=1): agent-tool·agent-role·derived 가 캡까지 30~40분을 남기고 스스로 끝냈는데, 셋 다 마감 두 조건
// (단위 검증 + check-changed 초록)을 채운 채 바뀐 코드에 걸린 테스트가 빨갰다 — 기존 test_toolkit.py, 기존 test_runner.py 3개,
// 새로 만든 테스트 2개. 피험자가 고른 pytest 는 그 파일들을 돌지 않았고 check-changed 는 pytest 를 돌지 않았다.
// 계약: 바뀐 테스트 파일, 그리고 바뀐 `app` 모듈을 직접 import 하는 테스트를 고른다. 무관한 테스트는 고르지 않는다.
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..");
const { SANDBOX_DIR } = await import(pathToFileURL(REPO + "/.claude/hooks/lib/sandbox.ts").href);
const mod = await import(pathToFileURL(`${REPO}/${SANDBOX_DIR}/.omp/hooks/lib/hook-changed-checks.ts`).href);

let failures = 0;
const check = (name, cond) => { console.log(`${cond ? "PASS" : "FAIL"}  ${name}`); if (!cond) failures++; };

const root = mkdtempSync(join(tmpdir(), "changed-tests-proof-"));
const put = (rel, body) => { mkdirSync(dirname(join(root, rel)), { recursive: true }); writeFileSync(join(root, rel), body); };
put("backend/app/agent/reads/toolkit.py", "");
put("backend/tests/agent/reads/test_toolkit.py", "from app.agent.reads.toolkit import Toolkit\n");
put("backend/tests/agent/reads/test_bind.py", "from app.agent.reads import toolkit, executor\n");
put("backend/tests/agent/roles/test_runner.py", "import app.agent.roles.runner\n");
put("backend/tests/services/test_other.py", "from app.services.other import Other  # mentions toolkit in a comment\n");
put("backend/tests/services/library/test_new.py", "def test_x():\n    assert True\n");
put("backend/tests/services/library/conftest.py", "");
put("backend/tests/services/library/test_holding.py", "");
put("backend/app/routers/agent_library.py", "");
put("backend/tests/api/test_agent_library.py", "from app.main import app\n");
put("backend/app/services/library/holding.py", "");
put("backend/tests/agent/reads/test_multi.py", "from app.agent.reads import (\n    toolkit,\n)\n");
put("backend/tests/agent/reads/test_comment.py", "from app.agent.reads import executor  # toolkit later\n");

const pick = (files) => mod.affectedTests(root, files);
const a = pick(["backend/app/agent/reads/toolkit.py"]);
check("T1: a changed module selects the tests that import it (from-module form)", a.includes("tests/agent/reads/test_toolkit.py"));
check("T2: ... and the from-package-import-name form", a.includes("tests/agent/reads/test_bind.py"));
check("T3: an unrelated test that only mentions the name in a comment is not selected", !a.includes("tests/services/test_other.py"));
check("T4: the plain `import app.x.y` form is found", pick(["backend/app/agent/roles/runner.py"]).includes("tests/agent/roles/test_runner.py"));
check("T5: a changed or new test file is selected itself", pick(["backend/tests/services/library/test_new.py"]).join() === "tests/services/library/test_new.py");
check("T6: a deleted test file is not selected", pick(["backend/tests/gone/test_gone.py"]).length === 0);
check("T7: frontend and non-python changes select nothing", pick(["frontend/src/x.tsx", "backend/alembic/versions/15_x.py.txt"]).length === 0);
check("T8: the selection is sorted and has no duplicates",
  (() => { const s = pick(["backend/app/agent/reads/toolkit.py", "backend/tests/agent/reads/test_toolkit.py"]); return s.join() === [...new Set(s)].sort().join(); })());

// 2026-10-27 일반화 검토(독립 서브에이전트): conftest·거울 경로·주석·여러 줄 import.
check("T9: a changed conftest selects every test under its directory",
  (() => { const s = pick(["backend/tests/services/library/conftest.py"]); return s.includes("tests/services/library/test_new.py") && s.includes("tests/services/library/test_holding.py") && !s.includes("tests/services/test_other.py"); })());
check("T10: a changed router selects its API test by mirror path", pick(["backend/app/routers/agent_library.py"]).includes("tests/api/test_agent_library.py"));
check("T11: a changed service selects its mirror-path test", pick(["backend/app/services/library/holding.py"]).includes("tests/services/library/test_holding.py"));
check("T12: a name that appears only in a trailing comment does not select", !pick(["backend/app/agent/reads/toolkit.py"]).includes("tests/agent/reads/test_comment.py"));
// 여러 줄 `from pkg import (\n leaf)` 는 잡지 않는다 — 줄 단위 정규식의 한계로 문서화한다(테스트 20개가 여러 줄 import 를 쓰지만
// `from pkg.mod import (` 모양이라 T1 로 잡힌다).
check("T13: documented limit — a leaf on a later line of a parenthesised parent import is not seen", !pick(["backend/app/agent/reads/toolkit.py"]).includes("tests/agent/reads/test_multi.py"));
check("T14: app/__init__ (no dot) does not crash or select everything", Array.isArray(pick(["backend/app/__init__.py"])) && pick(["backend/app/__init__.py"]).length < 3);

console.log(failures ? `\n${failures} FAILED` : "\nall green");
process.exit(failures ? 1 : 0);
