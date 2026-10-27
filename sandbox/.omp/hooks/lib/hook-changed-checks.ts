/**
 * Changed checks — 바뀐 경로를 덮는 `make check-*` 만 고른다(`make check-changed`).
 *
 * 작업 중 검증은 단위로 한다: 바뀐 pytest·`make lint`·`make typecheck`·해당 `make check-*`.
 * 그런데 "해당"을 모델이 고르면 빠진다 — 피험자가 check 일곱 개를 골라 돌리고도
 * `check-backend-tests` 를 빠뜨려, 새 엔티티 라우트가 API 테스트 없이 넘어간 실측이 있다
 * (decks/harness-history). post 훅은 편집마다 돌지 않으므로(config.yml `disabledExtensions`)
 * 루트에만 있는 검사는 작업 중 아무 신호도 내지 않는다.
 *
 * 고르는 기준은 훅이 이미 선언한 범위다: 각 post 훅의 `touchesPath`/`touchesStrict` 접두사
 * (`check-omp-hooks` 가 선언을 강제한다)가 바뀐 파일 하나라도 덮으면 그 검사를 돈다.
 * `// hook-scope: global` 훅도 돈다 — 단 `check-verify` 는 뺀다: 백엔드·프런트 전체 스위트이고,
 * 테스트는 피험자가 바뀐 단위로 이미 돌린다. 범위를 읽지 못한 훅은 보수적으로 넣는다.
 *
 * 바뀐 서브트리(backend/·frontend/)의 `lint`·`typecheck` 도 뒤이어 돈다. 실측: 마감 두 조건(바뀐 pytest 초록 +
 * check-changed 초록)을 채우고 스스로 끝낸 셀이 루트 게이트에서 lint 12건으로 빨갰다 — 세션에서 `make lint` 는
 * 0회였다. 마감 조건 2 가 lint·typecheck 까지 덮어야 "둘 다 초록" 이 게이트의 초록과 같은 뜻이 된다.
 *
 * 마지막으로 백엔드 파이썬이 바뀌었으면 백엔드 스위트 전체를 커버리지 문턱(100%)째 돈다(`make -C backend test`).
 * 예전에는 바뀐 모듈을 직접 import 하는 테스트만 골라 문턱 없이 돌렸는데, 두 가지가 빠졌다: HTTP 로만 닿는 경로
 * (라우터 → 서비스 → 저장소)의 테스트, 그리고 새 코드의 커버리지. 실측(하네스 이력): 마감 두 조건을 채우고 스스로 끝낸
 * 셀이 채점 게이트에서 "커버리지 99 < 100" 하나로 빨간 경우가 과제 셋(파생 표·에이전트 역할·새 리소스)에 걸쳐 다섯 번 나왔다 —
 * 빠진 줄은 전부 그 세션이 새로 쓴 분기였다. 스위트는 병렬로 ~20초라 매번 돌아도 싸고, 그래야 "check-changed 초록" 이
 * 채점 게이트의 백엔드 초록과 같은 뜻이 된다.
 */

// @ts-expect-error — Node builtin, not project-compiled
import { spawnSync } from "node:child_process";
// @ts-expect-error — Node builtin, not project-compiled
import { readdirSync, readFileSync } from "node:fs";
// @ts-expect-error — Node builtin, not project-compiled
import { availableParallelism } from "node:os";
// @ts-expect-error — Node builtin, not project-compiled
import { join } from "node:path";
import { resolveProjectRoot } from "./hook-project-root.ts";

const projectRoot = resolveProjectRoot();
const postDir = join(projectRoot, ".omp", "hooks", "post");

/** 전체 스위트 — 바뀐 단위의 테스트로 대신한다. */
const EXCLUDED = new Set(["check-verify"]);

const SCOPE_RE = /touches(?:Path|Strict)\(\s*event\s*,\s*\[([^\]]*)\]/g;

/** 작업 트리에서 바뀐 파일(프로젝트 루트 기준). git 이 없으면 null — 그때는 전부 돈다. */
export function changedFiles(root: string): string[] | null {
  const tracked = spawnSync("git", ["diff", "--name-only", "--relative", "HEAD"], { cwd: root, encoding: "utf-8" });
  const untracked = spawnSync("git", ["ls-files", "--others", "--exclude-standard"], { cwd: root, encoding: "utf-8" });
  if (tracked.status !== 0 || untracked.status !== 0) return null;
  return [...tracked.stdout.split("\n"), ...untracked.stdout.split("\n")].filter((l) => l.trim());
}

