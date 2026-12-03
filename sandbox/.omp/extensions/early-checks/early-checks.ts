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
 *
 * 빨강 나이: 모델이 돌린 검증에서 같은 실패(실패 테스트 노드 id, 또는 check-changed 의 같은 FAIL 줄)가 `RED_AGE_RUNS` 회
 * 이상·`RED_AGE_MS` 이상 이어지면 그 실패마다 한 번, 사용자 역할 메시지로 원인 쪽 사실부터 보라고 말한다. 측정
 * (decks/harness-history): 시간 초과 넷이 같은 부류였다 — 자기가 대본을 쓴 테스트의 빨강을 45~56분 쫓으며 check-changed 를
 * 한 번도 돌리지 않았다. 툴 결과 꼬리에 붙이던 `[test loop]` diff 알림은 발화 열네 번에 행동 변화가 없어 걷어냈고, 사용자
 * 역할 메시지는 따름률이 82~92% 였다. 메시지는 checkpoint 권유와 같은 경로(`pi.sendUserMessage`, 턴 끝)로 낸다 — 턴 안의
 * 남은 툴 호출을 끊지 않는다. 문구는 세 갈래다 — 테스트 노드면 기대값·실패 메시지·diff 를(이 세션이 더한 테스트면 먼저 이미 통과하는 이웃 테스트에서 다시
 * 출발하라고), 커버리지 문턱이면 빠진 줄이 도달
 * 가능한지를, 그 밖의 검사 FAIL 줄이면 그 검사의 규칙 절과 "요구 문서가 이름을 고정했으면 문서가 이긴다" 를 말한다(발화 넷 중
 * 셋이 검사 FAIL 이었고, 한 세션은 검사 처방을 따라 문서가 고정한 메서드를 `_` 로 개명했다).
 */
// @ts-expect-error — Node builtin, not project-compiled
import { spawn, spawnSync } from "node:child_process";
// @ts-expect-error — Node builtin, not project-compiled
import { appendFileSync, readFileSync } from "node:fs";
// @ts-expect-error — Node builtin, not project-compiled
import { join } from "node:path";
import { FILE_EDIT_TOOLS } from "../../hooks/lib/hook-mutating-tools.ts";
import { hostEnv, resolveProjectRoot } from "../../hooks/lib/hook-project-root.ts";

// 뒤 실행 사이 최소 간격. 환경변수는 실 런타임 확인용(짧게 줄여 한 세션 안에서 발화를 본다).
const INTERVAL_MS = Number(process.env.EARLY_CHECKS_INTERVAL_MS ?? "") >= 0 && process.env.EARLY_CHECKS_INTERVAL_MS
  ? Number(process.env.EARLY_CHECKS_INTERVAL_MS) : 4 * 60_000;
const MAX_LINES = 12;            // 한 번에 붙이는 FAIL 줄 수
// `[test loop]` diff 길이 — 함수(`testLoopText`)는 남기고 배선은 끊었다(행동 변화 0, 근거: decks/harness-history).
const DIFF_LINES = 60;
// 빨강 나이 문턱: 같은 실패가 이만큼의 검증 실행과 이만큼의 시간을 넘겨 이어지면 한 번 말한다. 5분 — 막힌 세션은 같은 실패를
// 12분 쫓았고 그 사이 이 신호가 없었다. 신호는 막힘 판정보다 먼저 닿아야 한다(decks/harness-history).
// 실행 2회 — 처음 본 실행과 5분 뒤 다시 본 실행. 3회일 때 커버리지 빨강이 15분 늦게 닿았다: 그 사이 모델은 좁은 단위 테스트만
// 돌려 같은 빨강을 다시 볼 실행이 없었다(decks/harness-history).
const RED_AGE_RUNS = 2;
const RED_AGE_MS = 5 * 60_000;
// 모델이 돌린 검증 명령 — 테스트(make test·test-fast·pytest·vitest)와 check-changed.
const VERIFY_CMD_RE = /\b(?:test-fast|pytest|vitest|check-changed)\b|\bmake\b[^|;&]*\btest\b/;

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
    (fails.some((l) => l.startsWith("lint:") && l.includes("[*]")) ? "Lint lines marked [*] are fixed for you by `make -C backend fix`.\n" : "") +
    "Fix these now, before building more on the same files — they are the rules the closing gate grades.";
}

