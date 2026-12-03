// 테스트 폴더 패키지 표식 프루프(check-backend-tests 8c 의 testPackageIssues). 근거(decks/harness-history): `__init__.py` 없는 새 테스트
// 폴더에서 같은 이름의 테스트 파일 둘이 `import file mismatch` 로 부딪치자, 세션이 표식을 더하는 대신 파일 이름을 바꾸고 초록으로 끝났다.
// 계약: 테스트 파일을 담고 `__init__.py` 가 없는 폴더마다 FAIL 한 문장(만들 파일 경로를 말한다), 표식이 있거나 테스트 파일이 없는
// 폴더(픽스처·헬퍼)는 조용하다. 기준선 트리는 0건이다.
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..");
const { SANDBOX_DIR } = await import(pathToFileURL(REPO + "/.claude/hooks/lib/sandbox.ts").href);
const { testPackageIssues } = await import(pathToFileURL(`${REPO}/${SANDBOX_DIR}/.omp/hooks/lib/backend-test-packages.ts`).href);

let failures = 0;
const check = (name, cond) => { console.log(`${cond ? "PASS" : "FAIL"}  ${name}`); if (!cond) failures++; };

function tree(files) {
  const root = mkdtempSync(join(tmpdir(), "testpkg-"));
  for (const f of files) {
    mkdirSync(dirname(join(root, f)), { recursive: true });
    writeFileSync(join(root, f), "");
  }
  return testPackageIssues(root);
}

const both = tree(["__init__.py", "services/__init__.py", "services/x/test_thing.py", "repositories/__init__.py", "repositories/x/test_thing.py"]);
check("P1 표식 없는 두 폴더 → 폴더마다 한 문장", both.length === 2);
check("P2 문장이 만들 파일을 말한다", both.some((i) => i.includes("backend/tests/services/x/__init__.py")) && both.some((i) => i.includes("backend/tests/repositories/x/__init__.py")));
check("P3 문장이 이름을 그대로 두라고 말한다", both.every((i) => i.includes("keep the test file names")));
check("P4 표식이 있으면 조용하다", tree(["services/__init__.py", "services/x/__init__.py", "services/x/test_thing.py"]).length === 0);
check("P5 테스트 파일 없는 폴더(픽스처·헬퍼)는 조용하다", tree(["core/__init__.py", "core/test_a.py", "core/fixtures/data.json", "core/helpers/rows.py"]).length === 0);
check("P6 __pycache__ 는 보지 않는다", tree(["core/__init__.py", "core/__pycache__/test_a.py"]).length === 0);
check("P7 깊은 폴더도 본다", tree(["a/__init__.py", "a/b/__init__.py", "a/b/c/test_deep.py"]).length === 1);
check("P8 기준선 트리는 0건", testPackageIssues(`${REPO}/${SANDBOX_DIR}/backend/tests`).length === 0);

process.exit(failures ? 1 : 0);
