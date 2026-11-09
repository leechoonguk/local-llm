/**
 * Repeat guard — 같은 입력으로 연달아 실패한 툴 호출의 세 번째부터 실행하지 않고 막는다.
 *
 * 측정(decks/harness-history §10): 셀 16개(과제 5개)에서 같은 툴·같은 입력의 실패를 3회 이상 잇달아 보낸 구간이 나왔다.
 * 최장은 `write` 에 `content` 없이 58회 연속(오류 "content is required" 를 매번 받음), `edit` 의 같은 헤더 거부 41회 연속
 * (16분)이었다. 피험자가 "I'm stuck in a loop" 라고 쓰고도 같은 호출을 보냈다. 입력이 같으면 결과도 같다 — 막는 것은
 * 실행이 아니라 이미 정해진 실패이고, 막는 사유는 오류 문구와 달라서 복사 고리를 끊는다.
 *
 * 세는 단위는 "마지막 성공 이후 같은 호출을 보낸 횟수"다 — 호출 시점에 센다. 훅이 막은 호출은 omp 가 tool_result 를 내기
 * 전에 끊으므로(첫 차단 확장에서 멈춘다) 결과로 세면 영영 0 이다: 실측(세션 32개)에서 같은 차단 호출 98회 동안 한 번도 발화하지
 * 않았고, 한 세션은 같은 docker·eval 호출을 10·50·39회 보내며 마지막 12분을 썼다. 이 확장은 pre 훅보다 먼저 불리므로 막힌
 * 호출도 본다. 어떤 툴이든 성공하면(파일이 바뀌었거나 새 사실을 읽었다) 전부 다시 센다. 툴 종류를 가리지 않는다.
 *
 * 결과를 아직 기다리는 호출은 "실패"가 아니다. 한 턴의 병렬 호출은 결과보다 호출이 먼저 다 오므로, 같은 턴에 보낸 같은 호출은
 * 세지 않는다 — 실측(r7): 한 배치의 같은 read 다섯 개 중 앞 둘이 성공했는데 셋이 "already failed 2 times" 로 막혔다.
 * 결과 없이 턴을 넘긴 호출은 훅이 막은 것이므로 그때부터 실패로 센다.
 *
 * 성공해도 새 사실이 없는 반복이 있다 — 실측(r10): 한 세션이 같은 `python -c inspect.getsource(...)` 를 44턴 잇달아 보내
 * 같은 출력(소요 시간 줄만 다름)을 받으며 11분을 썼고 시간 초과로 끝났다. 셀 28개를 훑으면 이런 구간(같은 호출·같은 출력 3회 이상
 * 연속)은 6번이었고 전부 헛돈 구간이었다. 그래서 직전 결과와 같은 호출이 같은 출력을 REPEAT_LIMIT 번 잇달아 받았으면 다음
 * 같은 호출도 막는다. 사이에 다른 호출이 하나라도 끝나면 다시 센다. 출력 비교에서 소요 시간·시각 숫자와 실행마다 새로 뽑는
 * 식별자(uuid·객체 주소)는 뺀다.
 *
 * 막는 사유는 툴 결과로만 닿는다 — 실측(r15·r19, 두 세션): 같은 호출 하나만 든 턴이 23·38번 막히며 8.4·9분을 썼고 리셋 두 번을
 * 넘어 이어졌다. 그래서 다른 호출이 끝나기 전에 같은 호출을 BLOCK_TELL 번째 막으면, 그 호출마다 세션에 한 번 사용자 역할
 * 메시지(턴 끝, early-checks 빨강 나이와 같은 경로)로 접근을 바꾸라고 말한다.
 */
// @ts-expect-error — Node builtin, not project-compiled
import { appendFileSync } from "node:fs";

const REPEAT_LIMIT = 2;      // 같은 입력으로 이만큼 연달아 실패하면 다음 같은 호출을 막는다
const ERROR_PREVIEW = 600;   // 사유에 다시 보여 줄 직전 오류의 길이
const BLOCK_TELL = 3;        // 다른 호출이 끝나기 전에 같은 호출을 이만큼 막으면 사용자 역할로 한 번 말한다