/** 테스트 실행 출력의 실패 노드 id(`tests/x.py::test_a[p]`). */
export function failedNodes(output: string): string[] {
  return [...new Set([...output.matchAll(/^(?:FAILED|ERROR)\s+(\S+\.py::\S+)/gm)].map((m) => m[1]))];
}

/** 고친 테스트가 거듭 실패할 때 붙이던 알림 — diff 가 비면(이 세션이 고치지 않은 파일) null. 배선은 끊었다(빨강 나이로 대체). */
export function testLoopText(node: string, times: number, diff: string): string | null {
  if (!diff.trim()) return null;
  const lines = diff.split("\n");
  const shown = lines.slice(0, DIFF_LINES).join("\n") + (lines.length > DIFF_LINES ? `\n… (${lines.length - DIFF_LINES} more lines)` : "");
  return `\n\n[test loop] \`${node}\` has failed ${times} times, and this session changed its test file. At HEAD this test passed ` +
    "against the code at HEAD, so the cause is in what changed — your edit of the test (below) or of the code it calls. " +
    "If your edit changed what the test expects, check that the task asks for that behaviour before changing production code to fit it; " +
    "if it does not, restore the expectation, and put the new behaviour in a new test of its own.\n" +
    `git diff HEAD -- ${node.split("::")[0]}:\n${shown}\n`;
}

/**
 * 같은 실패가 오래 이어질 때의 사용자 역할 메시지. 테스트 노드면 증상(빨간 줄)을 다시 고치기 전에 원인에 가까운 사실 — 요구
 * 문서의 기대값, 실패 메시지 전문, 이 세션의 diff — 을 먼저 보고, 범위 밖 계층을 파기 전에 check-changed 로 전체 그림을 보게
 * 한다. 검사 FAIL 줄이면 그 문장이 가리키는 파일·규칙 절을 열어 처방대로 고치되, 요구 문서가 그 이름·시그니처를 고정했으면
 * 문서가 이긴다고 말한다 — 검사의 "아무도 부르지 않는다/자기 클래스만 부른다" 처방이 문서가 고정한 이름을 개명시킨 세션이 있었다.
 */
