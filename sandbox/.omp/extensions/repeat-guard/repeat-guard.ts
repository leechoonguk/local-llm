/**
 * Repeat guard — 같은 입력으로 연달아 실패한 툴 호출의 세 번째부터 실행하지 않고 막는다.
 *
 * 측정(decks/harness-history §10): 셀 16개(과제 5개)에서 같은 툴·같은 입력의 실패를 3회 이상 잇달아 보낸 구간이 나왔다.
 * 최장은 `write` 에 `content` 없이 58회 연속(오류 "content is required" 를 매번 받음), `edit` 의 같은 헤더 거부 41회 연속
 * (16분)이었다. 피험자가 "I'm stuck in a loop" 라고 쓰고도 같은 호출을 보냈다. 입력이 같으면 결과도 같다 — 막는 것은
 * 실행이 아니라 이미 정해진 실패이고, 막는 사유는 오류 문구와 달라서 복사 고리를 끊는다.
 *
 * 성공한 호출이나 입력이 다른 호출이 오면 다시 센다. 툴 종류를 가리지 않는다. `content` 없는 `write` 는 스키마가 아니라
 * 실행 단계에서 거부되므로 이 확장의 이벤트가 돈다 — 실 세션에서 세 번째 같은 호출이 막히는 것을 확인했다.
 */
// @ts-expect-error — Node builtin, not project-compiled
import { appendFileSync } from "node:fs";

const REPEAT_LIMIT = 2;      // 같은 입력으로 이만큼 연달아 실패하면 다음 같은 호출을 막는다
const ERROR_PREVIEW = 600;   // 사유에 다시 보여 줄 직전 오류의 길이

export function callKey(toolName: string, input: unknown): string {
  return `${toolName}\u0000${stableJson(input)}`;
}

export function blockReason(toolName: string, failures: number, error: string): string {
  const last = error.length > ERROR_PREVIEW ? `${error.slice(0, ERROR_PREVIEW)}…` : error;
  return `Not run: this exact \`${toolName}\` call already failed ${failures} times in a row with the same input. ` +
    `The last error was:\n${last}\n` +
    "Sending it again cannot succeed. Change the call itself — supply what the error says is missing or wrong, " +
    "or reach the same goal another way (read the current state first, or split a large change into smaller calls).";
}

export function registerRepeatGuard(pi: any): void {
  const logPath = process.env.STUCK_RESET_LOG || "";
  const log = (s: string) => { if (logPath) { try { appendFileSync(logPath, `[repeat-guard] ${s}\n`); } catch {} } };
  let failedKey = "", failures = 0, failedError = "", blocked = 0;
  // 키는 모델이 보낸 원래 입력으로 만든다 — 다른 확장이 tool_call 에서 입력을 고치면 tool_result 의 입력은 고친 쪽이라
  // 결과 쪽에서 다시 만들면 두 키가 어긋난다. 호출 id 로 이어 준다.
  const keys = new Map<string, string>();

  pi.on("tool_call", (event: { toolName?: string; toolCallId?: string; input?: unknown }) => {
    try {
      const name = String(event.toolName ?? "");
      const key = callKey(name, event.input);
      if (event.toolCallId) keys.set(event.toolCallId, key);
      if (failures < REPEAT_LIMIT || key !== failedKey) return undefined;
      blocked++;
      log(`BLOCK #${blocked} ${name} after ${failures} identical failures`);
      return { block: true, reason: blockReason(name, failures, failedError) };
    } catch (e) { log(`tool_call ERR ${String(e)}`); return undefined; }
  });

  pi.on("tool_result", (event: any) => {
    try {
      const id = String(event.toolCallId ?? "");
      const key = keys.get(id) ?? callKey(String(event.toolName ?? ""), event.input);
      keys.delete(id);
      if (!event.isError) { failedKey = ""; failures = 0; return; }
      failures = key === failedKey ? failures + 1 : 1;
      failedKey = key;
      failedError = textOf(event.content);
    } catch (e) { log(`tool_result ERR ${String(e)}`); }
  });

  log(`loaded repeat-guard. limit=${REPEAT_LIMIT}`);
}

// ---- helpers (details after the entry point — check-code-layout) ----
function textOf(content: unknown): string {
  if (!Array.isArray(content)) return String(content ?? "");
  return content.map((c: any) => (typeof c?.text === "string" ? c.text : "")).join("\n").trim();
}

function stableJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stableJson).join(",")}]`;
  if (v && typeof v === "object") {
    return `{${Object.keys(v as object).sort().map((k) => `${JSON.stringify(k)}:${stableJson((v as any)[k])}`).join(",")}}`;
  }
  return JSON.stringify(v) ?? "null";
}
