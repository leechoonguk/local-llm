/**
 * Edit headers — OMP 가 받지 못하는 헤더 모양을 뜻이 하나뿐일 때만 정식 모양으로 바꾼다.
 *
 * 측정(decks/harness-history §12): 세션 10개 `edit` 981회 중 370회가 거부됐고 그중 180회가 "payload line has no preceding hunk header" 였고,
 * 그중 111건이 쉼표 범위(`PUT 66,78:`, `PUT 66,78.=66:`, `CUT 66,78 @r`)나 `CUT N:M` 이었다(재생 시 103건이 통과). 같은 거부를 14회 연속
 * 되풀이한 세션이 있었다. OMP 는 `-`·`.`·공백 구분자를 이미 같은 범위로 받으므로, 쉼표를 그 목록에 더하는 것과 같다.
 *
 * 이어서 같은 재생(세션 30개)에서 헤더 끝 `\` 46건(헤더와 본문 줄마다 줄 이음 표시를 붙인 모양 — `PUT 63*:\`, `+import x\`)과
 * `PUT N+1:` 22건("N 행 다음" 삽입)이 전 과제에 나왔다. OMP 가 거부하지 않은 몇 건은 헤더 문자열이 본문으로 파일에 박혔다.
 * 앞 것은 그 헤더와 본문 줄에서 끝 `\` 하나씩을 떼고, 뒤 것은 `PUT >N:` 으로 바꾼다.
 *
 * 바꾸는 것은 헤더 줄(줄 머리 `PUT`/`CUT`)뿐이다 — 본문(`+` 행)은 끝 `\` 가 붙은 헤더 아래에서만 건드린다. 시작이 끝보다 큰 범위나 다른 모양은
 * 그대로 두어 OMP 의 진단을 받게 한다.
 */
// @ts-expect-error — Node builtin, not project-compiled
import { appendFileSync } from "node:fs";

// `PUT 66,78:` · `PUT 66,78.=66:` · `PUT 66, 78 @r` · `CUT 66,78`. 끝 번호 뒤 구분자+번호는 그 번호가 시작·끝과 같을 때만
// 버린다(되풀이일 뿐이다), 번호 없는 꼬리 구분자(`65,69.:`)도 버린다 — 다른 번호면 뜻을 짐작하지 않고 그대로 둔다. OMP 처럼 머리 공백을 허용하고 CRLF 를 견딘다.
const COMMA_RANGE = /^([ \t]*)(PUT|CUT)[ \t]+([1-9]\d*)[ \t]*,[ \t]*([1-9]\d*)(?:[ \t]*[-.=…]+[ \t]*([1-9]\d*)?)?(?=[ \t]*(?::|@|\r?$))/;
// `CUT 66:78` — CUT 은 본문이 없어 콜론이 범위 구분자일 수밖에 없다. PUT 의 `N:` 는 본문 헤더라 바꾸지 않는다.
const CUT_COLON_RANGE = /^([ \t]*)CUT[ \t]+([1-9]\d*)[ \t]*:[ \t]*([1-9]\d*)(?=[ \t]*(?:@|\r?$))/;

// `PUT 305+1:` · `PUT 42+:` — "N 행 다음" 이라는 뜻이다. OMP 의 삽입 `PUT >N:` 으로.
const PLUS_ONE = /^([ \t]*)PUT[ \t]+([1-9]\d*)[ \t]*\+[ \t]*1?(?=[ \t]*(?::|@|\r?$))/;
// 헤더 줄 끝의 `\` — 모델이 줄 이음 표시를 헤더와 본문 줄마다 붙인 모양(`PUT 63*:\`, `+import x\`). 실측 44/53 헌크가
// "본문 전부" 또는 "마지막 줄만 빼고 전부" 였다. 본문은 그 모양일 때만 뗀다(마지막 빼고는 2줄 이상) — `+cmd \` 다음 `+  --x`
// 같은 진짜 줄 이음 하나는 그대로 둔다.
const HEADER_LINE = /^[ \t]*(PUT|CUT)\b/;
const TRAILING_BACKSLASH = /\\(\r?)$/;

export function normalizeHeaders(input: string): { text: string; fixed: number } {
  let fixed = 0;
  const src = input.split("\n");
  const strip = bodyRowsToStrip(src);
  const lines = src.map((raw, i) => {
    let line = raw;
    if (HEADER_LINE.test(line) && TRAILING_BACKSLASH.test(line)) {
      line = line.replace(TRAILING_BACKSLASH, "$1");
      fixed++;
    } else if (strip.has(i)) {
      line = line.replace(TRAILING_BACKSLASH, "$1");
    }
    const plus = PLUS_ONE.exec(line);
    if (plus) {
      fixed++;
      return `${plus[1]}PUT >${plus[2]}${line.slice(plus[0].length)}`;
    }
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
      log(`normalized ${fixed} header(s)`);
      return { input: { ...event.input, input: text } };
    } catch (e) { log(`tool_call ERR ${String(e)}`); return undefined; }
  });
}

/** 끝 `\` 가 붙은 헤더마다 그 본문 줄이 전부(또는 마지막만 빼고 2줄 이상) `\` 로 끝나면 그 줄 번호들을 돌려준다. */
function bodyRowsToStrip(lines: string[]): Set<number> {
  const out = new Set<number>();
  for (let i = 0; i < lines.length; i++) {
    if (!HEADER_LINE.test(lines[i]) || !TRAILING_BACKSLASH.test(lines[i])) continue;
    const rows: number[] = [];
    let j = i + 1;
    for (; j < lines.length && !HEADER_LINE.test(lines[j]) && !lines[j].startsWith("["); j++) {
      if (lines[j].startsWith("+")) rows.push(j);
    }
    const ending = rows.filter((r) => TRAILING_BACKSLASH.test(lines[r]));
    const allButLast = rows.length >= 3 && ending.length === rows.length - 1 && !TRAILING_BACKSLASH.test(lines[rows[rows.length - 1]]);
    if (ending.length === rows.length || allButLast) for (const r of ending) out.add(r);
    i = j - 1;
  }
  return out;
}
