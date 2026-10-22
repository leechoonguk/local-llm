#!/usr/bin/env node
/**
 * capture-reference — 과제를 한 번 직접 푼 피험자 트리에서 레퍼런스 정답을 기록한다.
 *
 * `.claude/rules/bench-tasks.md` "새 과제를 추가할 때" 3번의 기계화다: 만진 파일을
 * `reference/answers/<ref>/`(피험자 트리 기준 경로 그대로)로 복사하고, 수정 파일의 diff 를
 * `modified.patch` 로, 신규·수정 목록과 게이트·함정을 `reference/<ref>.manifest.json` 으로 쓴다.
 * `expect` 의 출처가 이 매니페스트다 — `check-bench-tasks` 가 둘을 대조한다.
 *
 * 변경은 부모 저장소의 git 으로 읽는다(`git status -- <SANDBOX_DIR>`, HEAD 기준). 피험자 트리 위치는
 * `.claude/hooks/lib/sandbox.ts` 의 `SANDBOX_DIR`(env LLM_BENCH_SANDBOX)만 따른다.
 *
 * 거부하는 경우(정답이 아닌 것이 정답으로 굳는 것을 막는다):
 *  - 피험자 트리에 변경이 없다 / 이미 캡처된 과제다(`--force` 없이)
 *  - 하네스(`.omp/`, `decks/`, 어느 층의 `Makefile`)를 건드렸다 — 그건 과제 풀이가 아니라 채점 변경이다
 *  - 기준선 파일을 지우거나 옮겼다 — 모든 과제는 없는 것을 더하는 모양이다(bench-tasks.md 1)
 *  - 과제의 `absent` 경로가 답에 없다 — 그 과제의 대표 산출물 없이 풀었다고 할 수 없다
 *  - 스펙의 Deliverables 표에 없는 파일을 만졌다(`--accept-unlisted` 로 의도를 밝히면 통과 — 그 경우
 *    스펙 표를 실측에 맞춰 고친다)
 *  - 셀이 도는 중이다(`omp -p`)
 *
 * 사용:
 *   node .claude/skills/llm-bench/capture-reference.ts --task derived --dry-run
 *   node .claude/skills/llm-bench/capture-reference.ts --task derived --source "reference run by <model>, <date>" \
 *        --verify [--notes notes.json] [--update-expect] [--revert]
 *   make capture-reference TASK=derived ARGS="--verify --update-expect"
 *
 *  --verify          피험자 트리에서 `make verify` 를 돌려 exit 0 일 때만 기록한다(셀 채점과 같은 명령)
 *  --gate "<문장>"   --verify 대신 게이트 결과를 직접 적는다(이미 돌린 경우)
 *  --notes <파일>    함정 메모 — JSON 문자열 배열 또는 한 줄에 하나인 텍스트
 *  --update-expect   runner.ts 의 그 과제 `expect` 를 added+modified 로 고친다
 *  --revert          기록 뒤 피험자 트리를 HEAD 로 되돌린다(`git checkout -- <dir> && git clean -fdq <dir>` + 무시 파일만 남은 디렉터리 제거)
 */
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { SANDBOX_DIR, pruneLeftoverDirs } from "../../hooks/lib/sandbox.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
const WORKSPACE = resolve(HERE, "..", "..", "..");
const RUNNER = join(HERE, "runner.ts");
const TASKS_DIR = join(HERE, "tasks");
const REFERENCE = join(HERE, "reference");
const SANDBOX = join(WORKSPACE, SANDBOX_DIR);

const argv = process.argv.slice(2);
const has = (flag: string): boolean => argv.includes(flag);
const arg = (flag: string): string | undefined => {
  const i = argv.indexOf(flag);
  return i >= 0 ? argv[i + 1] : undefined;
};

function die(message: string): never {
  console.error(`capture-reference: ${message}`);
  process.exit(1);
}

