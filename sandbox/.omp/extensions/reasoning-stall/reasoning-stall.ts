/**
 * Reasoning stall — 마지막 파일 편집 성공 이후 "긴 추론 + 편집 없음" 턴을 세고, 턴 끝에 사용자 역할로 말한다.
 *
 * 측정(decks/harness-history): 두 코더에서 같은 모양의 실패가 났다. 화면 하나를 추론 안에서 통째로 설계하던 세션은 11턴 중
 * 8턴이 추론 상한에 닿았고 한 줄도 쓰지 않았다. 자기 테스트 셋을 초록으로 못 만든 세션은 마지막 29턴 중 8턴이 상한에 닿았는데,
 * 여덟 번 모두 같은 가설("허용 목록이 적용되지 않는다")을 같은 문장으로 되풀이했다. 상한에 닿은 턴은 결론 없이 읽기 하나만 내고
 * 끝나므로 다음 턴이 같은 물음을 처음부터 다시 푼다.
 *
 * 세는 단위는 "마지막 파일 편집 성공 이후, 파일을 고치지 않은 긴 추론 턴"이다. 긴 턴은 추론이 LONG_REASONING 토큰 이상이거나,
 * 다른 턴과 같은 천장(세션 최댓값 ± CEILING_SLACK)에서 잘린 턴이다. 턴마다 min(1, 추론/LONG_REASONING) 만큼 쌓는다 —
 * 상한이 LONG_REASONING 보다 높으면 긴 턴 하나가 1 이라 예전과 같고, 낮으면 잘린 턴이 그 비율만큼만 쌓인다. 상한 값은 설정에서
 * 읽지 않고 세션에서 관찰한다. 측정(decks/harness-history): 상한을 1024 로 내린 판에서 이 장치가 1500 문턱에 묶여
 * 한 번도 말하지 않았고, 한 세션이 1023 토큰에서 잘린 턴 16번 동안 한 줄도 쓰지 않고 정체 판정으로 끝났다.
 * STALL_LIMIT 에 닿을 때와 그 뒤 STALL_AGAIN 만큼 더 쌓일 때마다 한 번 말한다. 사이의 짧은 턴은 세지도 지우지도 않는다(같은 고리 안의 읽기다).
 *
 * 말로 안 되면 읽기를 막는다. 측정(decks/harness-history): 알림 세 번을 받은 세션이 매 턴 "충분하다, 이제 쓴다"로 추론을 시작하고도
 * 추론 끝에서 "하나만 더 확인하고" 읽기를 내 30턴 동안 한 줄도 쓰지 않았다(읽은 것이 98k 까지 쌓였다). 그래서 STALL_BLOCK 번째부터는
 * 읽기만 하는 호출(read·grep·glob, 셸의 읽기 명령)을 실행하지 않고 돌려보낸다 — 편집이 한 번 성공하면 풀린다. 무언가를 실행해
 * 관찰하는 호출(make·테스트·스크립트)은 막지 않는다: 고치는 중에 필요한 것은 그쪽이다.
 *
 * 읽기를 막아도 안 되면 추론을 끈다. 측정(decks/harness-history): 읽기가 네 번 막힌 세션이 매 턴 "이제 쓴다"로 시작해 열 개 파일의
 * 설계를 처음부터 다시 풀다가 상한에서 잘렸고, 잘린 턴은 또 읽기를 냈다 — 쓰기 0 으로 끝났다. 앞 턴의 추론은 컨텍스트에 남아
 * 있으므로(모델에게 다시 실린다) 모자란 것은 생각이 아니라 행동이다. 그래서 읽기를 막는 동안에는 다음 요청을 추론 없이 보낸다 —
 * 편집이 한 번 성공하면 추론이 돌아온다. 요청 본문이 Responses 모양(`input` 배열)일 때만 표준 필드 `reasoning.effort` 를 "none" 으로
 * 둔다. 다른 모양의 요청은 건드리지 않는다(모르는 필드를 거절하는 서버가 있다).
 *
 * 압축이 끝나면 처음부터 다시 센다. 측정(decks/harness-history): 읽기가 막힌 채 압축된 세션이 추론 없는 28턴(1분) 동안 막힌 읽기만
 * 되풀이했다 — 압축으로 읽은 내용이 사라졌으니 제 파일을 다시 읽으려던 것이고, 그 읽기는 필요한 읽기다.
 */
// @ts-expect-error — Node builtin, not project-compiled
import { appendFileSync } from "node:fs";
import { FILE_EDIT_TOOLS } from "../../hooks/lib/hook-mutating-tools.ts";

