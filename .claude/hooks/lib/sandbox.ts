/**
 * sandbox.ts — 피험자 트리(2단계 벤치 샌드박스)의 위치를 정하는 단일 진실.
 *
 * 러너·검사·훅·프루프가 각자 `"sandbox"` 리터럴을 들고 있으면 템플릿 복제본(`make new-sandbox`)을
 * 피험자로 쓸 때 한 곳만 빠져도 조용히 원본을 채점·원복한다. 위치는 여기서만 읽는다.
 *
 *  - 값: env `LLM_BENCH_SANDBOX`(워크스페이스 루트 기준 상대 경로), 없으면 `sandbox`.
 *    루트 Makefile 은 `SANDBOX ?= sandbox` 를 같은 env 로 내보내 검사들과 맞춘다.
 *  - 상대 경로만 받는다 — 러너의 원복은 부모 저장소의 git pathspec(`git checkout -- <dir>`)이라
 *    워크스페이스 밖이나 절대 경로는 성립하지 않는다.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";

function resolveSandboxDir(): string {
  const raw = (process.env.LLM_BENCH_SANDBOX ?? "").trim().replace(/\/+$/, "").replace(/^\.\//, "");
  if (raw === "") return "sandbox";
  if (raw.startsWith("/") || raw.split("/").includes("..")) {
    throw new Error(`LLM_BENCH_SANDBOX=${raw}: 워크스페이스 루트 기준 상대 경로여야 한다(원복이 부모 저장소 pathspec 이다)`);
  }
  return raw;
}

/** 워크스페이스 루트 기준 피험자 트리 경로(POSIX, 끝 슬래시 없음). git pathspec 으로도 그대로 쓴다. */
export const SANDBOX_DIR = resolveSandboxDir();

/** 피험자 트리 안의 경로 — git pathspec·표시용(POSIX 상대 경로). */
export function sandboxRel(...parts: string[]): string {
  return [SANDBOX_DIR, ...parts].join("/");
}

/** 피험자 트리 안의 절대 경로. */
export function sandboxPath(root: string, ...parts: string[]): string {
  return join(root, SANDBOX_DIR, ...parts);
}

/** 원복 뒤 잔여 디렉터리를 찾는 트리 — 앱·테스트 소스만. `.venv`·`node_modules` 는 여기 밖이고, 걸어도 들어가지 않는다. */
const LEFTOVER_ROOTS = ["backend/app", "backend/tests", "backend/alembic", "frontend/src"];
// 추적 패키지 안의 `__pycache__` 는 잔재가 아니라 캐시다 — 정답 판정과 무관하니 두고, 러너의 purge 가 따로 비운다.
const NEVER_ENTER = new Set([".venv", "node_modules", "__pycache__"]);

/**
 * `git clean -fdq` 뒤에 남는 "무시된 파일만 든 디렉터리"를 지운다 — 지운 경로(워크스페이스 상대)를 돌려준다.
 *
 * `git clean -d`(‑x 없이)는 무시된 파일이 든 디렉터리를 건드리지 않는다. 피험자가 만든 패키지
 * `backend/app/<x>/` 는 소스가 지워져도 `__pycache__/` 때문에 디렉터리로 남고, 러너의
 * `assertTaskAbsent`·`check-bench-tasks` 는 그것을 "정답이 이미 있다"로 읽었다(2026-10-23 실측).
 * 판정은 git 이 한다: 추적 파일을 하나도 품지 않은 디렉터리는 clean 뒤에 무시된 것만 남았으니 통째로 지운다.
 * 반드시 `git checkout`·`git clean` 다음에 부른다 — 그 전에 부르면 아직 안 지운 미추적 소스까지 지운다.
 */
export function pruneLeftoverDirs(workspace: string): string[] {
  const tracked = execFileSync("git", ["ls-files", "-z", "--", SANDBOX_DIR], { cwd: workspace, encoding: "utf-8", maxBuffer: 64 * 1024 * 1024 });
  const trackedDirs = new Set<string>();
  for (const file of tracked.split("\0")) {
    const parts = file.split("/");
    for (let i = 1; i < parts.length; i++) trackedDirs.add(parts.slice(0, i).join("/"));
  }
  const removed: string[] = [];
  const walk = (rel: string): void => {
    if (!trackedDirs.has(rel)) {
      rmSync(join(workspace, rel), { recursive: true, force: true });
      removed.push(rel);
      return;
    }
    for (const entry of readdirSync(join(workspace, rel), { withFileTypes: true })) {
      if (entry.isDirectory() && !NEVER_ENTER.has(entry.name)) walk(`${rel}/${entry.name}`);
    }
  };
  for (const root of LEFTOVER_ROOTS) {
    const rel = sandboxRel(root);
    if (existsSync(join(workspace, rel))) walk(rel);
  }
  return removed;
}