function git(...args: string[]): string {
  return execFileSync("git", args, { cwd: WORKSPACE, encoding: "utf-8", maxBuffer: 64 * 1024 * 1024 });
}

// ---------- 과제 선언 읽기(러너를 import 하면 main 이 돈다 — 텍스트로 읽는다) ----------

interface TaskDecl {
  spec: string;
  reference: string | undefined;
  absent: string[];
  expect: number;
}

function taskBlock(runner: string, name: string): { start: number; body: string } {
  const tasks = /const TASKS: Record<string, Task> = \{([\s\S]*?)\n\};/.exec(runner);
  if (tasks === null) die("runner.ts 에서 TASKS 를 읽지 못했다");
  const offset = tasks.index + tasks[0].indexOf(tasks[1]);
  const m = new RegExp(`^ {2}"?${name.replace(/[-]/g, "\\-")}"?:\\s*\\{([\\s\\S]*?)^ {2}\\},`, "m").exec(tasks[1]);
  if (m === null) die(`과제 '${name}' 가 runner.ts 의 TASKS 에 없다`);
  return { start: offset + m.index, body: m[0] };
}

function readTask(name: string): TaskDecl {
  const { body } = taskBlock(readFileSync(RUNNER, "utf-8"), name);
  const spec = /spec:\s*"([^"]+)"/.exec(body)?.[1];
  if (spec === undefined) die(`과제 '${name}' 에 spec 이 없다`);
  return {
    spec,
    reference: /reference:\s*"([^"]+)"/.exec(body)?.[1],
    absent: [...(/absent:\s*\[([\s\S]*?)\]/.exec(body)?.[1] ?? "").matchAll(/"([^"]+)"/g)].map((x) => x[1]),
    expect: Number(/expect:\s*(\d+)/.exec(body)?.[1] ?? NaN),
  };
}

// ---------- 피험자 트리의 변경 ----------

interface Changes {
  added: string[];
  modified: string[];
  refused: string[]; // 지움·옮김·충돌 — greenfield 가 아니다
}

function sandboxChanges(): Changes {
  // -uall: 새 디렉터리를 하나로 접지 않고 파일마다. -z: 경로 인용 없이. 무시된 파일(__pycache__, .env)은 안 나온다.
  const out = git("status", "--porcelain=v1", "-z", "-uall", "--", SANDBOX_DIR);
  const entries = out.split("\0").filter(Boolean);
  const changes: Changes = { added: [], modified: [], refused: [] };
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    const code = entry.slice(0, 2);
    const rel = entry.slice(3).replace(new RegExp(`^${SANDBOX_DIR.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/`), "");
    if (code.includes("R") || code.includes("C")) {
      i++; // 원래 경로가 다음 항목이다
      changes.refused.push(`${code} ${rel}`);
    } else if (code === "??" || code.includes("A")) changes.added.push(rel);
    else if (code.includes("D") || code.includes("U")) changes.refused.push(`${code} ${rel}`);
    else changes.modified.push(rel);
  }
  changes.added.sort();
  changes.modified.sort();
  return changes;
}

