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
 * 마지막으로 바뀐 코드에 걸린 백엔드 테스트를 돈다: 바뀐 테스트 파일, 그리고 바뀐 `app` 모듈을 import 하는 기존 테스트.
 * 피험자가 고르는 "해당 pytest" 는 자기가 만든 테스트 쪽으로 기운다 — 바꾼 모듈에 원래 걸려 있던 테스트가 깨진 채
 * 마감 두 조건을 모두 채우고 끝낸 세션이 셋 나왔다(하네스 이력). 이 단계가 있어야 "check-changed 초록" 이
 * "바뀐 코드에 걸린 테스트가 초록" 까지 뜻한다.
 */

// @ts-expect-error — Node builtin, not project-compiled
import { spawnSync } from "node:child_process";
// @ts-expect-error — Node builtin, not project-compiled
import { existsSync, readdirSync, readFileSync } from "node:fs";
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

/**
 * 바뀐 파일에 걸린 백엔드 테스트(backend/ 기준 경로). 고르는 길은 넷이다:
 * 바뀐 테스트 파일 자신, 바뀐 `conftest.py` 아래의 테스트 전부, 바뀐 `app` 모듈을 직접 import 하는 테스트,
 * 그리고 거울 경로(`app/<층>/…/<x>.py` → `tests/<층>/…/test_<x>.py`, 라우터는 `tests/api/test_<x>.py`).
 * 다른 모듈을 거쳐 닿는 의존과 HTTP 로만 닿는 서비스 경로는 따라가지 않는다 — 그것은 루트 게이트의 전수 스위트 몫이다.
 */
export function affectedTests(root: string, files: string[]): string[] {
  const backend = join(root, "backend");
  const testsDir = join(backend, "tests");
  if (!existsSync(testsDir)) return [];
  const picked = new Set<string>();
  const all: string[] = [];
  const walk = (dir: string): void => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (/^test_.*\.py$/.test(e.name)) all.push(p.slice(backend.length + 1));
    }
  };
  walk(testsDir);
  const modules: string[] = [];
  for (const f of files) {
    const m = /^backend\/(.+)\.py$/.exec(f);
    if (!m) continue;
    const rel = m[1];
    if (/^tests\/(?:.*\/)?test_[^/]+$/.test(rel)) { if (existsSync(join(root, f))) picked.add(`${rel}.py`); continue; }
    if (/^tests\/(?:.*\/)?conftest$/.test(rel)) {
      const dir = rel.slice(0, -"conftest".length);
      for (const t of all) if (t.startsWith(dir)) picked.add(t);
      continue;
    }
    if (!rel.startsWith("app/")) continue;
    const mod = rel.replace(/\/__init__$/, "");
    if (mod.includes("/")) modules.push(mod.replace(/\//g, "."));
    const parts = mod.split("/");                     // app, <층>, …, <이름>
    const name = parts[parts.length - 1];
    const mirrors = [`tests/${parts.slice(1, -1).join("/")}/test_${name}.py`.replace("//", "/")];
    if (parts[1] === "routers") mirrors.push(`tests/api/test_${name}.py`);
    for (const t of mirrors) if (all.includes(t)) picked.add(t);
  }
  if (modules.length) {
    const patterns = modules.map((mod) => {
      const dot = mod.lastIndexOf(".");
      const parent = mod.slice(0, dot).replace(/\./g, "\\.");
      const leaf = mod.slice(dot + 1);
      const full = mod.replace(/\./g, "\\.");
      return new RegExp(`^\\s*(?:from\\s+${full}\\s+import\\b|import\\s+${full}\\b|from\\s+${parent}\\s+import\\s+[^\\n]*\\b${leaf}\\b)`, "m");
    });
    for (const t of all) {
      // 주석은 import 가 아니다 — 줄 끝 주석에 이름이 나온 테스트를 고르지 않는다.
      const src = readFileSync(join(backend, t), "utf-8").replace(/#[^\n]*/g, "");
      if (patterns.some((re) => re.test(src))) picked.add(t);
    }
  }
  return [...picked].sort();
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
  // 바뀐 코드에 걸린 백엔드 테스트 — 커버리지 문턱 없이(일부만 도니까) 병렬로.
  const tests = files === null ? [] : affectedTests(projectRoot, files);
  if (tests.length) {
    console.log(`check-changed: ${tests.length} backend test file(s) covering the change`);
    const t = spawnSync("make", ["--no-print-directory", "-C", "backend", "test-fast", `t=-n auto ${tests.join(" ")}`], { cwd: projectRoot, stdio: "inherit" });
    if ((t.status ?? 1) !== 0) status = t.status ?? 1;
  }
  process.exit(status);
}
