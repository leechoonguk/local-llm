import type { ExtensionAPI } from "@oh-my-pi/pi-coding-agent";
// @ts-expect-error — Node builtin, not project-compiled
import { existsSync, readFileSync } from "node:fs";
// @ts-expect-error — Node builtin, not project-compiled
import { join, relative, resolve } from "node:path";
import { verifiedUnchanged } from "../lib/hook-changed-checks.ts";
import { resolveProjectRoot } from "../lib/hook-project-root.ts";

/**
 * Strict-Command-Routing Pre Hook — 뜻이 하나로 정해지는 명령은 같은 뜻의 프로젝트 명령으로 고쳐 실행하고, 그럴 수
 * 없는 명령만 막는다. 막을 때는 이 저장소에 실제로 있는 출구를 이름으로 댄다.
 *
 * 왜 고쳐 실행하는가(측정, decks/harness-history §10): 세션 32개에서 훅 거절이 툴 오류의 큰 몫이었고, 거절된 턴은 모델이
 * 같은 뜻의 명령을 다시 만드는 데 한 턴 이상을 더 썼다. 그 다음 시도도 자주 틀렸다 — 안내문이 `make test`·`make lint`·
 * `make migrate` 를 루트에서 부르라고 했는데 그 타깃은 backend/ 에만 있어 "No rule to make target" 이 92건 났다.
 * 그래서 규칙은 셋이다.
 *  1. 같은 뜻의 make 타깃이 있는 도구 호출(pytest·ruff·pyright·alembic 의 정해진 하위 명령·npx tsc/eslint)은 그
 *     타깃으로 바꿔 실행한다. 맨 python 은 backend 가상환경의 python 으로 바꾼다.
 *  2. `make <타깃>` 이 그 디렉터리의 Makefile 에 없고 다른 Makefile 한 곳에만 있으면 그쪽에서 실행한다.
 *     `make test t=…` 는 인자를 무시하고 스위트 전체를 돌리므로 `test-fast` 로 바꾼다.
 *     커버리지를 보려는 pytest(`--cov=<모듈>`)는 그 모듈을 `test-fast` 의 `m=` 으로 옮긴다 — `t=` 안에 둔 `--cov` 는
 *     타깃의 커버리지 설정과 겹쳐 표가 사라진다. 실측: 두 세션이 사라진 커버리지 표를 별칭·래퍼 탓으로 보고 strace 까지 25분을 썼다.
 *  3. 파이프로 걸러 보는 make 실행은 출력을 모은 뒤 거르고 make 의 종료코드를 돌려준다. `set -o pipefail` 만 붙이던
 *     시절에는 `| head` 가 앞 명령을 SIGPIPE 로 끊어 초록 실행이 141 로 끝났다(세션 17개 42건).
 * 막는 것: DB 리비전 표를 손으로 고치는 alembic 하위 명령(`stamp` 등)과 docker/psql 직접 실행 — 출구는 `make db-query`·
 * `make db-init`(DB 를 지우고 마이그레이션 파일로 다시 만든다)·`make -C backend migrate-down`. 실측: 꼬인 DB 이력을
 * `alembic stamp` 와 `UPDATE alembic_version` 으로 맞추려다 같은 거절을 99회 받았고, 안내문은 "make <target>" 뿐이었다.
 *
 * 검증이 끝난 뒤 앱을 손으로 띄워 확인하는 명령(서버·개발 서버 기동, 로컬 포트로 보내는 HTTP 요청)도 막는다 — 마지막
 * `make check-changed` 가 전부 초록이고 그 뒤 작업 트리가 그대로일 때만. 실측(decks/harness-history, 세션 110개): 초록 뒤 서버를
 * 띄우고 로그인을 시도한 세션이 7개, 초록 뒤 1.2~7.5분을 썼고 그중 둘은 검사가 초록인 채 시간 제한에 걸렸다. 나머지 세션은 초록 뒤
 * 평균 0.5분 안에 끝났다 — 이 증상이 없는 세션에서는 아무 말도 하지 않는다. 막지 않고 고쳐 줄 같은 뜻의 명령이 없다.
 *
 * 판정은 최상위 명령 조각(`&&`·`||`·`;`·줄바꿈, 인용부호 안은 제외) 단위다. `cd <dir>` 조각은 이후 조각의 작업
 * 디렉터리를 바꾼다. 히어독이 있는 명령은 고치지 않고 차단 판정만 한다(본문을 조각으로 자르면 내용이 바뀐다).
 */

