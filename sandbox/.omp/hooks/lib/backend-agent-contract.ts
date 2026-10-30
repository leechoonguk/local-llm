/**
 * The agent contract (rule://backend-agent-contract): what a model is given and
 * what it is answered, held to one shape at the gate.
 *
 * Measured on gemini-3.1-flash-lite and oMLX Qwen3.6-35B in one day: a tool
 * property with no type was filled with a JSON string; an object with no
 * properties to name with a cut string; a screen described as "JSONL lines in
 * the prose" arrived fenced, comma-joined, or not at all. What a weak model
 * produces is what the schema forces and what the answer names - never what a
 * rule describes. So the contract is held where it is written:
 *
 * - **Every refusal code is registered** - a constant a `refused(` call names
 *   anywhere under `app/agent/` is declared in `app/agent/harness/answer.py`, where it
 *   is a key of `REFUSALS`, and `refused(` is never called with a literal. The
 *   registry says what `problems` and `options` carry for each. A run's own
 *   ending (`agent_run.error_code`, `roles/runner.py`) is not a tool's refusal and
 *   is held by the exception policy instead.
 * - **Every registered code has a sentence on the screen** - `errors.<code>`
 *   in each locale, so a refusal that reaches a reader reads as words.
 * - **No hand-written tool schema leaves a property untyped** - a `*_SCHEMA`
 *   dict under `app/agent/` has no `: {}` property and no `"type": "object"`
 *   without `properties`. The generated schemas and every tool a role is
 *   offered are held by `tests/agent/test_contract.py`, which must exist.
 * - **A screen is a typed answer** - the chat's `show_screen` and the report's
 *   `submit_report` both take `ELEMENTS_SCHEMA`; no tool takes a `screen`
 *   string. That each takes a tree whole or refuses it, and that every
 *   `where` condition is taken or refused, is held by the contract test.
 * - **A role ends on its answer** - every `deep_agent(`/`subagent(` names
 *   its `answer` as the role's own builder (`_screen_answer(…)`,
 *   `desk.answer()`) or `None` (it answers in words), and an `Answer` is
 *   named by its `*_TOOL_NAME` constant: the role ends through that answer
 *   alone, its closing call offered nothing else, and a literal would leave a
 *   renamed answer's role ending on a name nothing offers. No module but the
 *   harness's builder and guards (`harness/build.py`, `harness/guards.py`)
 *   passes `response_format=` - the answer reaches LangChain's `ToolStrategy`
 *   through `Answer.strategy`, where `CheckedAnswer` holds it, and a guard
 *   only narrows the request's own.
 */

// @ts-expect-error — Node builtin, not project-compiled
import { existsSync, readFileSync, readdirSync } from "node:fs";
// @ts-expect-error — Node builtin, not project-compiled
import { join } from "node:path";
import { layerFiles } from "./backend-layout.ts";
import { resolveProjectRoot } from "./hook-project-root.ts";

const projectRoot = resolveProjectRoot();
const AGENT_DIR = join(projectRoot, "backend", "app", "agent");
const ANSWER_PATH = join(AGENT_DIR, "harness", "answer.py");
const CONTRACT_TEST = join(projectRoot, "backend", "tests", "agent", "test_contract.py");
const LOCALES_DIR = join(projectRoot, "frontend", "src", "locales");

/** A refusal code constant: `UNKNOWN_REF_CODE = "tool_ref_unknown"`. */
const CODE_CONSTANT = /^([A-Z][A-Z0-9_]*_CODE)\s*=\s*"([a-z_]+)"/gm;

