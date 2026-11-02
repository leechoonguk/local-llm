#!/usr/bin/env node
/**
 * 벤치 과제의 모양·이름 계약 검사 — `make check-bench-tasks`.
 *
 * 규칙 본문은 `.claude/rules/bench-tasks.md`. 일곱을 본다.
 *
 *  1. 모든 과제가 `shape: "greenfield"` 인가 — 다른 모양(정답을 지우고 재현)은 채점을 뒤집고 지름길을 만든다.
 *  2. 기대 산출물(매니페스트 `added`)이 피험자 트리에 존재하지 않는가 — 있으면 그건 정답이 아니라 기준선이다.
 *  3. "Mode A/B" 어휘가 남아 있지 않은가 — 과제는 이름으로 부른다.
 *  4. `expect` 가 매니페스트의 `added + modified` 수와 같은가.
 *  5. 과제마다 `absent` 가 선언돼 있고, 그 경로가 피험자 트리에 없는가 — 발명 과제(매니페스트 없는 과제)의
 *     정답이 기준선에 들어오는 것을 막는 유일한 기계 장치다(매니페스트가 없으면 2번이 못 본다).
 *  6. `reference` 를 선언한 과제에 그 매니페스트가 실제로 있는가 — 없으면 `expect` 는 추정이고 완수 가능성도
 *     증명되지 않았다(2026-10-23: 식품 기준선 삭제로 정답 다섯을 지우고 과제를 재정의한 뒤의 상태가 그렇다).
 *     "reference not captured yet" 으로 빨갛게 둔다 — 조용히 통과시키면 추정치로 채점하게 된다.
 *  7. 프롬프트가 형제로 가리키는 경로가 피험자 트리에 실재하는가 — 기준선이 바뀌면(2026-10-23 식품 삭제)
 *     프롬프트의 형제 경로가 조용히 허공을 가리킨다. 정답 경로(absent·매니페스트 added)는 제외한다.
 *
 * 이 파일은 다른 검사와 같은 모듈 규격이다(`export const check` + `isMain` 가드). 예전에는 최상위
 * 스크립트라 `make` 로는 돌았지만 `post-edit` 훅의 인-프로세스 경로(`mod.check.run`)에서는 매번
 * "검사 자체가 실패했다" 로 거짓 위반을 냈다 — 즉 편집 시점 집행이 통째로 죽어 있었다(2026-09-24).
 */
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { type Check, type Issue, isMain, runCli } from "./lib/harness.ts";
import { CELL_PGREP } from "./lib/omp-fork.ts";
import { SANDBOX_DIR, sandboxPath } from "./lib/sandbox.ts";

export const notes: string[] = [];

