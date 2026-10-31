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
 * 같은 테스트가 거듭 빨갛고 그 테스트 파일을 이 세션이 고쳤으면, `TEST_LOOP_AT` 번째 실패에 HEAD 대비 그 파일의 diff 를
 * 붙인다. 측정(세션 39개 중 8개, 시간 초과 둘 포함): 고친 테스트의 같은 노드가 5회 이상 실패하는 동안 모델은 제품 코드를
 * 그 기대에 맞춰 고쳤다 — HEAD 의 테스트는 HEAD 의 코드에서 통과했으므로, 무엇이 바뀌었는지가 곧 진단이다.
 */
// @ts-expect-error — Node builtin, not project-compiled
import { spawn, spawnSync } from "node:child_process";
// @ts-expect-error — Node builtin, not project-compiled
import { appendFileSync } from "node:fs";
import { FILE_EDIT_TOOLS } from "../../hooks/lib/hook-mutating-tools.ts";
import { hostEnv, resolveProjectRoot } from "../../hooks/lib/hook-project-root.ts";

// 뒤 실행 사이 최소 간격. 환경변수는 실 런타임 확인용(짧게 줄여 한 세션 안에서 발화를 본다).
const INTERVAL_MS = Number(process.env.EARLY_CHECKS_INTERVAL_MS ?? "") >= 0 && process.env.EARLY_CHECKS_INTERVAL_MS
  ? Number(process.env.EARLY_CHECKS_INTERVAL_MS) : 4 * 60_000;
const MAX_LINES = 12;            // 한 번에 붙이는 FAIL 줄 수
// 고친 테스트의 같은 노드가 이만큼 실패하면 diff 를 한 번 붙인다. 되풀이는 하지 않는다 — 실측(r8·r9): 같은 노드에 3회마다
// 다시 붙인 같은 diff 5회가 행동을 한 번도 바꾸지 못했고 컨텍스트만 썼다.
const TEST_LOOP_AT = 3;
const DIFF_LINES = 60;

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

/** 고친 테스트가 거듭 실패할 때 붙일 알림 — diff 가 비면(이 세션이 고치지 않은 파일) null. */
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

/** FAIL 줄이 지목한 파일의 이름 — 줄 머리의 `경로: …`(없으면 빈 문자열). */
export function failFile(line: string): string {
  const m = /^([\w./@-]+\.\w+):/.exec(line.trim());
  return m ? (m[1].split("/").pop() as string) : "";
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
  const nodeFails = new Map<string, number>();
  // 검사가 시작된 뒤 고친 파일(이름) — 그 파일을 지목한 FAIL 줄은 이미 낡았을 수 있다. 실측(r9, 세션 6개): 알림 줄의 최대 30% 가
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
      let loop: string | null = null;
      if (name === "bash" && /\b(?:test-fast|test-cov|pytest)\b/.test(String(event.input?.command ?? ""))) {
        for (const node of failedNodes(textOf(event.content))) {
          const n = (nodeFails.get(node) ?? 0) + 1;
          nodeFails.set(node, n);
          if (!loop && n === TEST_LOOP_AT && existedAtHead(node)) {
            loop = testLoopText(node, n, diffVsHead(`backend/${node.split("::")[0]}`));
          }
        }
        if (loop) log(`test loop notice: ${loop.split("`")[1]}`);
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
      if (!pending && !loop) return undefined;
      // progress_note 의 결과는 곧 리셋이 지운다 — 거기 붙인 FAIL 은 모델이 못 보고, 이미 본 것으로 쳐져 다시 오지도 않았다
      // (실측: 세션 6개, 8회, FAIL 66줄). 리셋 뒤 첫 결과까지 들고 간다.
      if (name === "progress_note") return undefined;
      const extra = [loop, pending ? noticeText(pending.fails, pending.total) : null].filter(Boolean) as string[];
      if (pending) log(`notice: ${pending.fails.length} new FAIL appended to ${name}`);
      pending = null;
      const content = Array.isArray(event.content) ? event.content : [];
      return { content: [...content, ...extra.map((text) => ({ type: "text", text }))] };
    } catch (e) { log(`tool_result ERR ${String(e)}`); return undefined; }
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

/** 그 테스트 함수가 HEAD 에도 있었는가 — 새로 쓴 테스트에는 "HEAD 에서 통과했다" 가 성립하지 않는다. */
function existedAtHead(node: string): boolean {
  const [file, ...rest] = node.split("::");
  const fn = (rest.at(-1) ?? "").replace(/\[.*$/, "");
  const r = spawnSync("git", ["show", `HEAD:./backend/${file}`], { cwd: resolveProjectRoot(), encoding: "utf-8" });
  return r.status === 0 && new RegExp(`\\bdef ${fn}\\(`).test(String(r.stdout ?? ""));
}

function diffVsHead(path: string): string {
  const r = spawnSync("git", ["diff", "HEAD", "--", path], { cwd: resolveProjectRoot(), encoding: "utf-8" });
  return r.status === 0 ? String(r.stdout ?? "") : "";
}

function textOf(content: unknown): string {
  if (!Array.isArray(content)) return String(content ?? "");
  return content.map((c: any) => (typeof c?.text === "string" ? c.text : "")).join("\n");
}