const COVERAGE_FAIL = /Required test coverage|Coverage failure|coverage of \d+% not reached/i;
// 라이브러리 안을 들여다보는 호출 — 설치 소스(파이썬 가상환경·node_modules 의 패키지, 점으로 시작하는 캐시·bin 은 아니다)를 읽거나
// `python -c` 로 객체의 속성을 캔다. 측정(decks/harness-history): 보관 세션 420개에서 세 번 이상은 에이전트 역할 세션 102개 중 47, 나머지 세션 318개 중
// 9 였고, 에이전트 역할의 최근 세션 13개은 세 번 미만 세션 3개이 평균 16분, 이상 세션 10개이 29분이었다 — 전부 "우리 코드가 라이브러리에 무엇을
// 넘겼는가" 를 컴파일된 객체에서 찾던 구간이다.
const LIBRARY_SOURCE = /site-packages\/|node_modules\/(?!\.)/;
const OBJECT_PROBE = /python[0-9.]*["']? -c[\s\S]*(?:\b(?:dir|help|vars)\(|inspect\.|__dict__|__closure__)/;
export const LIBRARY_READS_FIRST = 3;
export const LIBRARY_READS_EVERY = 12;

export function readsLibrary(tool: string, input: string): boolean {
  return LIBRARY_SOURCE.test(input) || (tool === "bash" && OBJECT_PROBE.test(input));
}

/**
 * 라이브러리 안을 거듭 들여다볼 때 그 결과에 붙이는 말. 하지 말라는 말만으로는 모자랐다 — 측정(decks/harness-history): 빨간 테스트가 있을
 * 때만, 통과하는 형제를 복사하라고만 말하던 판에서 형제가 없는 단언(함수가 빌더에 넘기는 것)을 쓰던 세션이 테스트를 지워 빨강을 없앤 뒤
 * 다시 설치 소스로 돌아가 막힘 판정까지 갔다. 그래서 빨강과 묶지 않고 횟수로 세고, 대신할 방법 둘(더블이 본 것, 모듈의 이름을 감싸 기록한
 * 인자)을 말한다.
 */
export function dependencySourceText(count: number): string {
  return `\n\n[library internals] This session has now read a library's installed source or probed its objects ${count} times. ` +
    "If that is to write a test: a test here reaches a library only through this project's own entry points and test doubles — an " +
    "assertion fitted to the library's internals (its graph nodes, closures, middleware attributes) checks the library, not the " +
    "requirement, and its compiled objects do not give back what this project handed them. Assert it where this project makes the " +
    "call instead: drive the code through its test double and read what the double was offered, the way the passing tests beside it " +
    "do; or, for what a function hands a builder, wrap the name the module under test calls — `monkeypatch.setattr(<that module>, " +
    '"<name>", <a function that records its arguments and calls the real one>)` — and assert on the recorded arguments. ' +
    "Stop reading here and write the test that way.";
}

export function redAgeText(failure: string, runs: number, minutes: number, origin: TestOrigin = "untouched", sibling: string | null = null): string {
  const head = `\`${failure.slice(0, 200)}\` has been failing for ${minutes} minutes, across ${runs} of your verification runs. `;
  // 커버리지 문턱: 빠진 줄이 도달 가능한지부터 — 측정(decks/harness-history): 15분 빨강이던 한 줄은 바로 앞에서 스스로 예외를 던지는
  // 함수 뒤의 분기였다. 그런 줄을 덮으려고 테스트를 거듭 늘렸다.
  if (COVERAGE_FAIL.test(failure)) {
    return head + "Start from whether each missing line can be reached at all — the `path:line` lines at the end of the " +
      "`make check-changed` output name them and the function around them. If nothing calls that function, or the code before the " +
      "line raises on its own so the branch never runs, delete the branch instead of adding tests; if it can be reached, call it " +
      "directly from a test of that layer (`make -C backend test-fast t=<the test file> m=<the module>` lists the lines still unreached).";
  }
  if (!failure.includes("::")) {
    return head + "The same check FAIL has persisted: open the file and the rule section the FAIL sentence points at, and fix it the way " +
      "that prescription says — but where the requirement document fixes that name or signature, the document wins: wire the callers " +
      "to the fixed name and remove the duplicate you made, instead of renaming or deleting it.";
  }
  // 이 세션이 더한 테스트: 대본을 라이브러리에 맞춰 디버그하지 말고 이미 통과하는 이웃 테스트에서 다시 출발한다 — 측정
  // (decks/harness-history): 자기 흐름 테스트를 새로 쓴 세션이 이 알림 뒤에도 라이브러리 소스를 읽으며 막혔고, 같은 파일의 형제 테스트는
  // 막힘 판정 직전에야 열었다. 형제의 픽스처·대본은 이미 코드와 라이브러리의 실제 동작에 맞는다. "멈춰라" 만 말한 첫 판은 모델이
  // 요구서가 시킨 테스트를 통째로 지웠다 — 지우지 말고 몸통만 이웃에서 다시 짜라고 말한다.
  const fresh = origin === "added"
    ? "This test is one you added — keep it, the requirement asks for what it checks; do not delete it or weaken its assertions. " +
      "Stop debugging its body against the code or its libraries: open " +
      (sibling ? `\`${sibling}\` — the existing test in that file that already passes against the same code and is closest to this one — ` :
        "the nearest existing test that already passes against the same code (same file, or the sibling test file), ") +
      "copy its setup, the way it reaches the code and the way it asserts, " +
      "and change only what the requirement changes — its fixtures and scripted replies already match how the code behaves. "
    : origin === "changed" ? changedText(failure.split("::")[0]) : "";
  return head + fresh + "Work from the facts closest to the cause, not the symptom: recount the expected value from the requirement document, " +
    "read the full failure message (including the inputs the test helpers recorded), and look at the diff of the files this " +
    "session changed. Before digging into layers outside your scope or library source, run `make check-changed`.";
}

/**
 * 원래 있던 테스트를 이 세션이 고쳤고 그것이 빨강 — HEAD 의 몸통은 HEAD 의 코드에 맞아 통과했다. 측정(decks/harness-history): 제품은
 * 레퍼런스 전부 통과인데 새 하위 에이전트가 더한 모델 호출만큼 대본을 늘리지 못한 기존 흐름 테스트(IndexError)를 18분 쫓다 막혔다.
 * 끊어 둔 `[test loop]` 의 "기대를 되돌려라" 는 요구가 기대를 바꾸는 과제에서 틀리므로, 되돌리지 말고 통과한 몸통에서 다시 출발하라고 한다.
 */
function changedText(path: string): string {
  return `This test passed at HEAD against the code at HEAD, and this session changed both — \`git show HEAD:./backend/${path}\` holds ` +
    "the body that passed. Stop debugging its fixtures or scripted replies against the code or its libraries: start again from that " +
    "passing body and add exactly what the requirement adds to the code's behaviour (a scripted reply for each new model call, a new " +
    "name in an expected list, a new seeded row), nothing else. ";
}

/**
 * 이번 검증 실행에 실패가 없을 때 그 실패를 지울 수 있는가 — 그 실패 자체를 다시 돌린 실행만 지운다. 검사 FAIL 줄은 check-changed 가,
 * 테스트 노드는 그 노드를 고른 실행·그 파일 전체·스위트 전체가 지운다. 같은 파일의 다른 노드만 고른 실행(`t=tests/x.py::other`)이나
 * `-k` 로 좁힌 실행은 지우지 않는다 — 막힌 세션에서 그런 초록이 시계를 두 번 되돌려 신호가 한 번도 나가지 않았다(decks/harness-history).
 */
export function clears(failure: string, command: string): boolean {
  if (/\bcheck-changed\b/.test(command)) return true;
  if (!failure.includes("::")) return false;
  const [path, ...rest] = failure.split("::");
  const file = path.split("/").pop() as string;
  const node = `${file}::${rest.join("::").replace(/\[.*$/, "")}`;
  if (new RegExp(`${node.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?!\\w)`).test(command)) return true;
  if (/::|(?:^|\s)-k(?:\s|=)/.test(command)) return false;
  return command.includes(file) || (/\bmake\b[^|;&]*\btest(?:-cov)?\b/.test(command) && !/\bt=/.test(command));
}

/**
 * 빨강을 지울 자격이 있는 실행인가 — 성공 종료이고, 테스트 실행이면 `N passed` 요약이 보이고 failed/errors 가 없다.
 * "실패 줄이 안 보임"은 근거가 아니다: `| head -50`·`| grep` 으로 거른 출력과 테스트를 안 돈 `make -v` 가 같은 노드의
 * 33분 빨강을 세 번 지워 신호가 한 번도 나가지 않았다(decks/harness-history).
 */
export function cleanRun(text: string, isError: boolean, command: string): boolean {
  if (isError) return false;
  if (/\bcheck-changed\b/.test(command)) return failLines(text).length === 0;
  return /\b\d+ passed\b/.test(text) && !/\b\d+ (?:failed|errors?)\b/.test(text);
}

/** FAIL 줄이 지목한 파일의 이름 — 줄 머리의 `경로: …`(없으면 빈 문자열). */
export function failFile(line: string): string {
  const m = /^([\w./@-]+\.\w+):/.exec(line.trim());
  return m ? (m[1].split("/").pop() as string) : "";
}

/** 검사 실행 시점인가 — 진행 중이 아니고, 간격이 지났고, 그 사이 파일 편집이 있었으면. */
export function due(state: { running: boolean; lastRun: number; editsSince: number }, now: number): boolean {
  return !state.running && state.editsSince > 0 && now - state.lastRun >= INTERVAL_MS;
}

/**
 * 실패 노드(`tests/x.py::test_y[...]`)가 이 세션이 더한 테스트인가 — 커밋된 판(HEAD)에 그 파일이 없거나 그 함수 정의가 없으면 그렇다.
 * 노드 경로는 백엔드 기준이라 `backend/` 아래에서 찾는다. git 을 못 부르거나 저장소 밖이면 더한 것이 아니라고 본다(문구만 일반형으로 남는다).
 */
export function addedInSession(failure: string, root = resolveProjectRoot()): boolean {
  const [path, ...rest] = failure.split("::");
  const name = (rest.pop() ?? "").replace(/\[.*$/, "");
  if (!path || !name) return false;
  const shown = spawnSync("git", ["show", `HEAD:./backend/${path}`], { cwd: root, encoding: "utf-8" });
  // 커밋된 판에 파일이 없을 때만 "더한 파일" — git 밖의 복제 트리 같은 다른 실패는 판정하지 않는다.
  if (shown.error || shown.status !== 0) return /does not exist in|exists on disk, but not in/.test(String(shown.stderr ?? ""));
  return !new RegExp(`def ${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\(`).test(shown.stdout);
}

/**
 * 이 세션이 더한 실패 테스트에 가장 가까운 기존 테스트 — 같은 파일의 커밋된 판(HEAD)에 있던 `def test_*` 중 이름 낱말이 가장 많이 겹치는 것을
 * `이름 (경로:줄)` 로 준다. 측정(decks/harness-history): "가장 가까운 기존 테스트를 열어라" 를 받은 에이전트 역할 세션이 형제를 열지 않고
 * 기록된 호출 위치(`model.seen[4]`)를 디버그 출력으로 쫓다 막혔다 — 레퍼런스의 같은 시나리오 테스트는 형제처럼 저장된 단계를 읽어 그 코드에서 통과했다.
 * 같은 파일이 HEAD 에 없거나 git 을 못 부르면 null(문구는 일반형).
 */
export function nearestPassingTest(failure: string, root = resolveProjectRoot()): string | null {
  const [path, ...rest] = failure.split("::");
  const name = (rest.pop() ?? "").replace(/\[.*$/, "");
  if (!path || !name) return null;
  const shown = spawnSync("git", ["show", `HEAD:./backend/${path}`], { cwd: root, encoding: "utf-8" });
  if (shown.error || shown.status !== 0) return null;
  const words = (n: string) => new Set(n.replace(/^test_/, "").split("_").filter((w) => w.length > 2));
  const want = words(name);
  let best: string | null = null;
  let score = 0;
  for (const m of String(shown.stdout).matchAll(/^(?:async )?def (test_\w+)\(/gm)) {
    const got = [...words(m[1])].filter((w) => want.has(w)).length;
    if (got > score) { score = got; best = m[1]; }
  }
  if (best === null) return null;
  let line = "";
  try {
    const now = readFileSync(join(root, "backend", path), "utf-8").split("\n");
    const at = now.findIndex((l: string) => new RegExp(`def ${best}\\(`).test(l));
    if (at >= 0) line = `:${at + 1}`;
  } catch {}
  return `${best} (${path}${line})`;
}

/** 실패 노드의 출처 — 이 세션이 더한 테스트, 원래 있던 것을 이 세션이 고친 테스트(작업 트리의 파일이 HEAD 와 다르다), 그 밖. */
export type TestOrigin = "added" | "changed" | "untouched";
export function testOrigin(failure: string, root = resolveProjectRoot()): TestOrigin {
  if (addedInSession(failure, root)) return "added";
  const path = failure.split("::")[0];
  // `git diff` 는 저장소 밖에서 --no-index 로 떨어져 1 을 돌려준다 — 상태 0 이 확인되는 porcelain 으로 본다.
  const st = spawnSync("git", ["status", "--porcelain", "--", `backend/${path}`], { cwd: root, encoding: "utf-8" });
  return !st.error && st.status === 0 && /^ ?M/m.test(st.stdout) ? "changed" : "untouched";
}

export function registerEarlyChecks(pi: any, run: () => Promise<string> = runChecks, clock: () => number = Date.now,
  origin: (failure: string) => TestOrigin = testOrigin, sibling: (failure: string) => string | null = nearestPassingTest): void {
  const logPath = process.env.STUCK_RESET_LOG || "";
  const log = (s: string) => { if (logPath) { try { appendFileSync(logPath, `[early-checks] ${s}\n`); } catch {} } };
  const edits = new Set<string>(FILE_EDIT_TOOLS);
  const state = { running: false, lastRun: clock(), editsSince: 0 };
  let seen = new Set<string>();
  let pending: { fails: string[]; total: number } | null = null;
  // 빨강 나이: 실패마다 처음 본 시각과 그 실패가 나온 검증 실행 수. 한 번 말한 실패는 세션 끝까지 다시 말하지 않는다.
  const reds = new Map<string, { first: number; runs: number }>();
  const aged = new Set<string>();
  let owedAge: string | null = null;
  // 라이브러리 안을 들여다본 호출 수 — 세 번째에, 그 뒤로는 열두 번마다 방법을 말한다(압축 뒤에도 다시 닿게).
  let libraryReads = 0;
  // 검사가 시작된 뒤 고친 파일(이름) — 그 파일을 지목한 FAIL 줄은 이미 낡았을 수 있다. 실측(세션 6개): 알림 줄의 최대 30% 가
  // 전달 직전에 고친 파일을 가리켰고, 둘은 방금 채운 리비전에 "upgrade() 가 비었다, 지워라" 를 말했다.
  const touched = new Set<string>();

  pi.on("tool_result", (event: any) => {
    try {
      const name = String(event.toolName ?? "");
      if (edits.has(name) && !event.isError) {
        state.editsSince++;
        const path = String(event.input?.path ?? event.input?.file_path ?? "").replace(/#.*$/, "");
        if (path) touched.add(path.split("/").pop() as string);
      }
      // 모델이 직접 돌린 check-changed 는 그 출력이 곧 최신 상태다 — 이미 본 위반으로 센다.
      if (name === "bash" && /\bcheck-changed\b/.test(String(event.input?.command ?? ""))) {
        seen = new Set(failLines(textOf(event.content)));
        state.lastRun = clock();
        state.editsSince = 0;
        pending = null;
      }
      const command = String(event.input?.command ?? "");
      if (name === "bash" && VERIFY_CMD_RE.test(command)) {
        const text = textOf(event.content);
        const now = clock();
        const failing = new Set([...failedNodes(text), ...(/\bcheck-changed\b/.test(command) ? failLines(text) : [])]);
        if (cleanRun(text, !!event.isError, command)) for (const key of [...reds.keys()]) if (!failing.has(key) && clears(key, command)) reds.delete(key);
        // 커버리지 문턱은 전수 실행만 다시 보인다 — 그 사이의 부분 실행(`test-fast m=`·단일 노드)도 빨강을 못 지운 실행으로 센다. 측정
        // (decks/harness-history): 문턱 빨강을 처음 본 뒤 부분 실행 30여 회 동안 셈이 1 에 머물러 알림이 27분 뒤 막힘 판정 직전에야 나갔다.
        for (const key of reds.keys()) if (COVERAGE_FAIL.test(key) && !failing.has(key)) failing.add(key);
        for (const key of failing) {
          const r = reds.get(key) ?? { first: now, runs: 0 };
          r.runs++;
          reds.set(key, r);
          if (!owedAge && !aged.has(key) && r.runs >= RED_AGE_RUNS && now - r.first >= RED_AGE_MS) {
            aged.add(key);
            const from = key.includes("::") ? origin(key) : "untouched";
            owedAge = redAgeText(key, r.runs, Math.round((now - r.first) / 60_000), from, from === "added" ? sibling(key) : null);
            log(`red age: ${key.slice(0, 80)} runs=${r.runs}`);
          }
        }
      }
      if (readsLibrary(name, JSON.stringify(event.input ?? {}))) {
        libraryReads++;
        if (libraryReads >= LIBRARY_READS_FIRST && (libraryReads - LIBRARY_READS_FIRST) % LIBRARY_READS_EVERY === 0) {
          log(`library reads: ${libraryReads}`);
          const content = Array.isArray(event.content) ? event.content : [];
          return { content: [...content, { type: "text", text: dependencySourceText(libraryReads) }] };
        }
      }
      if (due(state, clock())) {
        state.running = true;
        state.lastRun = clock();
        state.editsSince = 0;
        touched.clear();
        run().then((out) => {
          const now = failLines(out);
          const fresh = unseen(now, seen);
          seen = new Set(now);
          pending = fresh.length ? { fails: fresh, total: now.length } : null;
          log(`run: ${now.length} FAIL, ${fresh.length} new`);
        }).catch((e) => log(`run ERR ${String(e)}`)).finally(() => { state.running = false; });
      }
      if (pending) {
        const stale = pending.fails.filter((l) => touched.has(failFile(l)));
        // 낡았을 수 있는 줄은 버리고 본 것에서도 지운다 — 다음 검사에 여전히 빨가면 그때 새 위반으로 온다.
        for (const l of stale) seen.delete(l);
        const fresh = pending.fails.filter((l) => !stale.includes(l));
        pending = fresh.length ? { ...pending, fails: fresh } : null;
      }
      if (!pending) return undefined;
      // progress_note 의 결과는 곧 리셋이 지운다 — 거기 붙인 FAIL 은 모델이 못 보고, 이미 본 것으로 쳐져 다시 오지도 않았다
      // (실측: 세션 6개, 8회, FAIL 66줄). 리셋 뒤 첫 결과까지 들고 간다.
      if (name === "progress_note") return undefined;
      const text = noticeText(pending.fails, pending.total);
      log(`notice: ${pending.fails.length} new FAIL appended to ${name}`);
      pending = null;
      const content = Array.isArray(event.content) ? event.content : [];
      return { content: [...content, { type: "text", text }] };
    } catch (e) { log(`tool_result ERR ${String(e)}`); return undefined; }
  });

  // 빨강 나이는 턴 끝에 낸다 — 툴 결과 처리 중에 보내면 같은 턴의 남은 툴 호출 앞에 끼어든다.
  pi.on("turn_end", () => {
    try {
      if (!owedAge) return;
      pi.sendUserMessage(owedAge);
      owedAge = null;
    } catch (e) { log(`turn_end ERR ${String(e)}`); }
  });

  log(`loaded early-checks. interval=${INTERVAL_MS / 1000}s`);
}

// ---- helpers (details after the entry point — check-code-layout) ----
function runChecks(): Promise<string> {
  return new Promise((resolve) => {
    const p = spawn("node", [".omp/hooks/lib/hook-changed-checks.ts", "--checks-only"], {
      cwd: resolveProjectRoot(), env: hostEnv(), stdio: ["ignore", "pipe", "pipe"],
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
