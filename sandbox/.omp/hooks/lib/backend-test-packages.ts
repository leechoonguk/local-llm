/**
 * 테스트 폴더의 패키지 표식(`__init__.py`) 검사.
 *
 * pytest 는 `__init__.py` 가 없는 폴더의 테스트 파일을 파일 이름만으로 임포트한다. 그래서 다른 폴더에 같은 이름의 테스트 파일이
 * 하나 더 생기는 순간 수집이 `import file mismatch` 로 깨진다. 측정(decks/harness-history): 이 오류를 만난 세션은 표식을 더하는 대신
 * 테스트 파일의 이름을 바꿨고, 이름이 요구가 정한 것과 달라진 채 초록으로 끝났다. 오류 문장은 캐시를 지우거나 이름을 바꾸라고만
 * 말하므로, 오류가 나기 전에 폴더의 상태로 잡고 고칠 파일을 말한다.
 */
// @ts-expect-error — Node builtin, not project-compiled
import { existsSync, readdirSync } from "node:fs";
// @ts-expect-error — Node builtin, not project-compiled
import { join } from "node:path";

type Entry = { name: string; isFile(): boolean; isDirectory(): boolean };

/** `testsDir` 아래에서 테스트 파일을 담고도 `__init__.py` 가 없는 폴더마다 한 문장. */
export function testPackageIssues(testsDir: string, label = "backend/tests"): string[] {
  const issues: string[] = [];
  const walk = (dir: string, rel: string): void => {
    if (!existsSync(dir)) return;
    const entries: Entry[] = readdirSync(dir, { withFileTypes: true });
    const holdsTests = entries.some((e) => e.isFile() && /^test_.*\.py$/.test(e.name));
    if (rel && holdsTests && !entries.some((e) => e.isFile() && e.name === "__init__.py")) {
      issues.push(
        `${label}/${rel}/ holds test files but no __init__.py — without it pytest imports each test file by its bare ` +
          "file name, and a file of the same name in another test folder then fails collection with `import file mismatch`. " +
          `Create the empty \`${label}/${rel}/__init__.py\` and keep the test file names as they are`,
      );
    }
    for (const e of entries) {
      if (e.isDirectory() && e.name !== "__pycache__" && !e.name.startsWith(".")) walk(join(dir, e.name), rel ? `${rel}/${e.name}` : e.name);
    }
  };
  walk(testsDir, "");
  return issues;
}