export function callKey(toolName: string, input: unknown): string {
  return `${toolName}\u0000${stableJson(input)}`;
}

export function blockReason(toolName: string, failures: number, error: string): string {
  const last = error.length > ERROR_PREVIEW ? `${error.slice(0, ERROR_PREVIEW)}…` : error;
  const was = last ? `The last error was:\n${last}\n` : "Each time it was refused before it ran — the refusal names the route that does run.\n";
  return `Not run: this exact \`${toolName}\` call already failed ${failures} times in a row with the same input. ` +
    was +
    "Sending it again cannot succeed. Change the call itself — supply what the error says is missing or wrong, " +
    "or reach the same goal another way (read the current state first, or split a large change into smaller calls).";
}

export function sameOutputReason(toolName: string, times: number): string {
  return `Not run: this exact \`${toolName}\` call already returned the same output ${times} times in a row — that output is above. ` +
    "Running it again shows nothing new. Act on what it showed, or ask a different question " +
    "(another command, another file, or a narrower search).";
}

export function blockedLoopText(toolName: string, times: number): string {
  return `The same \`${toolName}\` call has now been refused ${times} times in a row without running, and nothing else ran in between. ` +
    "Stop sending it. Say in one sentence what you expected it to show, then get that fact another way — a different command, " +
    "a file read, or the test output you already have — or move on to the next unfinished deliverable.";
}

export function registerRepeatGuard(pi: any): void {
  const logPath = process.env.STUCK_RESET_LOG || "";
  const log = (s: string) => { if (logPath) { try { appendFileSync(logPath, `[repeat-guard] ${s}\n`); } catch {} } };
  const failed = new Map<string, number>();   // 마지막 성공 이후 같은 호출이 오류로 끝난 횟수
  const lastError = new Map<string, string>();
  let blocked = 0;
  let turn = 0;
  // 키는 모델이 보낸 원래 입력으로 만든다 — 다른 확장이 tool_call 에서 입력을 고치면 tool_result 의 입력은 고친 쪽이라
  // 결과 쪽에서 다시 만들면 두 키가 어긋난다. 호출 id 로 이어 준다.
  const keys = new Map<string, string>();
  const pending = new Map<string, number[]>(); // 결과를 기다리는 호출 — 보낸 턴 번호
  const sentAt = new Map<string, number>();     // 호출 id → 보낸 턴
  let same = { key: "", out: "", turn: -1, times: 0 }; // 마지막으로 끝난 성공 호출과 같은 출력이 잇단 횟수
  const blocks = new Map<string, number>();     // 마지막으로 실행된 호출 이후 같은 호출을 막은 횟수
  // 막은 호출도 omp 가 오류 tool_result 를 낸다 — 그 결과로 위 횟수를 지우면 셋째 차단에 닿지 못한다(decks/harness-history).
  const blockedIds = new Set<string>();
  const told = new Set<string>();
  let owed: string | null = null;
  const block = (name: string, key: string, reason: string, id: string | undefined) => {
    if (id) blockedIds.add(id);
    const n = (blocks.get(key) ?? 0) + 1;
    blocks.set(key, n);
    if (n >= BLOCK_TELL && !told.has(key) && !owed) { told.add(key); owed = blockedLoopText(name, n); log(`TELL ${name} after ${n} blocks`); }
    return { block: true, reason };
  };

  pi.on("tool_call", (event: { toolName?: string; toolCallId?: string; input?: unknown }) => {
    try {
      const name = String(event.toolName ?? "");
      const key = callKey(name, event.input);
      if (event.toolCallId) { keys.set(event.toolCallId, key); sentAt.set(event.toolCallId, turn); }
      if (key === same.key && same.times >= REPEAT_LIMIT) {
        blocked++;
        log(`BLOCK #${blocked} ${name} after ${same.times} identical outputs`);
        return block(name, key, sameOutputReason(name, same.times), event.toolCallId);
      }
      const waiting = pending.get(key) ?? [];
      const n = (failed.get(key) ?? 0) + waiting.filter((t) => t < turn).length;
      if (n < REPEAT_LIMIT) { pending.set(key, [...waiting, turn]); return undefined; }
      blocked++;
      log(`BLOCK #${blocked} ${name} after ${n} identical unsuccessful calls`);
      return block(name, key, blockReason(name, n, lastError.get(key) ?? ""), event.toolCallId);
    } catch (e) { log(`tool_call ERR ${String(e)}`); return undefined; }
  });

  pi.on("tool_result", (event: any) => {
    try {
      const id = String(event.toolCallId ?? "");
      const key = keys.get(id) ?? callKey(String(event.toolName ?? ""), event.input);
      keys.delete(id);
      if (!blockedIds.delete(id)) blocks.clear();
      const at = sentAt.get(id) ?? turn;
      sentAt.delete(id);
      const waiting = pending.get(key) ?? [];
      if (waiting.length > 1) pending.set(key, waiting.slice(1)); else pending.delete(key);
      if (!event.isError) {
        failed.clear(); lastError.clear(); pending.clear();
        const out = withoutTimings(textOf(event.content));
        // 한 턴의 병렬 호출은 같은 출력이어도 한 번으로 센다
        if (key === same.key && out === same.out) { if (at > same.turn) same = { ...same, turn: at, times: same.times + 1 }; }
        else same = { key, out, turn: at, times: 1 };
        return;
      }
      same = { key: "", out: "", turn: -1, times: 0 };
      failed.set(key, (failed.get(key) ?? 0) + 1);
      lastError.set(key, textOf(event.content));
    } catch (e) { log(`tool_result ERR ${String(e)}`); }
  });

  pi.on("turn_end", () => {
    turn++;
    try { if (owed) { pi.sendUserMessage(owed); owed = null; } } catch (e) { log(`turn_end ERR ${String(e)}`); }
  });

  log(`loaded repeat-guard. limit=${REPEAT_LIMIT}`);
}

