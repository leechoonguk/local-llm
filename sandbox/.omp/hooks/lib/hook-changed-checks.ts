/**
 * Changed checks — 바뀐 경로를 덮는 `make check-*` 만 고른다(`make check-changed`).
 *
 * 작업 중 검증은 단위로 한다: 바뀐 pytest·`make lint`·`make typecheck`·해당 `make check-*`.
 * 그런데 "해당"을 모델이 고르면 빠진다 — 모델가 check 일곱 개를 골라 돌리고도
 * `check-backend-tests` 를 빠뜨려, 새 엔티티 라우트가 API 테스트 없이 넘어간 실측이 있다
 * (decks/harness-history). post 훅은 편집마다 돌지 않으므로(config.yml `disabledExtensions`)
 * 루트에만 있는 검사는 작업 중 아무 신호도 내지 않는다.
 *
 * 고르는 기준은 훅이 이미 선언한 범위다: 각 post 훅의 `touchesPath`/`touchesStrict` 접두사
 * (`check-omp-hooks` 가 선언을 강제한다)가 바뀐 파일 하나라도 덮으면 그 검사를 돈다.
 * `// hook-scope: global` 훅도 돈다 — 단 `check-verify` 는 뺀다: 백엔드·프런트 전체 스위트이고,
 * 테스트는 모델가 바뀐 단위로 이미 돌린다. 범위를 읽지 못한 훅은 보수적으로 넣는다.
 *
 * 바뀐 서브트리(backend/·frontend/)의 `lint`·`typecheck` 도 함께 돈다. 실측: 마감 두 조건(바뀐 pytest 초록 +
 * check-changed 초록)을 채우고 스스로 끝낸 세션이 루트 게이트에서 lint 12건으로 빨갰다 — 세션에서 `make lint` 는
 * 0회였다. 마감 조건 2 가 lint·typecheck 까지 덮어야 "둘 다 초록" 이 게이트의 초록과 같은 뜻이 된다.
 *
 * 마지막으로 백엔드 파이썬이 바뀌었으면 백엔드 스위트 전체를 커버리지 문턱(100%)째 돈다(`make -C backend test`).
 * 예전에는 바뀐 모듈을 직접 import 하는 테스트만 골라 문턱 없이 돌렸는데, 두 가지가 빠졌다: HTTP 로만 닿는 경로
 * (라우터 → 서비스 → 저장소)의 테스트, 그리고 새 코드의 커버리지. 실측(하네스 이력): 마감 두 조건을 채우고 스스로 끝낸
 * 세션이 루트 게이트에서 "커버리지 99 < 100" 하나로 빨간 경우가 작업 세 종류(파생 표·에이전트 역할·새 리소스)에 걸쳐 다섯 번 나왔다 —
 * 빠진 줄은 전부 그 세션이 새로 쓴 분기였다. 스위트는 병렬로 ~20초라 매번 돌아도 싸고, 그래야 "check-changed 초록" 이
 * 채점 게이트의 백엔드 초록과 같은 뜻이 된다.
 *
 * 서브트리 단계(lint·typecheck·스위트)는 그 서브트리를 읽는 내용이 마지막 초록 이후 그대로면 건너뛴다. 실측(세션 9개):
 * check-changed 는 세션마다 8~23회 불렸고, 그중 절반 이상은 직전 호출 뒤 백엔드 파이썬 편집이 없었는데도 스위트를 다시 돌았다
 * (회당 ~35초, 한 세션에서 21회). 내용이 같으면 결과도 같으므로 이건 검증을 줄이는 게 아니라 같은 답을 다시 계산하지 않는 것이다.
 * 열쇠는 HEAD + 다른 서브트리를 뺀 작업 트리 변경 전부(추적 파일 diff + 추적 안 된 파일 내용)라, 백엔드 테스트가 읽는
 * `api/*.http` 같은 바깥 파일이 바뀌어도 다시 돈다. 초록만 기억한다 — 빨간 결과는 매번 다시 돌아 그대로 보여 준다.
 */

