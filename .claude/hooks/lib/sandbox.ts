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
