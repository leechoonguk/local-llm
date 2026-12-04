/**
 * Verdict route — 검사 소스(`.omp/hooks/`)를 쓰기 없이 거듭 읽는 구간을 세고, 턴 끝에 사용자 역할로 한 번 말한다.
 *
 * 측정(decks/harness-history): 한 코더는 14세션에서 검사 소스를 192회 읽었고(다른 코더는 같은 하네스에서 6회), 두 세션은
 * 55회·24회를 읽으며 한 줄도 쓰지 않고 끝났다. 추론 기록의 계기는 한 가지였다 — 규칙 문서만으로 판정을 확신하지 못할 때
 * 검사를 돌리는 대신 소스를 읽어 판정을 예측했다. 한 번 열면 옆 검사로 번졌다(한 파일 13회).
 *
 * 막지 않는다 — 하네스를 고쳐 달라는 요청에서는 검사 소스가 일감이다. 세는 단위는 "마지막 파일 편집 성공 이후 검사 소스를
 * 읽은 호출 수"이고, READ_LIMIT 번째와 그 뒤 READ_AGAIN 번마다 한 번씩 말한다. 파일 편집이 성공하면 다시 센다.
 * 검사를 실행하는 호출(`make check-…`, `node .omp/hooks/…`)은 읽기가 아니다.
 */
// @ts-expect-error — Node builtin, not project-compiled
import { appendFileSync } from "node:fs";
import { FILE_EDIT_TOOLS } from "../../hooks/lib/hook-mutating-tools.ts";

const READ_LIMIT = 3;   // 쓰기 없이 검사 소스를 이만큼 읽으면 말한다
const READ_AGAIN = 6;   // 말한 뒤에도 이만큼 더 읽을 때마다 다시 말한다
const CHECK_SOURCES = ".omp/hooks";
const SHELL_READERS = /(^|[\s;|&(])(cat|sed|head|tail|grep|rg|awk|less|more|wc|nl)\s/;

export function readsCheckSource(toolName: string, input: unknown): boolean {
  const text = JSON.stringify(input ?? {});
  if (!text.includes(CHECK_SOURCES)) return false;
  if (toolName === "read" || toolName === "grep" || toolName === "anchor_grep") return true;
  if (toolName !== "bash") return false;
  return SHELL_READERS.test(String((input as { command?: unknown } | null)?.command ?? ""));
}

export function routeText(reads: number): string {
  return `You have opened check sources under \`${CHECK_SOURCES}/\` ${reads} times since your last edit. ` +
    "A check's verdict comes from running it, not from reading it: write the smallest version of the change and run " +
    "`make check-changed` — a failure names the file, the rule and what to change, in seconds. " +
    "Keep reading check sources only if the request is to change the harness itself.";
}

export function registerVerdictRoute(pi: any): void {
  const logPath = process.env.STUCK_RESET_LOG || "";
  const log = (s: string) => { if (logPath) { try { appendFileSync(logPath, `[verdict-route] ${s}\n`); } catch {} } };
  const edits = new Set<string>(FILE_EDIT_TOOLS);
  let reads = 0;
  let owed: string | null = null;

  pi.on("tool_result", (event: { toolName?: string; input?: unknown; isError?: boolean }) => {
    try {
      const name = String(event.toolName ?? "");
      if (edits.has(name)) {
        if (!event.isError) { reads = 0; owed = null; }
        return;
      }
      if (!readsCheckSource(name, event.input)) return;
      reads++;
      if (reads === READ_LIMIT || (reads > READ_LIMIT && (reads - READ_LIMIT) % READ_AGAIN === 0)) {
        owed = routeText(reads);
        log(`TELL after ${reads} check-source reads`);
      }
    } catch (e) { log(`tool_result ERR ${String(e)}`); }
  });

  pi.on("turn_end", () => {
    try { if (owed) { pi.sendUserMessage(owed); owed = null; } } catch (e) { log(`turn_end ERR ${String(e)}`); }
  });

  log(`loaded verdict-route. limit=${READ_LIMIT}`);
}