// @ts-expect-error — Node builtin, not project-compiled
import { spawn, spawnSync } from "node:child_process";
// @ts-expect-error — Node builtin, not project-compiled
import { createHash } from "node:crypto";
// @ts-expect-error — Node builtin, not project-compiled
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync, writeSync } from "node:fs";
// @ts-expect-error — Node builtin, not project-compiled
import { availableParallelism } from "node:os";
// @ts-expect-error — Node builtin, not project-compiled
import { join } from "node:path";
import { resolveProjectRoot } from "./hook-project-root.ts";

const projectRoot = resolveProjectRoot();
const postDir = join(projectRoot, ".omp", "hooks", "post");

/** 전체 스위트 — 바뀐 단위의 테스트로 대신한다. */
const EXCLUDED = new Set(["check-verify"]);

const SCOPE_RE = /touches(?:Path|Strict)\(\s*event\s*,\s*\[([^\]]*)\]/g;

/** 작업 트리에서 바뀐 파일(프로젝트 루트 기준). git 이 없으면 null — 그때는 전부 돈다. */
export function changedFiles(root: string): string[] | null {
  const tracked = spawnSync("git", ["diff", "--name-only", "--relative", "HEAD"], { cwd: root, encoding: "utf-8" });
  const untracked = spawnSync("git", ["ls-files", "--others", "--exclude-standard"], { cwd: root, encoding: "utf-8" });
  if (tracked.status !== 0 || untracked.status !== 0) return null;
  return [...tracked.stdout.split("\n"), ...untracked.stdout.split("\n")].filter((l) => l.trim());
}

/** 바뀐 백엔드 파이썬 파일의 ruff 위반(`backend/<path>:줄:열: 코드 문구`). venv 가 없으면 빈 목록. */
export function lintLines(files: string[] | null, root: string): string[] {
  const ruff = join(root, "backend", ".venv", "bin", "ruff");
  const py = (files ?? []).filter((f) => /^backend\/(?:app|tests|alembic)\/.+\.py$/.test(f) && existsSync(join(root, f))).map((f) => f.slice(8));
  if (!py.length || !existsSync(ruff)) return [];
  const r = spawnSync(ruff, ["check", "--output-format=concise", ...py], { cwd: join(root, "backend"), encoding: "utf-8" });
  return String(r.stdout ?? "").split("\n").filter((l) => /^\S+:\d+:\d+: /.test(l)).map((l) => `backend/${l.trim()}`);
}

/**
 * 바뀐 백엔드 파이썬 파일의 pyright 오류(`backend/<path>:줄:열 - error: …`). 파일 몇 개면 1초 안팎이다.
 * 실측(decks/harness-history, 에이전트 역할 작업): 툴 객체를 선언 자리에 넘긴 타입 오류를 pyright 는 1초 만에 그 줄로 짚는데,
 * 이른 검사에 typecheck 가 없고 세션은 typecheck 를 한 번도 돌리지 않아 증상만 보고 13분을 쫓았다.
 */
export function typeLines(files: string[] | null, root: string): string[] {
  const pyright = join(root, "backend", ".venv", "bin", "pyright");
  const py = (files ?? []).filter((f) => /^backend\/(?:app|tests)\/.+\.py$/.test(f) && existsSync(join(root, f))).map((f) => f.slice(8));
  if (!py.length || !existsSync(pyright)) return [];
  const r = spawnSync(pyright, py, { cwd: join(root, "backend"), encoding: "utf-8" });
  return String(r.stdout ?? "").split("\n").filter((l) => / - error: /.test(l))
    .map((l) => `backend/${l.trim().replace(`${join(root, "backend")}/`, "")}`);
}

/** 훅 하나의 선언 범위. 전역이면 "global", 읽지 못하면 null. */
export function hookScope(source: string): string[] | "global" | null {
  // 줄 머리의 주석만 표식이다 — 문자열 안의 같은 글자(check-omp-hooks 의 오류 문구)에 걸려 4.2초짜리 검사가 매번 끼어 돌았다(decks/harness-history).
  if (/^\s*\/\/\s*hook-scope:\s*global\b/m.test(source)) return "global";
  const prefixes: string[] = [];
  for (const m of source.matchAll(SCOPE_RE)) {
    for (const lit of m[1].matchAll(/["']([^"']+)["']/g)) prefixes.push(lit[1]);
  }
  return prefixes.length ? prefixes : null;
}

