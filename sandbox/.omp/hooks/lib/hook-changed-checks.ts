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
  process.exit(r.status ?? 1);
}