/** 훅 하나의 선언 범위. 전역이면 "global", 읽지 못하면 null. */
export function hookScope(source: string): string[] | "global" | null {
  if (/\/\/\s*hook-scope:\s*global\b/.test(source)) return "global";
  const prefixes: string[] = [];
  for (const m of source.matchAll(SCOPE_RE)) {
    for (const lit of m[1].matchAll(/["']([^"']+)["']/g)) prefixes.push(lit[1]);
  }
  return prefixes.length ? prefixes : null;
}

/** 바뀐 파일을 덮는 검사 이름들(`check-<name>`), 파일 이름 순. */
export function selectChecks(files: string[] | null): string[] {
  const picked: string[] = [];
  for (const f of readdirSync(postDir).sort()) {
    if (!f.startsWith("check-") || !f.endsWith(".ts")) continue;
    const name = f.replace(/\.ts$/, "");
    if (EXCLUDED.has(name)) continue;
    const scope = hookScope(readFileSync(join(postDir, f), "utf-8"));
    if (files === null || scope === null || scope === "global") picked.push(name);
    else if (files.some((p) => scope.some((pre) => p.includes(pre)))) picked.push(name);
  }
  return picked;
}

/** 백엔드 스위트를 돌아야 하는가 — `backend/` 아래 파이썬(앱·테스트·마이그레이션)이 하나라도 바뀌었으면. */
export function runsBackendSuite(files: string[] | null): boolean {
  return files === null || files.some((f) => /^backend\/.+\.py$/.test(f));
}

if (typeof process !== "undefined" && process.argv[1]?.endsWith("hook-changed-checks.ts")) {
  const files = changedFiles(projectRoot);
  if (files !== null && files.length === 0) {
    console.log("check-changed: 바뀐 파일이 없다 — 돌릴 검사가 없다");
    process.exit(0);
  }
  const checks = selectChecks(files);
  console.log(
    `check-changed: ${files === null ? "git 없음 — 전부" : `바뀐 파일 ${files.length}개`} → ${checks.length}개 검사` +
      ` (${checks.join(" ")})`,
  );
  // -k: 하나가 빨개도 나머지를 돌려 한 번에 전부 보여 준다. 출력은 그대로 흘린다.
  // -j: 검사들은 서로 독립이라 나란히 돈다 — 실측(백엔드 변경, 검사 38개): 직렬 10.5s → -j8 5.0s.
  // 피험자가 셀마다 10~15회 부르니 셀당 1~2분이다. 검사가 각자 `==> 이름` 머리글을 찍어 섞여도 읽힌다.
  const jobs = Math.max(2, Math.min(8, availableParallelism()));
  const r = spawnSync("make", [`-j${jobs}`, "-k", "--no-print-directory", ...checks], { cwd: projectRoot, stdio: "inherit" });
  let status = r.status ?? 1;
  // 바뀐 서브트리의 lint·typecheck — 검사와 달리 서브트리 Makefile 의 타깃이라 따로 부른다(-k: lint 가 빨개도 typecheck 까지).
  const subtrees = ["backend", "frontend"].filter((d) => files === null || files.some((p) => p.startsWith(`${d}/`)));
  for (const d of subtrees) {
    console.log(`check-changed: ${d} lint + typecheck`);
    const s = spawnSync("make", ["-k", "--no-print-directory", "-C", d, "lint", "typecheck"], { cwd: projectRoot, stdio: "inherit" });
    if ((s.status ?? 1) !== 0) status = s.status ?? 1;
  }
  // 백엔드 스위트 전체 + 커버리지 문턱 — 채점 게이트가 보는 그대로. 빠진 줄은 term-missing 이 파일·줄 번호로 찍는다.
  if (runsBackendSuite(files)) {
    console.log("check-changed: backend test suite with the coverage gate (uncovered lines are listed by file and line)");
    const t = spawnSync("make", ["--no-print-directory", "-C", "backend", "test"], { cwd: projectRoot, stdio: "inherit" });
    if ((t.status ?? 1) !== 0) status = t.status ?? 1;
  }
  process.exit(status);
}