const HARNESS = [/^\.omp\//, /^decks\//, /(^|\/)Makefile$/];

// ---------- 스펙의 Deliverables 표 ----------

/** 스펙 표의 셀에 적힌 경로 토큰 — `{a,b}` 를 펼치고 `<n>`·`<슬러그>` 를 와일드카드로 읽는다. */
function deliverablePatterns(spec: string): Array<{ token: string; re: RegExp }> {
  const section = /## Deliverables([\s\S]*?)(?:\n## |$)/.exec(spec)?.[1] ?? "";
  const patterns: Array<{ token: string; re: RegExp }> = [];
  for (const line of section.split("\n").filter((l) => l.startsWith("|"))) {
    for (const tick of line.matchAll(/`([^`]+)`/g)) {
      const token = tick[1];
      if (!/[./]/.test(token) || /\s/.test(token)) continue;
      const brace = /\{([^}]*)\}/.exec(token);
      const tokens = brace === null ? [token] : brace[1].split(",").map((p) => token.replace(brace[0], p));
      for (const t of tokens) {
        const source = t
          .split(/(<[^>]*>)/)
          .map((part) => (part.startsWith("<") ? "[^/]+" : part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")))
          .join("");
        // 표는 층 접두사를 줄여 쓴다(`models/vehicle.py`, `App.tsx`) — 경로의 꼬리로 맞춘다.
        patterns.push({ token: t, re: new RegExp(`(^|/)${source}$`) });
      }
    }
  }
  return patterns;
}

// ---------- 기록 ----------

function readNotes(path: string | undefined): string[] {
  if (path === undefined) return [];
  const text = readFileSync(resolve(path), "utf-8");
  try {
    const parsed: unknown = JSON.parse(text);
    if (Array.isArray(parsed)) return parsed.map(String);
  } catch { /* 줄 단위 텍스트 */ }
  return text.split("\n").map((l) => l.replace(/^[-*]\s+/, "").trim()).filter(Boolean);
}

function updateExpect(name: string, ref: string, added: number, modified: number): void {
  const runner = readFileSync(RUNNER, "utf-8");
  const { start, body } = taskBlock(runner, name);
  const today = new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
  const next = body.replace(
    /expect:\s*\d+,[^\n]*/,
    `expect: ${added + modified}, // 실측(${today} 레퍼런스, reference/${ref}.manifest.json): 신규 ${added} + 수정 ${modified}`,
  );
  writeFileSync(RUNNER, runner.slice(0, start) + next + runner.slice(start + body.length));
}

function main(): void {
  const name = arg("--task");
  if (name === undefined) die("--task <name> 이 필요하다");
  const task = readTask(name);
  const ref = task.reference ?? name;
  const manifestPath = join(REFERENCE, `${ref}.manifest.json`);
  const answersDir = join(REFERENCE, "answers", ref);
  const dryRun = has("--dry-run");

  if (spawnSync("pgrep", ["-f", "omp -p"]).status === 0) die("벤치 셀이 도는 중이다(omp -p) — 셀의 트리는 레퍼런스가 아니다");
  if (existsSync(manifestPath) && !has("--force") && !dryRun) die(`reference/${ref}.manifest.json 이 이미 있다 — 다시 캡처하려면 --force`);

  const changes = sandboxChanges();
  const touched = [...changes.added, ...changes.modified];
  if (touched.length === 0 && changes.refused.length === 0) die(`${SANDBOX_DIR}/ 에 변경이 없다 — 과제를 먼저 푼다`);

  const problems: string[] = [];
  for (const r of changes.refused) problems.push(`기준선 파일을 지우거나 옮겼다: ${r} — 과제는 없는 것을 더한다(bench-tasks.md 1)`);
  for (const rel of touched.filter((p) => HARNESS.some((re) => re.test(p)))) {
    problems.push(`하네스를 건드렸다: ${SANDBOX_DIR}/${rel} — 풀이가 아니라 채점 변경이다. 되돌리고 다시 캡처한다`);
  }
  for (const a of task.absent) {
    if (!touched.some((p) => p === a || p.startsWith(`${a}/`))) {
      problems.push(`absent 경로가 답에 없다: ${a} — 과제의 대표 산출물 없이 캡처할 수 없다`);
    }
  }
  const patterns = deliverablePatterns(readFileSync(join(TASKS_DIR, task.spec), "utf-8"));
  const unlisted = touched.filter((p) => !patterns.some(({ re }) => re.test(p)));
  const unmet = patterns.filter(({ re }) => !touched.some((p) => re.test(p)));
  if (unlisted.length > 0 && !has("--accept-unlisted")) {
    problems.push(
      `스펙 Deliverables 표에 없는 파일 ${unlisted.length}개:\n    ${unlisted.join("\n    ")}\n` +
        "  과제 밖의 변경이면 되돌린다. 풀이에 정말 필요했다면 --accept-unlisted 로 밝히고 스펙 표를 실측에 맞춰 고친다",
    );
  }

  console.log(`과제 ${name} (reference ${ref}) — 신규 ${changes.added.length}, 수정 ${changes.modified.length}, 계획 expect ${task.expect}`);
  for (const p of changes.added) console.log(`  + ${p}`);
  for (const p of changes.modified) console.log(`  M ${p}`);
  if (unlisted.length > 0) console.log(`  표에 없음: ${unlisted.join(", ")}`);
  if (unmet.length > 0) console.log(`  표에는 있는데 만지지 않음: ${unmet.map(({ token }) => token).join(", ")}`);
  if (problems.length > 0) die(`거부:\n  - ${problems.join("\n  - ")}`);
  if (dryRun) {
    console.log("dry-run — 아무것도 쓰지 않았다");
    return;
  }

  let gate = arg("--gate");
  if (has("--verify")) {
    const run = spawnSync("make", ["verify"], { cwd: SANDBOX, encoding: "utf-8", maxBuffer: 256 * 1024 * 1024 });
    const tail = `${run.stdout ?? ""}${run.stderr ?? ""}`.trim().split("\n").slice(-3).join(" | ");
    if (run.status !== 0) die(`${SANDBOX_DIR} make verify exit ${run.status} — 빨간 풀이는 레퍼런스가 아니다:\n  ${tail}`);
    gate = `${SANDBOX_DIR} make verify exit 0 — ${tail}`;
  }
  if (gate === undefined) die("게이트 결과가 없다 — --verify 로 돌리거나 --gate \"<결과>\" 로 적는다");

  rmSync(answersDir, { recursive: true, force: true });
  for (const rel of touched) {
    const dst = join(answersDir, rel);
    mkdirSync(dirname(dst), { recursive: true });
    copyFileSync(join(SANDBOX, rel), dst);
  }
  const patch = changes.modified.length > 0 ? git("diff", "HEAD", "--", ...changes.modified.map((p) => `${SANDBOX_DIR}/${p}`)) : "";
  writeFileSync(join(answersDir, "modified.patch"), patch);

  const today = new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
  const manifest = {
    task: name,
    source: arg("--source") ?? `reference run, ${today}`,
    added: changes.added,
    modified: changes.modified,
    gate,
    notes: readNotes(arg("--notes")),
  };
  mkdirSync(REFERENCE, { recursive: true });
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 1)}\n`);
  console.log(`wrote reference/${ref}.manifest.json, reference/answers/${ref}/ (${touched.length} files + modified.patch)`);

  const total = touched.length;
  if (has("--update-expect")) {
    updateExpect(name, ref, changes.added.length, changes.modified.length);
    console.log(`runner.ts: ${name}.expect ${task.expect} → ${total}`);
  } else if (task.expect !== total) {
    console.log(`주의: runner.ts 의 expect(${task.expect}) ≠ 실측 ${total} — --update-expect 로 고치거나 손으로 맞춘다(check-bench-tasks 가 잡는다)`);
  }

  if (has("--revert")) {
    git("checkout", "--", SANDBOX_DIR);
    git("clean", "-fdq", SANDBOX_DIR);
    // clean 은 `__pycache__` 만 남은 정답 패키지 디렉터리를 남긴다 — 그대로 두면 check-bench-tasks 가 정답이 있다고 읽는다.
    const leftovers = pruneLeftoverDirs(WORKSPACE);
    console.log(`${SANDBOX_DIR}/ 를 HEAD 로 되돌렸다${leftovers.length > 0 ? ` (무시 파일만 남은 디렉터리 ${leftovers.length}개 제거)` : ""}`);
  }
}

main();