/** A registry row: `"tool_ref_unknown": (`. */
const REGISTRY_ROW = /^\s{4}"([a-z_]+)":\s*\(/gm;

/** A refusal answered with a literal code rather than a registered constant - a wrapper (`_refused(`) too. */
const LITERAL_REFUSAL = /\b_?refused\((?:\s*[^,]+,){1,2}\s*"/;

/** The constant a refusal names: `refused(name, UNKNOWN_REF_CODE, …)`, `_refused(ref, name, UNKNOWN_TOOL_CODE)`. */
const REFUSAL_CONSTANT = /\b_?refused\((?:\s*[^,()]+,){1,2}\s*([A-Z][A-Z0-9_]*_CODE)\b/g;

/** A property with no schema at all, in a hand-written `*_SCHEMA` dict. */
const UNTYPED_PROPERTY = /"(\w+)":\s*\{\s*\}/g;

/** A `*_SCHEMA = {` block, to its closing `}` at column zero. */
const SCHEMA_BLOCK = /^([A-Z][A-Z0-9_]*_SCHEMA)\s*(?::[^=\n]+)?=\s*\{([\s\S]*?)^\}/gm;

/** A tool that takes the screen as text - the shape measured to fail. */
const SCREEN_AS_TEXT = /"screen":\s*\{\s*"type":\s*"string"/;

/** A role's answer: `answer=_screen_answer(…)`, `answer=desk.answer()`, `answer=None`, or anything else. */
const ANSWER_ARGUMENT = /\banswer=([^,)\n]+)/g;
const ANSWER_BUILT = /^(?:None|_?[a-z][a-z0-9_]*_answer\(.*|[a-z][a-z0-9_]*\.answer\(.*)$/;

/** The name an `Answer(` is built with: `Answer(name=SHOW_TOOL_NAME, …)`. */
const ANSWER_NAME = /\bAnswer\(\s*name=([^,)\n]+)/g;
const TOOL_NAME_CONSTANT = /^[A-Z][A-Z0-9_]*_TOOL_NAME$/;

/** A structured answer passed to the framework directly, past `Answer.strategy`. */
const RESPONSE_FORMAT = /\bresponse_format=/;

/** The harness modules that hand the answer to LangChain or narrow a request's own. */
const RESPONSE_FORMAT_OWNERS = new Set(["harness/build.py", "harness/guards.py"]);

/** The locale's `errors` block: `errors: { … }` at two-space indent. */
const ERRORS_BLOCK = /^    errors: \{([\s\S]*?)^    \}/m;

/**
 * The answer checks against planted cases before they judge the tree: a
 * pattern that stopped matching its own bad case would pass every tree.
 */
const SELF_TEST: ReadonlyArray<{ name: string; file: string; code: string; fires: boolean }> = [
  { name: "the chat's answer from its builder", file: "roles/chat.py", code: "agent = deep_agent(\n    answer=_screen_answer(turn, toolkit),\n)\n", fires: false },
  { name: "the planner's answer from its desk", file: "roles/report.py", code: "return deep_agent(\n    answer=desk.answer(),\n)\n", fires: false },
  { name: "a role that answers in words", file: "roles/report.py", code: "reader = subagent(\n    answer=None,\n)\n", fires: false },
  { name: "an answer built inline", file: "roles/chat.py", code: "agent = deep_agent(\n    answer=Answer(SHOW_TOOL_NAME, d, SCHEMA, check),\n)\n", fires: true },
  { name: "an answer named by a literal", file: "roles/chat.py", code: "def _screen_answer(turn, toolkit):\n    return Answer(name=\"show_screen\", description=d, schema=s, check=c)\n", fires: true },
  { name: "an answer named by its constant", file: "roles/chat.py", code: "def _screen_answer(turn, toolkit):\n    return Answer(\n        name=SHOW_TOOL_NAME, description=d, schema=s, check=c\n    )\n", fires: false },
  { name: "a structured answer past the Answer", file: "roles/report.py", code: "return deep_agent(\n    response_format=ToolStrategy(SUBMIT_SCHEMA),\n)\n", fires: true },
  { name: "the constructor handing it to LangChain", file: "harness/build.py", code: "return create_deep_agent(\n    model,\n    response_format=None if answer is None else answer.strategy,\n)\n", fires: false },
  { name: "a guard narrowing the request's answer", file: "harness/guards.py", code: "return request.override(tools=offered, response_format=answer)\n", fires: false },
  { name: "a structured answer from the answer's own module", file: "harness/role.py", code: "return create_agent(\n    response_format=ToolStrategy(spec),\n)\n", fires: true },
  { name: "the old terminal", file: "roles/chat.py", code: "agent = deep_agent(\n    answer=Terminal(SHOW_TOOL_NAME, lambda: True),\n)\n", fires: true },
  { name: "response_format named in a docstring", file: "roles/chat.py", code: "def run():\n    \"\"\"Never response_format= here.\"\"\"\n    return 1\n", fires: false },
];

/** The role-answer invariants of one `app/agent/` module, over its code with comments and docstrings removed. */
export function answerIssues(file: string, code: string): string[] {
  const issues: string[] = [];
  for (const answer of code.matchAll(ANSWER_ARGUMENT)) {
    if (!ANSWER_BUILT.test(answer[1].trim())) {
      issues.push(`app/agent/${file}: answer=${answer[1].trim()} — the role's Answer from its builder (_screen_answer(…), desk.answer()), or None when it answers in words`);
    }
  }
  for (const named of code.matchAll(ANSWER_NAME)) {
    if (!TOOL_NAME_CONSTANT.test(named[1].trim())) {
      issues.push(`app/agent/${file}: Answer(name=${named[1].trim()}) — name an answer by its *_TOOL_NAME constant, as the offer does`);
    }
  }
  if (!RESPONSE_FORMAT_OWNERS.has(file) && RESPONSE_FORMAT.test(code)) {
    issues.push(`app/agent/${file}: response_format= — a role's answer is an Answer passed as answer=; harness/build.py alone hands it to LangChain, where CheckedAnswer holds it`);
  }
  return issues;
}

export function checkAgentContract(): string[] {
  if (!existsSync(AGENT_DIR)) return [];
  const issues: string[] = [];
  for (const test of SELF_TEST) {
    const fired = answerIssues(test.file, codeOnly(test.code)).length > 0;
    if (fired !== test.fires) {
      issues.push(`lib/backend-agent-contract.ts self-test "${test.name}": expected ${test.fires ? "an issue" : "none"}, got ${fired ? "an issue" : "none"} — the check no longer judges this edge`);
    }
  }
  const answer = existsSync(ANSWER_PATH) ? readFileSync(ANSWER_PATH, "utf-8") : "";
  const registered = new Set([...answer.matchAll(REGISTRY_ROW)].map((m) => m[1]));
  if (registered.size === 0) {
    return ["app/agent/harness/answer.py: no REFUSALS registry read — every refusal code is declared there first"];
  }

  const declaredInAnswer = new Map<string, string>(
    [...codeOnly(answer).matchAll(CODE_CONSTANT)].map((m) => [m[1], m[2]]),
  );
  for (const [name, value] of declaredInAnswer) {
    if (!registered.has(value)) {
      issues.push(`app/agent/harness/answer.py: ${name} = "${value}" is no row of REFUSALS — register what its problems and options carry`);
    }
  }
  for (const file of layerFiles(AGENT_DIR)) {
    const source = readFileSync(join(AGENT_DIR, file), "utf-8");
    const code = codeOnly(source);
    for (const match of code.matchAll(REFUSAL_CONSTANT)) {
      if (!declaredInAnswer.has(match[1])) {
        issues.push(`app/agent/${file}: refused(…, ${match[1]}) names a code harness/answer.py does not declare — a refusal code is a row of REFUSALS there, nowhere else`);
      }
    }
    if (LITERAL_REFUSAL.test(code)) {
      issues.push(`app/agent/${file}: refused(…, "<literal>") — answer a registered constant, so the code is one the registry declares`);
    }
    issues.push(...answerIssues(file, code));
    for (const block of code.matchAll(SCHEMA_BLOCK)) {
      const [, name, body] = block;
      for (const untyped of body.matchAll(UNTYPED_PROPERTY)) {
        issues.push(`app/agent/${file}: ${name}.${untyped[1]} is {} — type it; measured, a model filled an untyped property with a JSON string`);
      }
      if (/"type":\s*"object"(?![\s\S]*?"properties")/.test(body) && !/"properties"/.test(body)) {
        issues.push(`app/agent/${file}: ${name} declares an object with no properties — name them, or take a JSON text`);
      }
      if (SCREEN_AS_TEXT.test(body)) {
        issues.push(`app/agent/${file}: ${name} takes the screen as text — a screen is root + elements (ELEMENTS_SCHEMA)`);
      }
    }
  }

  if (!existsSync(CONTRACT_TEST)) {
    issues.push("backend/tests/agent/test_contract.py is missing — the generated schemas and every offered tool are held there");
  }

  if (existsSync(LOCALES_DIR)) {
    for (const file of readdirSync(LOCALES_DIR).filter((name: string) => /^[a-z]{2}\.ts$/.test(name))) {
      const block = ERRORS_BLOCK.exec(readFileSync(join(LOCALES_DIR, file), "utf-8"))?.[1] ?? "";
      for (const code of registered) {
        if (!new RegExp(`^\\s+${code}:`, "m").test(block)) {
          // 고칠 자리를 말한다 — 결과만 말하던 문구에 세션이 고칠 곳을 찾지 못했다.
          issues.push(`frontend/src/locales/${file}: no errors.${code} — a registered refusal has no sentence on the screen; add \`${code}: '<sentence>'\` inside the common.errors block of that file`);
        }
      }
    }
  }
  return issues;
}

/** Python source with `#` comments and triple-quoted strings blanked out. */
function codeOnly(source: string): string {
  return source.replace(/("""|''')[\s\S]*?\1/g, '""').replace(/^[ \t]*#.*$/gm, "");
}