/** 바뀐 파일을 덮는 검사 이름들(`check-<name>`), 파일 이름 순. */
export function selectChecks(files: string[] | null): string[] {
  const picked: string[] = [];
  for (const f of readdirSync(postDir).sort()) {
    if (!f.startsWith("check-") || !f.endsWith(".ts")) continue;
    const name = f.replace(/\.ts$/, "");
    if (EXCLUDED.has(name)) continue;
    const scope = hookScope(readFileSync(join(postDir, f), "utf-8"));
    if (files === null || scope === null || scope === "global") picked.push(name);
    else if (files.some((p) => scope.some((pre) => p.includes(pre)))) picked.push(name);
  }
  return picked;
}

/** 백엔드 스위트를 돌아야 하는가 — `backend/` 아래 파이썬(앱·테스트·마이그레이션)이 하나라도 바뀌었으면. */
export function runsBackendSuite(files: string[] | null): boolean {
  return files === null || files.some((f) => /^backend\/.+\.py$/.test(f));
}

/**
 * 검사 출력을 위반 중심으로 줄인다: 초록 검사(`==> 이름` + PASS 줄)와 make 의 명령 메아리(`node .omp/hooks/post/…`)를 빼고,
 * 끝에 FAIL 줄 전부를 한 번 더 모은다. 실측(세션 58개): 빨간 검사 실행 248회 중 124회는 출력이 길어 도구 결과의 가운데가
 * 생략되면서 FAIL 줄이 모델에게 하나도 보이지 않았다 — 초록 검사 40여 개의 PASS 줄이 위반을 가운데로 밀어낸다.
 * 끝의 요약은 생략·`| tail` 어느 쪽에서도 남는다.
 */