type Routed = { command: string } | { block: string } | null;

const FILTER = /^\s*(?:tail|head|grep|sed|awk|wc|sort|uniq|cut)\b/;
const DB_EXITS =
  "Run SQL with `make db-query q=\"SELECT …\"` (root). To start the database over from the migration files, " +
  "run `make db-init` (root — drops the database, recreates it and applies every revision); to undo only the last " +
  "revision, `make -C backend migrate-down`. Service status and logs: `make ps`, `make logs`; stack: `make up`, `make down`.";

const VERIFIED_STOP =
  "Nothing has changed since `make check-changed` went green, so your change is already verified — the checks, lint, " +
  "typecheck and the backend suite all ran on exactly this tree. Starting the app or calling it by hand adds nothing they " +
  "did not see. If the unit tests covering your last change are green too, the work is finished: reply with a short " +
  "summary of what you changed and end your turn.";

export default function strictCommandRouting(pi: ExtensionAPI): void {
  pi.on("tool_call", (event: { toolName?: string; input?: Record<string, unknown> }) => {
    const tool = String(event.toolName ?? "");
    const input = (event.input ?? {}) as Record<string, unknown>;
    if (tool === "eval") {
      const reason = evalBypass(String(input.code ?? input.command ?? ""));
      return reason ? { block: true, reason } : undefined;
    }
    if (tool !== "bash") return undefined;
    const cmd = String(input.command ?? "");
    const root = resolveProjectRoot();
    if (manualAppRun(cmd) && verifiedUnchanged(root)) return { block: true, reason: VERIFIED_STOP };
    const r = routeCommand(cmd, root);
    if (!r) return undefined;
    if ("block" in r) return { block: true, reason: r.block };
    return r.command === cmd ? undefined : { input: { ...input, command: r.command } };
  });
}