const LONG_REASONING = 1500;   // 한 턴의 추론이 이만큼(토큰)이면 길다
const CEILING_SLACK = 8;       // 상한에서 잘린 턴은 상한보다 몇 토큰 적게 찍힌다(2048 상한에서 2040~2047)
const STALL_LIMIT = 2;         // 편집 없이 긴 추론 턴이 이만큼 쌓이면 말한다
const STALL_AGAIN = 3;         // 말한 뒤에도 이만큼 더 쌓일 때마다 다시 말한다
const STALL_BLOCK = 4;         // 이만큼 쌓이면 편집이 나올 때까지 읽기만 하는 호출을 돌려보낸다
const CHARS_PER_TOKEN = 4;     // 사용량이 추론 토큰을 싣지 않을 때 thinking 글자 수로 어림한다
const READ_TOOLS = new Set(["read", "grep", "glob", "ls", "anchor_grep"]);
const SHELL_READERS = /(^|[\s;|&(])(cat|sed|head|tail|grep|rg|awk|less|more|wc|nl|ls|find)\s/;
const SHELL_RUNNERS = /(^|[\s;|&(])(make|python3?|pytest|node|npm|npx|pnpm|uv|docker|curl|git|tsc|ruff|mypy)\s/;

/** 읽기만 하는 호출인가 — 무언가를 실행해 관찰하는 셸 명령은 아니다. */
export function onlyReads(toolName: string, input: unknown): boolean {
  if (READ_TOOLS.has(toolName)) return true;
  if (toolName !== "bash") return false;
  const command = String((input as { command?: unknown } | null)?.command ?? "");
  return SHELL_READERS.test(command) && !SHELL_RUNNERS.test(command);
}

/** 추론 없이 보낼 요청 본문 — Responses 모양이 아니면 null(그대로 보낸다). */
export function withoutReasoning(payload: unknown): Record<string, unknown> | null {
  if (!payload || typeof payload !== "object" || !Array.isArray((payload as { input?: unknown }).input)) return null;
  const p = payload as Record<string, unknown>;
  const reasoning = p.reasoning && typeof p.reasoning === "object" ? (p.reasoning as Record<string, unknown>) : {};
  return { ...p, reasoning: { ...reasoning, effort: "none" } };
}

export function blockText(turns: number): string {
  return `Not run: ${turns} long stretches of reasoning have passed without an edit, so more reading is not what is missing. ` +
    "Write the file you have already designed now — a first version that is wrong in places is the fastest way to learn " +
    "what the checks and the compiler say. Reading works again after your next successful edit; running something " +
    "(a test, a build, `make check-changed`) is not blocked.";
}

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
  let stalled = 0;       // 쌓인 무게 — 긴 턴 하나가 많아야 1
  let turns = 0;         // 무게를 쌓은 턴 수(알림 문구에 쓴다)
  let nextTell = STALL_LIMIT;
  let editedThisTurn = false;
  let ceiling = 0;       // 세션에서 본 가장 긴 추론
  let atCeiling = 0;     // 그 천장 근처에서 끝난 턴 수 — 둘 이상이면 천장은 상한이다

  pi.on("tool_result", (event: { toolName?: string; isError?: boolean }) => {
    try {
      if (edits.has(String(event.toolName ?? "")) && !event.isError) { editedThisTurn = true; stalled = 0; turns = 0; nextTell = STALL_LIMIT; }
    } catch (e) { log(`tool_result ERR ${String(e)}`); }
  });

  pi.on("tool_call", (event: { toolName?: string; input?: unknown }) => {
    try {
      if (stalled < STALL_BLOCK || !onlyReads(String(event.toolName ?? ""), event.input)) return undefined;
      log(`BLOCK read after ${turns} long no-edit turns`);
      return { block: true, reason: blockText(turns) };
    } catch (e) { log(`tool_call ERR ${String(e)}`); return undefined; }
  });

  pi.on("session_compact", () => {
    if (stalled > 0) log(`RESET at compaction after ${turns} long no-edit turns`);
    stalled = 0; turns = 0; nextTell = STALL_LIMIT;
  });

  pi.on("before_provider_request", (event: { payload?: unknown }) => {
    try {
      if (stalled < STALL_BLOCK) return undefined;
      const quiet = withoutReasoning(event?.payload);
      if (quiet) log(`QUIET request after ${turns} long no-edit turns`);
      return quiet ?? undefined;
    } catch (e) { log(`before_provider_request ERR ${String(e)}`); return undefined; }
  });

  pi.on("turn_end", (event: { message?: unknown }) => {
    try {
      const edited = editedThisTurn;
      editedThisTurn = false;
      const reasoning = reasoningTokens(event?.message);
      if (reasoning > ceiling + CEILING_SLACK) { ceiling = reasoning; atCeiling = 1; }
      else if (reasoning > 0 && reasoning >= ceiling - CEILING_SLACK) atCeiling++;
      const cut = atCeiling >= 2 && reasoning >= ceiling - CEILING_SLACK;
      if (edited || (reasoning < LONG_REASONING && !cut)) return;
      stalled += Math.min(1, reasoning / LONG_REASONING);
      turns++;
      if (stalled >= nextTell) {
        nextTell += STALL_AGAIN;
        log(`TELL after ${turns} long no-edit turns`);
        pi.sendUserMessage(stallText(turns));
      }
    } catch (e) { log(`turn_end ERR ${String(e)}`); }
  });

  log(`loaded reasoning-stall. long=${LONG_REASONING} limit=${STALL_LIMIT} ceiling-aware`);
}