export function compactChecks(output: string): string {
  const kept: string[] = [];
  const fails: string[] = [];
  let passed = 0;
  let red = 0;
  let block: string[] = [];
  const flush = () => {
    if (block.length && block.slice(1).every((l) => /^\s*PASS\b/.test(l) || !l.trim())) passed++;
    else { kept.push(...block); if (block.some((l) => /^\s*FAIL\b/.test(l))) red++; }
    block = [];
  };
  for (const line of output.split("\n")) {
    if (/^node \.omp\/hooks\/post\//.test(line)) continue;
    if (/^==> /.test(line)) { flush(); block = [line]; continue; }
    if (/^\s*FAIL\b/.test(line)) fails.push(line.trim());
    if (block.length) block.push(line); else kept.push(line);
  }
  flush();
  const body = kept.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  const summary = fails.length
    // FAIL 줄 수와 빨간 검사 수를 따로 — 줄 수만 세면 54개 검사에서 "7 FAIL (52 checks green)" 처럼 합이 안 맞았다(decks/harness-history).
    ? `check-changed: ${fails.length} FAIL in ${red || 1} check${red === 1 ? "" : "s"} (${passed} checks green)\n${fails.map((f) => `  ${f}`).join("\n")}`
    : `check-changed: all ${passed} checks green`;
  return `${body ? `${body}\n` : ""}${summary}\n`;
}

/** 서브트리별로 단계를 가르는 디렉터리. */
const SUBTREES = ["backend", "frontend"];

/**
 * 서브트리 단계의 결과를 정하는 내용의 지문 — HEAD + 다른 서브트리를 뺀 작업 트리 변경(추적 파일 diff + 추적 안 된 파일 내용).
 * git 이 없으면 null(그때는 기억하지 않는다).
 */
export function subtreeKey(root: string, subtree: string): string | null {
  return contentKey(root, SUBTREES.filter((d) => d !== subtree).map((d) => `:(exclude)${d}`));
}

/** 작업 트리 전체의 지문 — 마지막으로 check-changed 전체가 초록이었을 때와 같은지 가르는 열쇠. */
export function treeKey(root: string): string | null {
  return contentKey(root, []);
}

/**
 * 바뀐 것이 전부 검증된 채 그대로인가 — 마지막 check-changed 가 전부 초록이었고(검사·lint·typecheck·스위트) 그 뒤 작업 트리가
 * 한 글자도 바뀌지 않았다. 손으로 앱을 띄워 확인하려는 명령을 막을 때 쓴다(pre/strict-command-routing).
 */
export function verifiedUnchanged(root: string): boolean {
  let green: Record<string, string>;
  try { green = JSON.parse(readFileSync(join(root, ".omp", "state", "check-changed.json"), "utf-8")); } catch { return false; }
  if (!green[ALL]) return false;
  return treeKey(root) === green[ALL];
}
/** 캐시에서 "전부 초록"의 지문을 담는 열쇠 — 서브트리 이름과 겹치지 않는다. */
const ALL = "*";

function contentKey(root: string, excludes: string[]): string | null {
  const git = (args: string[], input?: string) => spawnSync("git", args, { cwd: root, encoding: "utf-8", input, maxBuffer: 1 << 28 });
  const head = git(["rev-parse", "HEAD"]);
  const diff = git(["diff", "--binary", "HEAD", "--", ".", ...excludes]);
  // --full-name: hash-object 는 경로를 저장소 최상위 기준으로 읽는다(프로젝트가 하위 디렉터리여도).
  const untracked = git(["ls-files", "--others", "--exclude-standard", "--full-name", "--", ".", ...excludes]);
  if (head.status !== 0 || diff.status !== 0 || untracked.status !== 0) return null;
  const paths = untracked.stdout.split("\n").filter((l: string) => l.trim()).sort();
  const blobs = paths.length ? git(["hash-object", "--stdin-paths"], paths.join("\n") + "\n") : { status: 0, stdout: "" };
  if (blobs.status !== 0) return null;
  return createHash("sha256").update(head.stdout).update(diff.stdout).update(paths.join("\n")).update(blobs.stdout).digest("hex");
}

/** 서브트리마다 마지막으로 초록이었던 지문. 작업이 새로 시작될 때 `.omp/state` 와 함께 지워진다. */
const CACHE_FILE = join(projectRoot, ".omp", "state", "check-changed.json");
function loadGreen(): Record<string, string> {
  try { return JSON.parse(readFileSync(CACHE_FILE, "utf-8")); } catch { return {}; }
}
function saveGreen(green: Record<string, string>): void {
  try { mkdirSync(join(projectRoot, ".omp", "state"), { recursive: true }); writeFileSync(CACHE_FILE, JSON.stringify(green)); } catch { /* 기억 못 하면 다음에 다시 돈다 */ }
}

/** 동기 출력 한 줄 — 자식 단계(stdio inherit)의 출력과 순서가 섞이지 않게(macOS 파이프에서 console.log 는 비동기다). */
function say(line: string): void { writeSync(1, `${line}\n`); }
const MAX_DIAGNOSTICS = 15;
/** 단계 출력에서 판정을 가르는 줄 — pytest 요약(FAILED/ERROR), 커버리지 문턱·빠진 줄, pyright·ruff·tsc·eslint 오류. */
const DIAGNOSTIC = [
  /^(?:FAILED|ERROR) \S/,
  /Coverage failure|Required test coverage of \d+% not reached/,
  /^\S+\.py\s+\d+\s+[1-9]\d*\s+\d+%\s+\S/,
  /\s- error: /,
  /^(?:\S+\.py:\d+:\d+: )?[A-Z]+\d+ (?:\[\*\] )?\S/, // ruff 전체 형식의 머리줄, 또는 concise 한 줄(`make lint`)
  /^\s*--> \S+:\d+:\d+/,
  /^\S+:\d+:\d+ - error TS\d+/,
  /^\s+\d+:\d+\s+error\s/,
];
export function diagnosticLines(output: string): string[] {
  return output.split("\n").map((l) => l.trimEnd()).filter((l) => DIAGNOSTIC.some((re) => re.test(l))).map((l) => l.trim());
}

/**
 * 커버리지 표의 빠진 줄을 소스와 함께 보여 준다 — `app/x.py  40  2  95%  31-32` 는 줄 번호뿐이라, 모델은 그 줄이 무엇인지
 * 다시 읽고 어떤 테스트가 닿을지 추측했다(세션마다 ~20분, 진단 이후에도 그대로). 줄마다 원문과 감싼 함수를 붙이고, 그 함수를
 * 프로젝트 어디서도 부르지 않으면 지울 코드라고 말한다 — 아무도 부르지 않는 분기를 테스트로 덮는 것은 헛일이다.
 */
const ITERATE_HINT = "iterate on one module:";

export function coverageContext(diagnostics: string[], backendDir: string, maxLines = 8): string[] {
  const out: string[] = [];
  for (const row of diagnostics) {
    const m = /^(\S+\.py)\s+\d+\s+[1-9]\d*\s+\d+%\s+(\S.*)$/.exec(row);
    if (!m || out.length >= maxLines) continue;
    let src: string[];
    try { src = readFileSync(join(backendDir, m[1]), "utf-8").split("\n"); } catch { continue; }
    const lines = m[2].split(/,\s*/).flatMap((r) => {
      const [a, b] = r.replace(/->.*/, "").split("-").map(Number);
      return Number.isFinite(a) ? [a, ...(Number.isFinite(b) && b > a ? [b] : [])] : [];
    });
    for (const n of [...new Set(lines)]) {
      if (out.length >= maxLines) break;
      let def = "";
      for (let i = n - 1; i >= 0; i--) { const d = /^\s*(?:async\s+)?def\s+(\w+)/.exec(src[i] ?? ""); if (d) { def = d[1]; break; } }
      const callers = def ? referencesOf(def, backendDir) : -1;
      const note = def ? (callers === 0 ? ` — in ${def}(), which nothing calls: delete it rather than test it` : ` — in ${def}()${reachOf(src, n)}`) : "";
      out.push(`${m[1]}:${n}: ${(src[n - 1] ?? "").trim()}${note}`);
    }
  }
  // 스위트를 다시 돌리지 않고 한 모듈의 커버리지를 보는 길 — 실측: 첫 커버리지 빨강부터 모듈 하나의 커버리지 표를 찾기까지 27분 걸린 세션이
  // 그동안 스위트 전체를 거듭 돌렸다.
  const first = diagnostics.map((r) => /^(\S+\.py)\s+\d+\s+[1-9]\d*\s+\d+%/.exec(r)?.[1]).find(Boolean);
  // 그 층의 테스트로 덮으라고 말한다 — 실측(decks/harness-history, 4판): 스키마 변환 함수의 빠진 줄을 보고 "호출자가 없어서" 라며
  // 요청에 없던 라우터를 만들었다. 레퍼런스는 그 함수를 서비스·스키마 테스트에서 직접 부른다.
  if (first) out.push(`${ITERATE_HINT} make -C backend test-fast t=<the test file> m=${first} (lists its unreached lines, no threshold). Cover them from a test of that layer that calls the function directly — do not add a router or a screen to reach them`);
  return out;
}

/**
 * 빠진 줄에 닿는 길 — 그 줄을 감싼 분기·루프의 머리줄과, 같은 함수에서 그 줄보다 먼저 빠져나가는 가드(`if …: return|raise|continue|break`).
 * 실측(decks/harness-history, 파생 표 세션 53분): 빠진 줄은 `if isbn not in demand: continue` 의 `continue` 한 줄이었고, 모델은 수요가 없는
 * 판 하나만 심은 테스트를 써 놓고 25분 동안 "덮었는데 안 덮인다" 를 조사했다 — 수요가 비면 함수가 그 위의 `if latest_period is None: return`
 * 에서 먼저 끝난다는 것은 줄 번호와 함수 이름만으로는 보이지 않았다. 들여쓰기로만 읽는다(여는 괄호의 닫는 줄은 건너뛴다).
 */
const BLOCK_HEAD = /^(?:if|elif|else|for|async for|while|try|except|finally|with|async with|match|case)\b/;
export function reachOf(src: string[], n: number): string {
  const indentOf = (i: number) => (src[i] ?? "").length - (src[i] ?? "").trimStart().length;
  const skip = (i: number) => { const t = (src[i] ?? "").trim(); return !t || t.startsWith("#") || /^[)\]}]/.test(t); };
  const quote = (i: number) => { const t = (src[i] ?? "").trim(); return `line ${i + 1} \`${t.length > 70 ? `${t.slice(0, 67)}…` : t}\``; };
  /** i 줄을 감싼 머리줄들(안쪽부터)과 함수 정의 줄 — 함수 밖이면 def 는 -1. */
  const ancestors = (i: number): { heads: number[]; def: number } => {
    const heads: number[] = [];
    let cur = indentOf(i);
    for (let j = i - 1; j >= 0; j--) {
      if (skip(j) || indentOf(j) >= cur) continue;
      const t = src[j].trim();
      if (/^(?:async\s+)?def\s/.test(t)) return { heads, def: j };
      if (/^class\s/.test(t)) break;
      if (BLOCK_HEAD.test(t)) heads.push(j);
      cur = indentOf(j);
    }
    return { heads, def: -1 };
  };
  const target = n - 1;
  const { heads, def } = ancestors(target);
  if (def < 0) return "";
  const inside = heads.slice(0, 2).map(quote);
  // 먼저 빠져나가는 가드: 빠진 줄 앞의 `return|raise|continue|break` 중, 그것을 감싼 `if` 가 빠진 줄의 조상이 아니고
  // 그 `if` 의 부모 블록이 빠진 줄의 조상(또는 함수 본문)인 것 — 그 `if` 가 참이면 빠진 줄에 닿기 전에 흐름이 떠난다.
  const onPath = new Set([def, ...heads]);
  const exits: number[] = [];
  for (let j = target - 1; j > def && exits.length < 2; j--) {
    if (skip(j) || !/^(?:return|raise|continue|break)\b/.test(src[j].trim())) continue;
    const guard = ancestors(j);
    const g = guard.heads[0];
    if (g === undefined || onPath.has(g) || exits.includes(g) || !/^(?:if|elif)\b/.test(src[g].trim())) continue;
    const parent = guard.heads[1] ?? guard.def;
    if (onPath.has(parent)) exits.push(g);
  }
  if (!inside.length && !exits.length) return "";
  return `; reached only ${inside.length ? `under ${inside.join(" inside ")}` : "in the function body"}` +
    `${exits.length ? `, and only when ${exits.map(quote).join(" and ")} did not leave first` : ""}`;
}