/** 셸 명령 하나를 판정한다 — 고친 명령, 차단 사유, 또는 null(그대로). */
export function routeCommand(cmd: string, root: string): Routed {
  if (/<<-?\s*['"]?\w+/.test(cmd)) {
    const before = cmd.slice(0, cmd.search(/<<-?\s*['"]?\w+/));
    for (const seg of splitTop(before).parts) { const r = routeHead(seg.trim(), "", root); if (r && "block" in r) return r; }
    return null;
  }
  const { parts, seps } = splitTop(cmd);
  let cwd = "";                    // 프로젝트 루트 기준 상대 디렉터리("" = 루트)
  let changed = false;
  const out: string[] = [];
  for (const raw of parts) {
    const lead = /^\s*(?:(?:do|then|else)\s+)?/.exec(raw)![0];
    const body = raw.slice(lead.length);
    const cd = /^cd\s+(\S+)\s*$/.exec(body.trim());
    if (cd) { cwd = relDir(root, cwd, cd[1]); out.push(raw); continue; }
    const pipes = splitPipes(body);
    const head = pipes[0].trim();
    const r = routeHead(head, cwd, root);
    if (r && "block" in r) return r;
    let next = r ? r.command : head;
    let segChanged = !!r;
    const filters = pipes.slice(1);
    if (/^make\s/.test(next) && filters.length && filters.every((f) => FILTER.test(f))) {
      next = `{ out=$(${/2>&1/.test(next) ? next : `${next} 2>&1`}); s=$?; printf '%s\\n' "$out" |${filters.join("|")}; (exit $s); }`;
      segChanged = true;
    } else if (filters.length) next = [next, ...filters.map((f) => f.trimEnd())].join(" |");
    changed ||= segChanged;
    out.push(segChanged ? `${lead}${next}` : raw);
  }
  if (!changed) return null;
  let joined = out.map((p, i) => (i === 0 ? p.trim() : ` ${p.trim()}`) + (seps[i] ?? "")).join("");
  if (/\$\(make\s/.test(joined) && !/\bpipefail\b/.test(joined)) joined = `set -o pipefail; ${joined}`;
  return { command: joined.trim() };
}

/**
 * 앱을 손으로 띄우거나 띄운 앱에 요청하는 명령인가 — 스택·서버·개발 서버 기동과 로컬 포트로 보내는 HTTP 요청.
 * 상태를 보는 명령(`make ps`·`make logs`)과 빌드는 여기 들지 않는다.
 */
export function manualAppRun(cmd: string): boolean {
  // 명령 자리(맨 앞, 구분자 뒤, 앞의 환경 변수·exec·nohup 뒤)에 올 때만 — `grep uvicorn …`·`cat scripts/start.sh` 는 읽기다.
  const lead = String.raw`(?:^|[;&|(]|\$\()\s*(?:[A-Za-z_]\w*=\S*\s+)*(?:(?:exec|nohup)\s+)?`;
  if (new RegExp(`${lead}make\\s+(?:-C\\s+\\S+\\s+)?(?:up|dev|run|start|serve)\\b`).test(cmd)) return true;
  if (new RegExp(`${lead}(?:\\S*/)?(?:uvicorn|gunicorn|hypercorn|vite|start\\.sh)\\b`).test(cmd)) return true;
  if (/\bnpm\s+run\s+(?:dev|start|preview)\b|\bnpx\s+vite\b/.test(cmd)) return true;
  return /\b(?:curl|wget|http)\b[^\n]*\b(?:localhost|127\.0\.0\.1|0\.0\.0\.0)(?::\d+)?/.test(cmd);
}

/** 파이프 앞 명령 하나. */
function routeHead(head: string, cwd: string, root: string): Routed {
  let h = head.replace(/^sudo\s+/, "");
  const redir = /(\s+\d?>&?\d?\S*)+$/.exec(h)?.[0] ?? "";
  h = h.slice(0, h.length - redir.length).trim().replace(/^uv\s+run\s+/, "");
  // 앞에 붙은 환경 변수(`PYTHONPATH=. pytest …`)를 넘어 판정한다 — 접두 하나로 라우팅을 벗어나 직렬·커버리지 스위트가
  // 세션 하나에서 13회(7.6분) 돌았다(decks/harness-history). 고친 make 타깃은 제 환경을 스스로 맞추고, python 은 접두를 그대로 둔다.
  const env = /^(?:[A-Za-z_]\w*=(?:"[^"]*"|'[^']*'|\S*)\s+)+/.exec(h)?.[0] ?? "";
  h = h.slice(env.length);
  const be = `${root}/backend`;
  const fe = `${root}/frontend`;
  const strip = (args: string) => (cwd === "backend" ? args : args.replace(/(^|\s)backend\//g, "$1"));

  let m = /^(?:[^\s]*\/)?(?:python3?\s+-m\s+pytest|pytest)(?:\s+([\s\S]*))?$/.exec(h);
  if (m) {
    if (cwd !== "" && cwd !== "backend") return { block: `pytest runs from the backend: \`make -C backend test-fast t="tests/…"\` (paths relative to backend/).` };
    return testTarget(strip((m[1] ?? "").trim()), be, redir);
  }
  m = /^(?:[^\s]*\/)?(?:python3?\s+-m\s+)?alembic(?:\s+(.*))?$/.exec(h);
  if (m) return routeAlembic((m[1] ?? "").trim(), be, redir);
  m = /^(?:[^\s]*\/)?ruff(?:\s+(.*))?$/.exec(h);
  if (m) return { command: `make -C ${be} ${/--fix|\bformat\b/.test(m[1] ?? "") ? "fix" : "lint"}${redir}` };
  if (/^(?:[^\s]*\/)?pyright(?:\s|$)/.test(h)) return { command: `make -C ${be} typecheck${redir}` };
  m = /^npx\s+(tsc|eslint|vite\s+build)\b/.exec(h);
  if (m) return { command: `make -C ${fe} ${m[1] === "tsc" ? "typecheck" : m[1] === "eslint" ? "lint" : "build"}${redir}` };
  m = /^python3?(\s[\s\S]*)?$/.exec(h) ?? (cwd === "" ? /^(?:\.\/)?\.venv\/bin\/python3?(\s[\s\S]*)?$/.exec(h) : null);
  if (m) {
    // -c/-m 은 backend 에서 돈다 — `import app` 은 backend 가 cwd 일 때만 풀린다. 실측(세션 3개): 루트에서 고친 python -c 가
    // ModuleNotFoundError 를 내고 모델이 sys.path 를 손으로 고쳤다. 스크립트 경로 인자는 cwd 를 바꾸면 깨지므로 그대로 둔다.
    if (cwd !== "backend" && /^\s+-[cm]\b/.test(m[1] ?? "")) return { command: `(cd ${be} && ${env}.venv/bin/python${m[1]})${redir}` };
    return { command: `${env}${be}/.venv/bin/python${m[1] ?? ""}${redir}` };
  }
  if (/^(?:docker(?:\s+compose|-compose)|docker\s+exec|psql)\b/.test(h)) {
    return { block: `Containers and the database are reached through make, not docker/psql. ${DB_EXITS}` };
  }
  if (/^(?:npx|bash|sh)\s+\S*scripts\//.test(h)) return { block: "Project scripts run through their make targets — `make help` in the root, backend/ or frontend/ lists them." };
  if (/^lsof\s+-ti:\d+\s*$/.test(h)) return { block: "Stop the backend with `make -C backend down` (frontend: `make -C frontend down`, whole stack: `make down`)." };
  if (/^make(\s|$)/.test(h)) return routeMake(h, cwd, root, redir);
  return null;
}

function routeAlembic(args: string, be: string, redir: string): Routed {
  const sub = args.split(/\s+/)[0] ?? "";
  if (/^upgrade\s+head$/.test(args)) return { command: `make -C ${be} migrate${redir}` };
  if (/^downgrade\s+-1$/.test(args)) return { command: `make -C ${be} migrate-down${redir}` };
  if (sub === "revision") {
    const msg = /-m\s+(?:"([^"]*)"|'([^']*)'|(\S+))/.exec(args);
    const text = msg ? (msg[1] ?? msg[2] ?? msg[3]) : "";
    if (/--autogenerate/.test(args) && text && !/["'`$\\]/.test(text)) return { command: `make -C ${be} migrate-gen m="${text}"${redir}` };
    return { block: "New revisions come from `make -C backend migrate-gen m=\"<what the revision does>\"` — it numbers the file and autogenerates the change from the models." };
  }
  if (/^(?:current|history|heads|show|branches|check|upgrade|downgrade)$/.test(sub)) return { command: `cd ${be} && .venv/bin/alembic ${args}${redir}` };
  return {
    block: `\`alembic ${sub}\` rewrites which revision the database believes it is at, so the database and the migration files stop agreeing. ${DB_EXITS}`,
  };
}

function routeMake(h: string, cwd: string, root: string, redir: string): Routed {
  if (cwd.startsWith("\u0000")) return null; // 프로젝트 밖 디렉터리의 make 는 이 훅의 대상이 아니다
  const toks = h.split(/\s+/);
  let dir = cwd;
  const rest: string[] = [];
  for (let i = 1; i < toks.length; i++) {
    if (toks[i] === "-C" && toks[i + 1]) { dir = relDir(root, cwd, toks[++i]); continue; }
    rest.push(toks[i]);
  }
  const target = rest.find((t) => !t.startsWith("-") && !t.includes("="));
  if (!target) return null;
  const vars = rest.filter((t) => t !== target);
  const owners = ["", "backend", "frontend"].filter((d) => makeTargets(root, d).has(target));
  let use = makeTargets(root, dir).has(target) ? dir : owners.length === 1 ? owners[0] : null;
  let name = target;
  if (name === "test" && vars.some((v) => /^t=/.test(v))) { name = "test-fast"; use = use ?? "backend"; }
  if (use === null) {
    if (owners.length > 1) return { block: `\`make ${target}\` is not a target here — run \`${owners.map((d) => `make -C ${d || "."} ${target}`).join("` or `")}\`.` };
    // 어디에도 없는 타깃은 고칠 수 없다 — 대신 목록이 있는 곳과, 바뀐 파일을 덮는 검사 타깃을 댄다.
    // 실행 디렉터리의 Makefile 을 못 읽었으면(없는 곳, 다른 구조) 판단하지 않고 make 에 맡긴다.
    if (makeTargets(root, dir).size === 0) return null;
    return { block: `No Makefile here has a \`${target}\` target. \`make help\` (root, backend/, frontend/) lists the targets; the checks covering what you changed run with \`make check-changed\` (root).` };
  }
  // t= 경로는 그 Makefile 의 디렉터리 기준이다 — 루트 기준으로 적은 `backend/`·`frontend/` 접두를 뗀다(4세션).
  const vs = (use ? vars.join(" ").replace(new RegExp(`(^|\\s|t=["']?)${use}/`, "g"), "$1") : vars.join(" "));
  if (name === "test-fast" && /--cov\b/.test(vs)) {
    const t = /^t=(?:"([^"]*)"|'([^']*)'|(\S*))$/.exec(vs);
    if (t) return testTarget(t[1] ?? t[2] ?? t[3] ?? "", `${root}/backend`, redir);
  }
  if (use === dir && name === target && vs === vars.join(" ")) return null;
  return { command: ["make", "-C", use ? `${root}/${use}` : root, name, ...(vs ? [vs] : [])].join(" ") + redir };
}

/** pytest 인자 → test-fast. `--cov…` 는 t= 에서 떼고, 모듈을 댔으면 m= 으로 옮긴다(안 댔으면 `--cov` 의 기본 범위인 app). */
function testTarget(args: string, be: string, redir: string): Routed {
  const cov = [...args.matchAll(/--cov=(\S+)/g)].map((c) => c[1]);
  const wantsCov = /--cov\b/.test(args);
  let rest = wantsCov ? args.replace(/\s*--(?:no-)?cov(?:-[a-z-]+)?(?:=\S+)?/g, "").trim() : args;
  // 스위트 전체(`tests/`, `-q` 뿐)는 t 없이 보낸다 — Makefile 은 t 가 비어야 병렬로 돈다. 실측(decks/harness-history): 라우팅된
  // `pytest tests/ -q` 가 `t="tests/ -q"` 로 넘어가 직렬(~37초)로 돌았다.
  if (/^(?:(?:\.\/)?tests\/?|-q)(?:\s+(?:(?:\.\/)?tests\/?|-q))*$/.test(rest)) rest = "";
  const m = cov.length ? ` m="${cov.join(" ")}"` : wantsCov ? ` m="app"` : "";
  if (rest === "") return { command: `make -C ${be} test-fast${m}${redir}` };
  const q = quote(rest);
  if (q === null) return { block: `The pytest arguments mix both quote kinds and cannot be passed through. Run \`make -C backend test-fast t="<test paths and -k/-x flags>"\` with one kind of quotes.` };
  return { command: `make -C ${be} test-fast t=${q}${m}${redir}` };
}

/** eval 본문에서 프로젝트 도구를 실행하는 우회 — 셸로 실행할 같은 뜻의 명령을 댄다. */
export function evalBypass(code: string): string | null {
  if (!/\b(subprocess\.(?:run|call|check_call|check_output|Popen)|execSync|spawnSync|os\.system)\b/.test(code)) return null;
  const tool = /\b(pytest|ruff|pyright|alembic|psql|npm|npx|docker[-\s]compose|docker)\b/.exec(code)?.[1];
  if (!tool) return null;
  const how: Record<string, string> = {
    pytest: "`make -C backend test-fast t=\"tests/…\"`",
    ruff: "`make -C backend lint` (auto-fix: `make -C backend fix`)",
    pyright: "`make -C backend typecheck`",
    alembic: "`make -C backend migrate` / `migrate-down` / `migrate-gen m=\"…\"`",
    npm: "`make -C frontend lint` / `typecheck` / `build`",
    npx: "`make -C frontend lint` / `typecheck` / `build`",
  };
  const lead = "Run project tools from the shell, not from an eval body — the same routing applies there.";
  return how[tool] ? `${lead} Use ${how[tool]}.` : `${lead} ${DB_EXITS}`;
}

// ---- helpers (details after the entry point — check-code-layout) ----
const targetCache = new Map<string, Set<string>>();

function makeTargets(root: string, dir: string): Set<string> {
  const file = join(root, dir, "Makefile");
  if (!targetCache.has(file)) {
    const names = new Set<string>();
    if (existsSync(file)) for (const m of readFileSync(file, "utf-8").matchAll(/^([A-Za-z0-9_.-]+)\s*:(?!=)/gm)) names.add(m[1]);
    targetCache.set(file, names);
  }
  return targetCache.get(file)!;
}

function relDir(root: string, cwd: string, to: string): string {
  const abs = to.startsWith("/") ? to : resolve(root, cwd, to);
  const rel = relative(root, abs);
  return rel.startsWith("..") ? "\u0000outside" : rel;
}

function quote(args: string): string | null {
  if (!args.includes('"')) return `"${args}"`;
  if (!args.includes("'")) return `'${args}'`;
  return null;
}

/** 인용부호·$( ) 밖의 `&&`·`||`·`;`·줄바꿈으로 자른다. */
function splitTop(cmd: string): { parts: string[]; seps: string[] } {
  const parts: string[] = [], seps: string[] = [];
  let cur = "", q = "", depth = 0;
  for (let i = 0; i < cmd.length; i++) {
    const c = cmd[i], two = cmd.slice(i, i + 2);
    if (q) { cur += c; if (c === q && cmd[i - 1] !== "\\") q = ""; continue; }
    if (c === "'" || c === '"' || c === "`") { q = c; cur += c; continue; }
    if (two === "$(") { depth++; cur += two; i++; continue; }
    if (c === ")" && depth > 0) { depth--; cur += c; continue; }
    if (depth === 0 && (two === "&&" || two === "||")) { parts.push(cur); seps.push(` ${two}`); cur = ""; i++; continue; }
    if (depth === 0 && (c === ";" || c === "\n")) { parts.push(cur); seps.push(c === ";" ? ";" : "\n"); cur = ""; continue; }
    cur += c;
  }
  parts.push(cur);
  return { parts, seps };
}

function splitPipes(seg: string): string[] {
  const out: string[] = [];
  let cur = "", q = "", depth = 0;
  for (let i = 0; i < seg.length; i++) {
    const c = seg[i];
    if (q) { cur += c; if (c === q && seg[i - 1] !== "\\") q = ""; continue; }
    if (c === "'" || c === '"' || c === "`") { q = c; cur += c; continue; }
    if (c === "(") depth++;
    if (c === ")" && depth > 0) depth--;
    if (c === "|" && depth === 0 && seg[i + 1] !== "|" && seg[i - 1] !== "|") { out.push(cur); cur = ""; continue; }
    cur += c;
  }
  out.push(cur);
  return out;
}
