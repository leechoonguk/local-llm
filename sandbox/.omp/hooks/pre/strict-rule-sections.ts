// @ts-expect-error — Node builtin, not project-compiled
import { existsSync, readFileSync } from "node:fs";
// @ts-expect-error — Node builtin, not project-compiled
import { join, resolve } from "node:path";

/**
 * Strict-Rule-Sections Pre Hook
 *
 * A rulebook is read by section, never whole. An unbounded read of a long rulebook
 * (`read .omp/rules/<name>.md`, `read rule://<name>`, `cat .omp/rules/<name>.md`) is
 * blocked, and the block hands back the section index with line ranges, so the next
 * call reads exactly the sections the step needs (`.omp/rules/<name>.md:1049-1073`).
 * The harness's own documents under `.omp/maintainer/` are read the same way.
 *
 * 근거(decks/harness-history): 시스템 프롬프트 21k 가 첫 3분·8턴 만에 73k 가 됐다. 읽기가 툴 출력의 83% 였고,
 * 1197줄짜리 backend-agent.md(~24k 토큰)를 과제가 두세 절만 가리켰는데도 네 덩어리로 통째로 읽었다.
 * RULES.md 에 "절 단위로 읽어라"를 적은 뒤에도 첫 읽기는 그대로 통째였다(한 세션) — 글이 아니라 장치가 필요했다.
 */
const LONG = 300; // 이 줄 수를 넘는 규칙 문서만 막는다 — 짧은 문서는 통째로 읽는 편이 싸다
// 문서가 사는 디렉터리는 둘(rules·maintainer)이다 — rule:// 는 rules 만 가리킨다.
const RULE_PATH = /(?:^|[\s"'=/])((?:[\w./-]*\/)?\.omp\/(rules|maintainer)\/([\w-]+)\.md)(:[^\s"']*)?/;
const RULE_URL = /^rule:\/\/([\w-]+)(?:\.md)?(:\S*)?$/;

export default function strictRuleSections(pi: any): void {
  pi.on("tool_call", (event: { toolName?: string; input?: Record<string, unknown> }) => {
    if (event.toolName === "read") {
      // `a.py;.omp/rules/x.md` 는 한 호출에 여러 파일이다 — 조각마다 본다(이어 붙인 문자열로 보면 첫 조각만 걸렸다).
      for (const part of String(event.input?.path ?? "").split(";")) {
        const raw = part.trim().replace(/#[0-9A-Fa-f]{4}$/, "");
        const url = RULE_URL.exec(raw);
        const m = url ? null : RULE_PATH.exec(` ${raw}`);
        const name = url?.[1] ?? m?.[3];
        const selector = url ? url[2] : m?.[4];
        if (name && !selector) return indexBlock(name, url ? ["rules"] : [m?.[2] ?? "rules"]);
      }
      return;
    }
    if (event.toolName === "bash" || event.toolName === "eval") {
      const command = String(event.input?.command ?? event.input?.code ?? "");
      const m = /\bcat\s+[^|;&]*?((?:[\w./-]*\/)?\.omp\/(rules|maintainer)\/([\w-]+)\.md)/.exec(command);
      if (!m) return;
      return indexBlock(m[3], [m[2]]);
    }
    return;
  });
}

// ---- helpers ----
/** 문서가 길면 차단 + 절 목차(줄 범위), 짧거나 없으면 통과. */
function indexBlock(name: string, dirs: string[]): { block: true; reason: string } | undefined {
  const found = rulebookPath(name, dirs);
  if (!found) return undefined;
  const { file, sub } = found;
  const lines: string[] = readFileSync(file, "utf-8").split("\n");
  if (lines.length <= LONG) return undefined;
  const heads = lines.flatMap((l: string, i: number) => (/^## /.test(l) ? [{ title: l.slice(3).trim(), start: i + 1 }] : []));
  const index = heads.map((h, i) => `  ${h.start}-${(heads[i + 1]?.start ?? lines.length + 1) - 1}  ${h.title}`).join("\n");
  return {
    block: true,
    reason:
      `.omp/${sub}/${name}.md is ${lines.length} lines — read only the sections this step needs, by line range ` +
      `(e.g. \`.omp/${sub}/${name}.md:${heads[0]?.start ?? 1}-${(heads[1]?.start ?? 2) - 1}\`), not the whole file. Sections:\n${index}`,
  };
}

// 훅은 프로젝트 루트에서 돈다(omp 가 cwd 로 띄운다) — 하위 디렉터리로 옮겨 간 경우를 위해 위로 몇 단계 찾는다.
function rulebookPath(name: string, dirs: string[]): { file: string; sub: string } | null {
  for (let dir: string = resolve(process.cwd()), i = 0; i < 6; dir = resolve(dir, ".."), i++) {
    for (const sub of dirs) {
      const p: string = join(dir, ".omp", sub, `${name}.md`);
      if (existsSync(p)) return { file: p, sub };
    }
  }
  return null;
}
