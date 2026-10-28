/**
 * Early checks — 바뀐 파일을 덮는 검사를 작업 중에 뒤에서 돌리고, 새로 생긴 위반만 다음 툴 결과에 붙인다.
 *
 * 측정(decks/harness-history §10, 세션 32개): 첫 `make check-changed` 는 세션 시간의 45~89% 지점에서 돌았고,
 * 그때 드러난 위반(FAIL 줄 71건)은 그 파일을 처음 쓴 뒤 중앙값 18분(p75 33분, 최대 70분) 지나서야 모델에게 닿았다 —
 * 그 사이 모델은 위반한 구조 위에 테스트와 다음 파일을 쌓았다. 편집마다 도는 post 훅은 변이 1건당 3.8초라 꺼 두었다
 * (`config.yml`). 그래서 간격을 두고, 모델을 기다리게 하지 않는다: 마지막 실행에서 `INTERVAL_MS` 가 지났고 그 사이
 * 파일 편집이 있었으면 `check-changed --checks-only`(검사만, lint·스위트 제외)를 뒤에서 띄우고, 끝난 뒤 첫 툴 결과에
 * 직전에 알리지 않은 FAIL 줄만 덧붙인다. 초록이면 아무 말도 하지 않는다.
 *
 * 모델이 직접 돌린 `check-changed` 출력도 "이미 본 위반" 으로 센다 — 같은 위반을 두 번 알리지 않는다. 고쳐서 사라진
 * 위반이 다시 생기면 다시 알린다.
 */
// @ts-expect-error — Node builtin, not project-compiled
import { spawn } from "node:child_process";
// @ts-expect-error — Node builtin, not project-compiled
import { appendFileSync } from "node:fs";
import { FILE_EDIT_TOOLS } from "../../hooks/lib/hook-mutating-tools.ts";
import { resolveProjectRoot } from "../../hooks/lib/hook-project-root.ts";

// 뒤 실행 사이 최소 간격. 환경변수는 실 런타임 확인용(짧게 줄여 한 세션 안에서 발화를 본다).
const INTERVAL_MS = Number(process.env.EARLY_CHECKS_INTERVAL_MS ?? "") >= 0 && process.env.EARLY_CHECKS_INTERVAL_MS
  ? Number(process.env.EARLY_CHECKS_INTERVAL_MS) : 4 * 60_000;
const MAX_LINES = 12;            // 한 번에 붙이는 FAIL 줄 수

/** 검사 출력에서 FAIL 줄(앞뒤 공백 제거, 중복 제거, 순서 유지). */
export function failLines(output: string): string[] {
  const out: string[] = [];
  for (const m of output.matchAll(/^\s*FAIL\b:?\s*(.+)$/gm)) {
    const line = m[1].trim();
    if (line && !out.includes(line)) out.push(line);
  }
  return out;
}

/** 이번 실행의 FAIL 중 아직 알리지 않은 것. */
export function unseen(now: string[], seen: Set<string>): string[] {
  return now.filter((l) => !seen.has(l));
}

/** 툴 결과에 붙일 알림. */
export function noticeText(fails: string[], total: number): string {
  const shown = fails.slice(0, MAX_LINES).map((l) => `  FAIL: ${l}`).join("\n");
  const more = fails.length > MAX_LINES ? `\n  … and ${fails.length - MAX_LINES} more — run \`make check-changed\` for all` : "";
  return `\n\n[early check] The checks covering the files you have changed so far report ${fails.length} new violation(s)` +
    ` (${total} in all):\n${shown}${more}\n` +
    "Fix these now, before building more on the same files — they are the rules the closing gate grades.";
}

/** 검사 실행 시점인가 — 진행 중이 아니고, 간격이 지났고, 그 사이 파일 편집이 있었으면. */
export function due(state: { running: boolean; lastRun: number; editsSince: number }, now: number): boolean {
  return !state.running && state.editsSince > 0 && now - state.lastRun >= INTERVAL_MS;
}

export function registerEarlyChecks(pi: any, run: () => Promise<string> = runChecks, clock: () => number = Date.now): void {
  const logPath = process.env.STUCK_RESET_LOG || "";
  const log = (s: string) => { if (logPath) { try { appendFileSync(logPath, `[early-checks] ${s}\n`); } catch {} } };
  const edits = new Set<string>(FILE_EDIT_TOOLS);
  const state = { running: false, lastRun: clock(), editsSince: 0 };
  let seen = new Set<string>();
  let pending: { fails: string[]; total: number } | null = null;

  pi.on("tool_result", (event: any) => {
    try {
      const name = String(event.toolName ?? "");
      if (edits.has(name) && !event.isError) state.editsSince++;
      // 모델이 직접 돌린 check-changed 는 그 출력이 곧 최신 상태다 — 이미 본 위반으로 센다.
      if (name === "bash" && /\bcheck-changed\b/.test(String(event.input?.command ?? ""))) {
        seen = new Set(failLines(textOf(event.content)));
        state.lastRun = clock();
        state.editsSince = 0;
        pending = null;
      }
      if (due(state, clock())) {
        state.running = true;
        state.lastRun = clock();
        state.editsSince = 0;
        run().then((out) => {
          const now = failLines(out);
          const fresh = unseen(now, seen);
          seen = new Set(now);
          pending = fresh.length ? { fails: fresh, total: now.length } : null;
          log(`run: ${now.length} FAIL, ${fresh.length} new`);
        }).catch((e) => log(`run ERR ${String(e)}`)).finally(() => { state.running = false; });
      }
      if (!pending) return undefined;
      const { fails, total } = pending;
      pending = null;
      log(`notice: ${fails.length} new FAIL appended to ${name}`);
      const content = Array.isArray(event.content) ? event.content : [];
      return { content: [...content, { type: "text", text: noticeText(fails, total) }] };
    } catch (e) { log(`tool_result ERR ${String(e)}`); return undefined; }
  });

  log(`loaded early-checks. interval=${INTERVAL_MS / 1000}s`);
}

// ---- helpers (details after the entry point — check-code-layout) ----
function runChecks(): Promise<string> {
  return new Promise((resolve) => {
    const p = spawn("node", [".omp/hooks/lib/hook-changed-checks.ts", "--checks-only"], {
      cwd: resolveProjectRoot(), stdio: ["ignore", "pipe", "pipe"],
    });
    let out = "";
    p.stdout.on("data", (d: unknown) => { out += String(d); });
    p.stderr.on("data", (d: unknown) => { out += String(d); });
    p.on("close", () => resolve(out));
    p.on("error", () => resolve(""));
  });
}

function textOf(content: unknown): string {
  if (!Array.isArray(content)) return String(content ?? "");
  return content.map((c: any) => (typeof c?.text === "string" ? c.text : "")).join("\n");
}