export function run(root: string): Issue[] {
  notes.length = 0;
  const issues: Issue[] = [];
  const SKILL = join(root, ".claude", "skills", "llm-bench");
  const RUNNER = join(SKILL, "runner.ts");
  const REFERENCE = join(SKILL, "reference");
  const SANDBOX = sandboxPath(root);

  // 벤치 셀 실행 중에는 피험자가 정답을 트리에 만들어 가는 중이다 — 그건 과제 수행이지
  // 기준선 오염이 아니다(셀 종료 시 원복·채점). 셀 중에는 판정하지 않는다(2026-09-01).
  try {
    if (spawnSync("pgrep", ["-f", CELL_PGREP], { encoding: "utf-8" }).stdout.trim() !== "") {
      notes.push("벤치 셀 실행 중(기준선 판정은 셀 종료 후)");
      return issues;
    }
  } catch { /* pgrep 불가 호스트 — 그대로 진행 */ }

  if (!existsSync(RUNNER)) {
    notes.push("llm-bench 러너 없음");
    return issues;
  }

  const runner = readFileSync(RUNNER, "utf-8");

  // --- 1. 모든 과제가 greenfield ---
  // TASKS 블록 안의 과제 항목마다 shape 선언을 확인한다.
  const tasksBlock = /const TASKS: Record<string, Task> = \{([\s\S]*?)\n\};/.exec(runner)?.[1] ?? "";
  // 과제 이름은 식별자이거나 따옴표 친 하이픈 이름이다(`"agent-tool": {`).
  const taskNames = [...tasksBlock.matchAll(/^ {2}"?([a-z][a-z0-9_-]*)"?:\s*\{/gm)].map((m) => m[1]);
  const bodyOf = (name: string): string =>
    new RegExp(`^ {2}"?${name}"?:\\s*\\{([\\s\\S]*?)^ {2}\\},`, "m").exec(tasksBlock)?.[1] ?? "";

  for (const name of taskNames) {
    if (!/shape:\s*"greenfield"/.test(bodyOf(name))) {
      issues.push(`과제 '${name}' 가 shape: "greenfield" 를 선언하지 않는다 — 모든 과제는 없는 것을 더하는 모양이다 (bench-tasks.md 1)`);
    }
  }
  if (taskNames.length === 0) issues.push("runner.ts 에서 TASKS 정의를 읽지 못했다 — 이 검사가 아무것도 보지 못한다");

  // --- 5. 과제마다 부재 선언, 그리고 그 경로가 실제로 없는가 ---
  for (const name of taskNames) {
    const body = bodyOf(name);
    const block = /absent:\s*\[([\s\S]*?)\]/.exec(body)?.[1];
    if (block === undefined) {
      issues.push(`과제 '${name}' 에 absent 선언이 없다 — 이 과제의 정답이 트리에 없다는 것을 기계가 확인할 방법이 없다 (bench-tasks.md 5)`);
      continue;
    }
    const paths = [...block.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
    if (paths.length === 0) {
      issues.push(`과제 '${name}' 의 absent 가 비었다 — 적어도 정답의 대표 경로 하나를 적는다 (bench-tasks.md 5)`);
    }
    for (const rel of paths) {
      if (existsSync(join(SANDBOX, rel))) {
        issues.push(`과제 '${name}' 의 정답이 피험자 트리에 있다: ${SANDBOX_DIR}/${rel} — 기준선이 과제를 삼켰다. 트리에서 빼거나 과제를 바꾼다 (bench-tasks.md 5)`);
      }
    }
  }

  // --- 2·4. 매니페스트: 정답이 트리에 없어야 하고, expect 와 수가 맞아야 한다 ---
  if (existsSync(REFERENCE)) {
    for (const f of readdirSync(REFERENCE).filter((n) => n.endsWith(".manifest.json"))) {
      const ref = f.replace(/\.manifest\.json$/, "");
      let manifest: { added?: string[]; modified?: string[] };
      try {
        manifest = JSON.parse(readFileSync(join(REFERENCE, f), "utf-8")) as { added?: string[]; modified?: string[] };
      } catch (e) {
        issues.push(`reference/${f}: 읽을 수 없다 — ${String(e).slice(0, 60)}`);
        continue;
      }
      const added = manifest.added ?? [];
      for (const rel of added) {
        if (existsSync(join(SANDBOX, rel))) {
          issues.push(`reference/${f} 의 기대 산출물이 피험자 트리에 있다: ${SANDBOX_DIR}/${rel} — 정답은 reference/answers/ 에 두고 트리에서는 빼야 과제가 성립한다 (bench-tasks.md 2)`);
        }
      }
      // 프롬프트↔매니페스트 사슬(2026-09-01): 러너 프롬프트는 매니페스트가 기대하는 오퍼레이션
      // 코드를 실제로 말해야 한다. 실측 드리프트 1회 — 재도려내기 때 정답·브리핑은 C005 로 갔는데
      // 프롬프트만 옛 정답(I2570)을 요구해, 그대로 돌렸으면 기준선에 있는 것을 다시 만들었을 것이다.
      const codes = added.map((rel) => /api\/integration\.([\w-]+)\.http$/.exec(rel)?.[1]).filter((x): x is string => !!x);
      // 소유자는 **자기 본문 안에** 그 ref 를 적은 과제다. 예전에는 블록 전체에 대고
      // `^  <name>:[\s\S]*?reference: "<ref>"` 를 돌려서, 과제 순서가 바뀌면 앞선 과제가
      // 소유자로 잡혔다(2026-09-24 실측: batch 를 integration 앞에 두자 batch 가 소유자가 됐다).
      const owner = taskNames.find((n) => new RegExp(`reference:\\s*"${ref}"`).test(bodyOf(n)));
      if (owner !== undefined) {
        const body = bodyOf(owner);
        for (const code of codes) {
          if (!body.includes(code)) {
            issues.push(`과제 '${owner}' 의 프롬프트가 매니페스트의 오퍼레이션 코드 '${code}' 를 말하지 않는다 — 정답·브리핑·프롬프트는 한 사슬이어야 한다 (bench-tasks.md)`);
          }
        }
        const expect = Number(/expect:\s*(\d+)/.exec(body)?.[1] ?? NaN);
        const total = added.length + (manifest.modified ?? []).length;
        if (Number.isFinite(expect) && expect !== total) {
          issues.push(`과제 '${owner}' 의 expect(${expect}) 가 reference/${f} 의 added+modified(${total}) 와 다르다 (bench-tasks.md 4)`);
        }
      }
    }
  }

  // --- 6. 선언한 레퍼런스는 캡처돼 있어야 한다 ---
  // --- 7. 프롬프트의 형제 경로는 실재해야 한다 ---
  for (const name of taskNames) {
    const body = bodyOf(name);
    const ref = /reference:\s*"([^"]+)"/.exec(body)?.[1];
    let added: string[] = [];
    if (ref !== undefined) {
      const manifestPath = join(REFERENCE, `${ref}.manifest.json`);
      if (!existsSync(manifestPath)) {
        issues.push(
          `과제 '${name}' 의 reference not captured yet: reference/${ref}.manifest.json 이 없다 — expect 는 계획값이고 ` +
            `완수 가능성이 증명되지 않았다. 한 번 풀고 node .claude/skills/llm-bench/capture-reference.ts --task ${name} 로 기록한다 (bench-tasks.md 2·4)`,
        );
      } else {
        try {
          added = (JSON.parse(readFileSync(manifestPath, "utf-8")) as { added?: string[] }).added ?? [];
        } catch { /* 2·4 가 이미 보고한다 */ }
      }
    }
    const absentPaths = [...(/absent:\s*\[([\s\S]*?)\]/.exec(body)?.[1] ?? "").matchAll(/"([^"]+)"/g)].map((m) => m[1]);
    // 템플릿 리터럴의 끝은 이스케이프되지 않은 백틱이다 — 본문의 \`…\` 에서 멈추면 프롬프트가 잘린다.
    const prompt = /prompt:\s*\(spec\)\s*=>\s*`((?:[^`\\]|\\[\s\S])*)`/.exec(body)?.[1] ?? "";
    // 체인 단계(`steps:`)의 프롬프트도 같은 계약이다. 단계 인자에 인라인 백틱이 섞여 있어 템플릿 경계를 다시 짚지 않고
    // `steps:` 뒤 원문을 통째로 훑는다 — 경로 모양은 원문에서도 같다.
    const stepsText = /\bsteps:\s*\[([\s\S]*)$/.exec(body)?.[1] ?? "";
    for (const rel of new Set([...siblingPaths(prompt), ...siblingPaths(stepsText)])) {
      if (absentPaths.some((a) => rel === a || rel.startsWith(`${a}/`)) || added.includes(rel)) continue;
      if (!existsSync(join(SANDBOX, rel))) {
        issues.push(`과제 '${name}' 의 프롬프트가 없는 경로를 형제로 가리킨다: ${SANDBOX_DIR}/${rel} — 기준선이 바뀌었으면 프롬프트를 고친다 (bench-tasks.md "새 과제를 추가할 때" 2)`);
      }
    }
  }

  // --- 3. 이름으로 부른다 ---
  const NAMED = [RUNNER, join(SKILL, "SKILL.md")];
  const tasksDir = join(SKILL, "tasks");
  if (existsSync(tasksDir)) for (const f of readdirSync(tasksDir)) NAMED.push(join(tasksDir, f));
  for (const abs of NAMED) {
    if (!existsSync(abs)) continue;
    readFileSync(abs, "utf-8").split("\n").forEach((line, i) => {
      if (/\bMode\s+[AB]\b|\bmode:\s*"[AB]"/.test(line)) {
        issues.push(`${abs.replace(root + "/", "")}:${i + 1}: 과제를 글자(Mode A/B)로 부른다 — 이름으로 부른다 (bench-tasks.md 3)`);
      }
    });
  }

  return issues;
}

/** 프롬프트가 피험자 트리 안의 경로로 적은 것들 — `backend/…`, `frontend/…`, `api/…`, `.omp/…`.
 *  `{a,b}` 는 펼치고, 자리표시(`<n>`)·글롭(`*`)·템플릿 보간이 든 것은 경로가 아니라 모양이라 뺀다. */
export function siblingPaths(prompt: string): string[] {
  const found = new Set<string>();
  for (const m of prompt.matchAll(/(?:^|[\s(`])((?:backend|frontend|api|\.omp)\/[A-Za-z0-9_.\/{},*<>$-]+)/g)) {
    const raw = m[1].replace(/[.,;:)]+$/, "");
    if (/[<>*$]/.test(raw)) continue;
    const brace = /\{([^}]*)\}/.exec(raw);
    const expanded = brace === null ? [raw] : brace[1].split(",").map((part) => raw.replace(brace[0], part));
    for (const p of expanded) found.add(p.replace(/\/$/, ""));
  }
  return [...found];
}

export const check: Check = { name: "check-bench-tasks", run, notes: () => notes };
if (isMain(import.meta.url)) runCli(check);
