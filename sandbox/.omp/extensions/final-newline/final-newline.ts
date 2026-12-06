/**
 * Final newline — 새로 쓰는 파일의 내용이 줄바꿈으로 끝나지 않으면, 실행 전에 줄바꿈 하나를 붙여 쓴다.
 *
 * 측정(decks/harness-history, 2026-12-07): 한 코더의 `write` 238회 중 233회가 마지막 줄바꿈 없이 왔다. 그때마다 린트(W292)와
 * 마이그레이션 검사("no final newline")가 빨갛게 됐고, 모델은 `printf '\n' >>` 로 덧붙이는 턴을 따로 냈다(28세션에 80턴).
 * 한 번은 덧붙인 줄바꿈을 다시 지워 같은 검사를 또 빨갛게 했다. 고칠 것이 기계적으로 하나뿐인 위반은 모델에게 돌려보내지 않고
 * 입력에서 고친다 — 내용은 바꾸지 않고 파일의 끝만 맞춘다.
 *
 * 빈 내용, 이미 줄바꿈으로 끝나는 내용, 문자열이 아닌 내용은 건드리지 않는다. 부분 편집(`edit`)은 파일의 끝을 모르므로 대상이 아니다.
 */
// @ts-expect-error — Node builtin, not project-compiled
import { appendFileSync } from "node:fs";

/** 고친 입력, 또는 고칠 것이 없으면 undefined. */
export function withFinalNewline(toolName: string, input: unknown): Record<string, unknown> | undefined {
  if (toolName !== "write" || !input || typeof input !== "object") return undefined;
  const content = (input as { content?: unknown }).content;
  if (typeof content !== "string" || content.length === 0 || content.endsWith("\n")) return undefined;
  return { ...(input as Record<string, unknown>), content: `${content}\n` };
}

export function registerFinalNewline(pi: any): void {
  const logPath = process.env.STUCK_RESET_LOG || "";
  const log = (s: string) => { if (logPath) { try { appendFileSync(logPath, `[final-newline] ${s}\n`); } catch {} } };
  let fixed = 0;

  pi.on("tool_call", (event: { toolName?: string; input?: unknown }) => {
    try {
      const input = withFinalNewline(String(event.toolName ?? ""), event.input);
      if (!input) return undefined;
      fixed++;
      if (fixed === 1 || fixed % 10 === 0) log(`added a final newline (${fixed} so far)`);
      return { input };
    } catch (e) { log(`tool_call ERR ${String(e)}`); return undefined; }
  });

  log("loaded final-newline.");
}