/** app/·tests/ 에서 이름이 정의 밖에 나오는 횟수(정의 줄 제외). */
function referencesOf(name: string, backendDir: string): number {
  const r = spawnSync("grep", ["-rEn", "--include=*.py", `\\b${name}\\b`, "app", "tests"], { cwd: backendDir, encoding: "utf-8" });
  return (r.stdout ?? "").split("\n").filter((l: string) => l && !new RegExp(`def\\s+${name}\\b`).test(l)).length;
}

/** make 를 뒤에서 돌려 출력(stdout·stderr 섞인 순서 그대로)과 종료코드를 모은다. */
function runMake(args: string[]): Promise<{ status: number; out: string }> {
  return new Promise((done) => {
    const p = spawn("make", args, { cwd: projectRoot });
    let out = "";
    p.stdout.on("data", (b: unknown) => { out += String(b); });
    p.stderr.on("data", (b: unknown) => { out += String(b); });
    p.on("close", (code: number | null) => done({ status: code ?? 1, out }));
  });
}

/** 끝난 make 단계의 출력을 흘리고(동기), 끝에 다시 보일 진단 줄을 남긴다. */
function stageResult(r: { status: number; out: string }): { ok: boolean; diagnostics: string[] } {
  const out = r.out;
  writeSync(1, out);
  if (r.status === 0) return { ok: true, diagnostics: [] };
  const diagnostics = diagnosticLines(out);
  return { ok: false, diagnostics: [...diagnostics, ...coverageContext(diagnostics, join(projectRoot, "backend"))] };
}

