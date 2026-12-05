/**
 * Rule hint — shared by every check's CLI tail (and hook-safety-guard) to name
 * the document a failing check enforces, so the agent can read it instead of
 * rediscovering requirements one failure at a time.
 *
 * A check's document lives in one of two directories. `.omp/rules/` is the
 * rulebook the working model is listed (read with `rule://<name>`).
 * `.omp/maintainer/` holds the documents whose subject is the harness itself;
 * omp does not discover them, so they are named by path. This module is the one
 * place that knows both, and every check that reads a document by name resolves
 * it here.
 */
// @ts-expect-error — Node builtin, not project-compiled
import { existsSync, readdirSync, readFileSync } from "node:fs";
// @ts-expect-error — Node builtin, not project-compiled
import { join } from "node:path";

/** The two homes of a harness document, relative to `.omp/`. Order is lookup order. */
export const DOC_DIRS = ["rules", "maintainer"] as const;
export type DocDir = (typeof DOC_DIRS)[number];

/** One harness document on disk. `label` is its path under `.omp/` (`maintainer/omp-hooks.md`). */
export interface HarnessDoc {
  dir: DocDir;
  file: string;
  path: string;
  label: string;
}

/** Every `*.md` under the rulebook and the maintainer directory of `<root>/.omp/`. */
export function harnessDocs(root: string = process.cwd()): HarnessDoc[] {
  const docs: HarnessDoc[] = [];
  for (const dir of DOC_DIRS) {
    const base = join(root, ".omp", dir);
    if (!existsSync(base)) continue;
    for (const file of readdirSync(base).sort()) {
      if (!file.endsWith(".md")) continue;
      docs.push({ dir, file, path: join(base, file), label: `${dir}/${file}` });
    }
  }
  return docs;
}

/** The document `<file>` (with `.md`) wherever it lives, or null when neither directory has it. */
export function findHarnessDoc(file: string, root: string = process.cwd()): HarnessDoc | null {
  for (const dir of DOC_DIRS) {
    const path = join(root, ".omp", dir, file);
    try {
      if (existsSync(path)) return { dir, file, path, label: `${dir}/${file}` };
    } catch { /* outside project cwd — omit */ }
  }
  return null;
}

/** How a reader opens a document: `rule://<name>` for the rulebook, the file path for a maintainer document. */
export function docReference(doc: HarnessDoc): string {
  return doc.dir === "rules" ? `rule://${doc.file.replace(/\.md$/, "")}` : `.omp/${doc.label}`;
}

/** Print the mapped document (reference + frontmatter description) for a failing check. */
export function printRuleHint(hookName: string): void {
  const line = ruleHintLine(hookName);
  if (line !== null) console.log(`    ${line}`);
}

/** `Rule: rule://<name> — <description>`, or `Harness doc: .omp/maintainer/<name>.md — …`; null when no document maps. */
export function ruleHintLine(hookName: string, withDescription = true): string | null {
  const doc = docForHook(hookName);
  if (doc === null) return null;
  const desc = withDescription ? docDescription(doc) : null;
  const head = doc.dir === "rules" ? "Rule" : "Harness doc";
  return `${head}: ${docReference(doc)}${desc ? ` — ${desc}` : ""}`;
}

/** check-<x> hook name → its document's name. Only non-1:1 names are listed;
 *  existence is verified so a wrong guess prints nothing (no misattribution). */
export function ruleForHook(hookName: string): string | null {
  return docForHook(hookName)?.file.replace(/\.md$/, "") ?? null;
}

function docForHook(hookName: string): HarnessDoc | null {
  const base = hookName.replace(/^check-/, "");
  return findHarnessDoc(`${RULE_NAME_EXCEPTIONS[base] ?? base}.md`);
}

const RULE_NAME_EXCEPTIONS: Record<string, string> = {
  "frontend-types": "frontend-contract", // 계약 룰 하나가 두 검사를 가진다(이름·경로 = contract, 타입·널러빌리티 = types)
  "backend-tests": "backend-testing",
  "ast-rules": "omp-ast-rules",
  "omp-rules": "omp-conventions",
  "frontend-code": "frontend-code-conventions",
  "makefiles": "root-makefile",
};

function docDescription(doc: HarnessDoc): string | null {
  try {
    const m = readFileSync(doc.path, "utf-8").match(/^description:\s*(.+)$/m);
    return m ? m[1].trim() : null;
  } catch { return null; }
}
