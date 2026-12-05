/**
 * Reasoning stall — 마지막 파일 편집 성공 이후 "긴 추론 + 편집 없음" 턴을 세고, 턴 끝에 사용자 역할로 말한다.
 *
 * 측정(decks/harness-history): 두 코더에서 같은 모양의 실패가 났다. 화면 하나를 추론 안에서 통째로 설계하던 세션은 11턴 중
 * 8턴이 추론 상한에 닿았고 한 줄도 쓰지 않았다. 자기 테스트 셋을 초록으로 못 만든 세션은 마지막 29턴 중 8턴이 상한에 닿았는데,
 * 여덟 번 모두 같은 가설("허용 목록이 적용되지 않는다")을 같은 문장으로 되풀이했다. 상한에 닿은 턴은 결론 없이 읽기 하나만 내고
 * 끝나므로 다음 턴이 같은 물음을 처음부터 다시 푼다.
 *
 * 세는 단위는 "마지막 파일 편집 성공 이후, 추론이 LONG_REASONING 토큰 이상이고 파일을 고치지 않은 턴 수"다. 상한 값 자체에
 * 기대지 않는다 — 상한은 모델 설정이고 여기서는 길다는 것만 쓴다. STALL_LIMIT 번째와 그 뒤 STALL_AGAIN 번마다 한 번 말한다.
 * 막지 않는다. 사이의 짧은 턴은 세지도 지우지도 않는다(같은 고리 안의 읽기다).
 */
// @ts-expect-error — Node builtin, not project-compiled
import { appendFileSync } from "node:fs";
import { FILE_EDIT_TOOLS } from "../../hooks/lib/hook-mutating-tools.ts";

const LONG_REASONING = 1500;   // 한 턴의 추론이 이만큼(토큰)이면 길다
const STALL_LIMIT = 2;         // 편집 없이 긴 추론 턴이 이만큼 쌓이면 말한다
const STALL_AGAIN = 3;         // 말한 뒤에도 이만큼 더 쌓일 때마다 다시 말한다
const CHARS_PER_TOKEN = 4;     // 사용량이 추론 토큰을 싣지 않을 때 thinking 글자 수로 어림한다

export function reasoningTokens(message: unknown): number {
  const m = (message ?? {}) as { usage?: { reasoningTokens?: unknown }; content?: unknown };
  const reported = Number(m.usage?.reasoningTokens);
  if (Number.isFinite(reported) && reported > 0) return reported;
  if (!Array.isArray(m.content)) return 0;
  const chars = m.content.reduce((n: number, c: any) => n + (c?.type === "thinking" && typeof c.thinking === "string" ? c.thinking.length : 0), 0);
  return Math.round(chars / CHARS_PER_TOKEN);
}

export function stallText(turns: number): string {
  return `Your last ${turns} long stretches of reasoning changed no file. Reasoning that long is cut off before it reaches a ` +
    "conclusion, so the next turn starts the same question again. Stop deriving. Write in one sentence what you have " +
    "established, then take the one action that settles the open question: make the smallest edit and run it, or print the " +
    "value you are guessing at. If two readings of the request remain, build the one its own words support most directly — " +
    "a check or a test will say if it is wrong.";
}

export function registerReasoningStall(pi: any): void {
  const logPath = process.env.STUCK_RESET_LOG || "";
  const log = (s: string) => { if (logPath) { try { appendFileSync(logPath, `[reasoning-stall] ${s}\n`); } catch {} } };
  const edits = new Set<string>(FILE_EDIT_TOOLS);
  let stalled = 0;
  let editedThisTurn = false;

  pi.on("tool_result", (event: { toolName?: string; isError?: boolean }) => {
    try {
      if (edits.has(String(event.toolName ?? "")) && !event.isError) { editedThisTurn = true; stalled = 0; }
    } catch (e) { log(`tool_result ERR ${String(e)}`); }
  });

  pi.on("turn_end", (event: { message?: unknown }) => {
    try {
      const edited = editedThisTurn;
      editedThisTurn = false;
      if (edited || reasoningTokens(event?.message) < LONG_REASONING) return;
      stalled++;
      if (stalled === STALL_LIMIT || (stalled > STALL_LIMIT && (stalled - STALL_LIMIT) % STALL_AGAIN === 0)) {
        log(`TELL after ${stalled} long no-edit turns`);
        pi.sendUserMessage(stallText(stalled));
      }
    } catch (e) { log(`turn_end ERR ${String(e)}`); }
  });

  log(`loaded reasoning-stall. long=${LONG_REASONING} limit=${STALL_LIMIT}`);
}