if (typeof process !== "undefined" && process.argv[1]?.endsWith("hook-changed-checks.ts")) {
  const files = changedFiles(projectRoot);
  if (files !== null && files.length === 0) {
    say("check-changed: 바뀐 파일이 없다 — 돌릴 검사가 없다");
    process.exit(0);
  }
  const checks = selectChecks(files);
  // 검사 이름은 세지 않고 개수만 — 49개 이름이 첫 줄을 768B 상한에 걸어 잘렸고(decks/harness-history, 23회), `| head` 예산도 먹었다.
  // 이름은 각 검사의 `==> 이름` 머리글과 FAIL 줄이 이미 말한다.
  say(`check-changed: ${files === null ? "git 없음 — 전부" : `바뀐 파일 ${files.length}개`} → ${checks.length}개 검사`);
  // -k: 하나가 빨개도 나머지를 돌려 한 번에 전부 보여 준다. 출력은 그대로 흘린다.
  // -j: 검사들은 서로 독립이라 나란히 돈다 — 실측(백엔드 변경, 검사 38개): 직렬 10.5s → -j8 5.0s.
  // 세션마다 10~15회 불리니 세션당 1~2분이다. 검사가 각자 `==> 이름` 머리글을 찍어 섞여도 읽힌다.
  const jobs = Math.max(2, Math.min(8, availableParallelism()));
  const checksRun = runMake([`-j${jobs}`, "-k", "--no-print-directory", ...checks]);
  // --checks-only: 검사 + 바뀐 파이썬 파일의 ruff·pyright(각 1초 안팎, 스위트 제외) — 작업 중 뒤에서 도는 이른 검사
  // (extensions/early-checks)용. ruff 를 넣은 근거: 75분 동안 check-changed·lint 를 한 번도 안 돌린 세션이 테스트 파일의
  // E501 을 끝까지 몰랐고, 이른 검사는 "0 FAIL" 이라 했다.
  if (process.argv.includes("--checks-only")) {
    const r = await checksRun;
    let status = r.status;
    writeSync(1, compactChecks(r.out));
    const lint = lintLines(files, projectRoot);
    if (lint.length) { writeSync(1, lint.map((l) => `    FAIL: lint: ${l}\n`).join("")); status = status || 1; }
    const types = typeLines(files, projectRoot);
    if (types.length) { writeSync(1, types.map((l) => `    FAIL: typecheck: ${l}\n`).join("")); status = status || 1; }
    process.exit(status);
  }
  // 바뀐 서브트리의 lint·typecheck(-k: lint 가 빨개도 typecheck 까지), 백엔드는 스위트 전체 + 커버리지 문턱 —
  // 채점 게이트가 보는 그대로. 빠진 줄은 term-missing 이 파일·줄 번호로 찍는다. 지문이 마지막 초록과 같으면 건너뛴다.
  // 검사·lint+typecheck·스위트는 서로의 결과를 읽지 않으므로 함께 띄우고, 출력은 끝난 뒤 이 순서대로 낸다.
  // 실측(decks/harness-history, 백엔드 변경 2회): 직렬 39.5초 → 동시 23.4초. check-changed 가 bash 실행 시간의 53% 였다.
  const green = loadGreen();
  const stages = SUBTREES.filter((d) => files === null || files.some((p) => p.startsWith(`${d}/`))).map((d) => {
    const suite = d === "backend" && runsBackendSuite(files);
    const what = suite ? "lint + typecheck + test suite with the coverage gate" : "lint + typecheck";
    const key = subtreeKey(projectRoot, d);
    if (key !== null && green[d] === key) return { d, what, key, suite, parts: null };
    // lint 와 typecheck 도 따로 띄운다 — 어느 쪽이 빨간지 판정 줄이 말해야 한다. 실측(decks/harness-history, 19회): 스위트는 초록이고
    // lint 만 빨간 실행 뒤 모델은 매번 check-changed 전체를 다시 돌렸다.
    const parts: Array<[string, Promise<{ status: number; out: string }>]> = [
      ["lint", runMake(["--no-print-directory", "-C", d, "lint"])],
      ["typecheck", runMake(["--no-print-directory", "-C", d, "typecheck"])],
    ];
    if (suite) parts.push(["test suite", runMake(["--no-print-directory", "-C", d, "test"])]);
    return { d, what, key, suite, parts };
  });
  const r = await checksRun;
  let status = r.status;
  const compact = compactChecks(r.out);
  const checksSummary = compact.slice(compact.lastIndexOf("check-changed: ")).trimEnd();
  const finished = [];
  for (const st of stages) finished.push({ ...st, results: st.parts ? await Promise.all(st.parts.map(([, p]) => p)) : null });
  const stageReds: string[] = [];
  for (const st of finished) {
    const reds = (st.results ?? []).flatMap((res, i) => (res.status === 0 ? [] : [st.parts![i][0]]));
    if (reds.length) stageReds.push(`${st.d} ${reds.join(" + ")}`);
  }
  // 판정을 맨 앞에도 — 모델이 `| head` 로 받으면 끝의 판정이 잘렸다(decks/harness-history, 세션 4개 6회). 모든 단계가 끝난 뒤 내므로 앞에 쓸 수 있다.
  // lint·typecheck 만 빨가면 그 타깃만 돌려 고치라고 같은 줄에 — 끝에 따로 둔 안내는 4회 중 0회 따랐다(decks/harness-history).
  const iterate = stageReds.filter((red) => !red.includes("test suite"))
    .map((red) => { const [d, ...rest] = red.split(" "); return rest.join(" ").split(" + ").map((n) => `make -C ${d} ${n}`).join(" && "); });
  if (status !== 0 || stageReds.length) writeSync(1, `check-changed: RED — ${[...(status !== 0 ? [checksSummary.split("\n")[0].replace(/^check-changed: /, "checks: ")] : []), ...stageReds].join("; ")}` +
    `${iterate.length ? ` — iterate with ${iterate.join(" and ")}, then check-changed once more` : ""}\n`);
  else writeSync(1, "check-changed: green\n");
  writeSync(1, compact);
  const stageDiagnostics: string[] = [];
  for (const { d, what, key, suite, results } of finished) {
    if (!results) {
      say(`check-changed: ${d} ${what} — green, and nothing it reads has changed since that run (skipped)`);
      continue;
    }
    say(`check-changed: ${d} ${what}${suite ? " (uncovered lines are listed by file and line)" : ""}`);
    let ok = true;
    for (const res of results) {
      const st = stageResult(res);
      ok &&= st.ok;
      stageDiagnostics.push(...st.diagnostics);
    }
    if (!ok) { status = 2; delete green[d]; }
    else if (key !== null) green[d] = key;
  }
  // 전부 초록이면 작업 트리 전체의 지문을 남긴다 — 그 뒤 바뀐 것이 없으면 변경은 검증된 채다(verifiedUnchanged).
  const all = status === 0 ? treeKey(projectRoot) : null;
  if (all !== null) green[ALL] = all; else delete green[ALL];
  saveGreen(green);
  // 스위트 출력 뒤에 판정을 한 번 더 — 끝만 보이는 경우(생략·`| tail`)에도 검사 위반과 빨간 단계가 남는다.
  if (status !== 0) {
    writeSync(1, `\n${checksSummary}\n`);
    for (const red of stageReds) writeSync(1, `check-changed: RED — ${red} (see its output above)\n`);
    // 빨간 단계의 진단 줄(실패한 테스트·타입 오류·커버리지 빠진 줄)을 끝에 다시 — 스위트 출력은 길어서 가운데가
    // 생략되고, 실패 테스트 하나가 "커버리지 99%" 로만 보여 50분을 커버리지 탓으로 쓴 세션이 있었다.
    // 다음 동작 안내(test-fast m= 명령)는 상한 밖에 둔다 — 마지막 줄이라 상한·생략에 잘려 커버리지 빨강 4회 중 1회만 보였다.
    const all = [...new Set(stageDiagnostics)];
    const hints = all.filter((l) => l.startsWith(ITERATE_HINT));
    const shown = all.filter((l) => !l.startsWith(ITERATE_HINT));
    for (const line of [...hints, ...shown.slice(0, MAX_DIAGNOSTICS)]) writeSync(1, `  ${line}\n`);
    if (shown.length > MAX_DIAGNOSTICS) writeSync(1, `  … and ${shown.length - MAX_DIAGNOSTICS} more above\n`);
  }
  process.exit(status);
}
