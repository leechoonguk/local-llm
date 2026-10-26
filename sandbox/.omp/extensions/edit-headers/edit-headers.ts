/**
 * Edit headers — 쉼표 범위 헤더(`PUT N,M:`, `CUT N,M`)를 OMP 의 정식 범위 `N.=M` 으로 바꾼다.
 *
 * 측정(decks/harness-history §12): 10셀 `edit` 981회 중 370회가 거부됐고 그중 180회가 "payload line has no preceding hunk header" 였고,
 * 그중 111건이 쉼표 범위(`PUT 66,78:`, `PUT 66,78.=66:`, `CUT 66,78 @r`)나 `CUT N:M` 이었다(재생 시 103건이 통과). 같은 거부를 14회 연속
 * 되풀이한 세션이 있었다. OMP 는 `-`·`.`·공백 구분자를 이미 같은 범위로 받으므로, 쉼표를 그 목록에 더하는 것과 같다.
 *
 * 바꾸는 것은 헤더 줄(줄 머리 `PUT`/`CUT`)뿐이다 — 본문(`+` 행)은 건드리지 않는다. 시작이 끝보다 큰 범위나 다른 모양은
 * 그대로 두어 OMP 의 진단을 받게 한다.
 */
// @ts-expect-error — Node builtin, not project-compiled
import { appendFileSync } from "node:fs";

// `PUT 66,78:` · `PUT 66,78.=66:` · `PUT 66, 78 @r` · `CUT 66,78`. 끝 번호 뒤 구분자+번호는 그 번호가 시작·끝과 같을 때만
// 버린다(되풀이일 뿐이다), 번호 없는 꼬리 구분자(`65,69.:`)도 버린다 — 다른 번호면 뜻을 짐작하지 않고 그대로 둔다. OMP 처럼 머리 공백을 허용하고 CRLF 를 견딘다.
const COMMA_RANGE = /^([ \t]*)(PUT|CUT)[ \t]+([1-9]\d*)[ \t]*,[ \t]*([1-9]\d*)(?:[ \t]*[-.=…]+[ \t]*([1-9]\d*)?)?(?=[ \t]*(?::|@|\r?$))/;
// `CUT 66:78` — CUT 은 본문이 없어 콜론이 범위 구분자일 수밖에 없다. PUT 의 `N:` 는 본문 헤더라 바꾸지 않는다.
const CUT_COLON_RANGE = /^([ \t]*)CUT[ \t]+([1-9]\d*)[ \t]*:[ \t]*([1-9]\d*)(?=[ \t]*(?:@|\r?$))/;

export function normalizeHeaders(input: string): { text: string; fixed: number } {
  let fixed = 0;
  const lines = input.split("\n").map((line) => {
    const comma = COMMA_RANGE.exec(line);
    if (comma) {
      const [, lead, verb, start, end, tail] = comma;
      if (Number(start) <= Number(end) && (tail === undefined || tail === start || tail === end)) {
        fixed++;
        return `${lead}${verb} ${start}.=${end}${line.slice(comma[0].length)}`;
      }
      return line;
    }
    const colon = CUT_COLON_RANGE.exec(line);
    if (colon && Number(colon[2]) <= Number(colon[3])) {
      fixed++;
      return `${colon[1]}CUT ${colon[2]}.=${colon[3]}${line.slice(colon[0].length)}`;
    }
    return line;
  });
  return { text: lines.join("\n"), fixed };
}

export function registerEditHeaders(pi: any): void {
  const logPath = process.env.STUCK_RESET_LOG || "";
  const log = (s: string) => { if (logPath) { try { appendFileSync(logPath, `[edit-headers] ${s}\n`); } catch {} } };
  pi.on("tool_call", (event: { toolName?: string; input?: Record<string, unknown> }) => {
    try {
      if (event.toolName !== "edit" || typeof event.input?.input !== "string") return undefined;
      const { text, fixed } = normalizeHeaders(event.input.input);
      if (!fixed) return undefined;
      log(`normalized ${fixed} comma range header(s)`);
      return { input: { ...event.input, input: text } };
    } catch (e) { log(`tool_call ERR ${String(e)}`); return undefined; }
  });
}