// ---- helpers (details after the entry point — check-code-layout) ----
function textOf(content: unknown): string {
  if (!Array.isArray(content)) return String(content ?? "");
  return content.map((c: any) => (typeof c?.text === "string" ? c.text : "")).join("\n").trim();
}

function withoutTimings(text: string): string {
  return text
    // 실행마다 새로 뽑는 식별자(uuid·객체 주소)도 시각과 같다 — `Created vehicle id: <uuid4>` · `object at 0x…` 만 다른 같은 bash 가
    // 6·6·7연속(생성 13분)으로 막히지 않았다(decks/harness-history). 개수·상태 같은 맨 숫자는 뜻이 있으므로 남긴다.
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, "<id>")
    .replace(/\b0x[0-9a-f]+\b/gi, "<addr>")
    // 파이썬 logging 은 밀리초를 쉼표로 적는다(`20:59:29,221`) — 같은 bash 19연속이 줄마다 다른 출력으로 보여 막히지 않았다(decks/harness-history).
    .replace(/\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}([.,]\d+)?Z?/g, "<time>")
    .replace(/\b\d{1,2}:\d{2}:\d{2}\b/g, "<time>")
    .replace(/\d+(\.\d+)?\s*(ms|s|sec|secs|seconds?)\b/g, "<dur>")
    // 되읽기 알림의 "N calls ago" 는 호출마다 하나씩 는다 — 같은 범위 read 12연속이 매번 다른 출력으로 보여 막히지 않았다(decks/harness-history).
    .replace(/\b\d+ calls? ago\b/g, "<n> calls ago");
}

function stableJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stableJson).join(",")}]`;
  if (v && typeof v === "object") {
    return `{${Object.keys(v as object).sort().map((k) => `${JSON.stringify(k)}:${stableJson((v as any)[k])}`).join(",")}}`;
  }
  return JSON.stringify(v) ?? "null";
}
