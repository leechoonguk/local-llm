/**
 * The agent layer's boundaries (rule://backend-agent).
 *
 * The chat agent is the one place in `backend/app/` where a model decides what
 * runs next, so its edges are drawn as imports a file either has or does not:
 *
 * - **Confined SDKs** — a provider's model client (`langchain_openai`,
 *   `langchain_google_genai`, `langchain_anthropic`, `openai`, `anthropic`) is imported by `core/llm.py` alone and
 *   the OpenTelemetry SDK/exporter (the Phoenix export) by `core/tracing.py`
 *   alone. A second importer is a second transport (its own timeouts, its own
 *   retries, a span nobody wraps) or a second exporter nobody shuts down. The
 *   agent framework (`langchain`, `langchain_core`, `langgraph`, `deepagents`)
 *   is the agent layer's own: `agent/` and `core/llm.py`, nowhere else.
 * - **No host reach** — a deep agent mounts file tools over a backend; ours is
 *   the run's own state. `FilesystemBackend` or a shell/sandbox backend would
 *   hand the model this host's disk or a shell, so no agent module names one.
 * - **One constructor** — an agent or a subagent is built by `agent/harness/build.py`
 *   alone (`deep_agent`, `subagent`), which is where the tool narrowing and the
 *   model-call limit are attached; a second `create_deep_agent`/`create_agent`
 *   call is an agent without either. A model is an `LlmModels` instance, never
 *   `init_chat_model` or a `"provider:model"` string.
 * - **No process-memory persistence** — `MemorySaver`/`InMemoryStore` grow for
 *   the life of the process and vanish on restart; a conversation is a
 *   checkpointer thread in PostgreSQL (`agent/memory/checkpoint.py`), its transcript
 *   for the screen `agent_message`, a result the tool store's, a report
 *   `agent_run`.
 * - **The conversation is the thread's** (`memoryIssues`) — the chat's
 *   `deep_agent(` is given a `checkpointer=`, and every role (`deep_agent(`,
 *   `subagent(`) carries `ConversationMemory(` in its middleware, so its refs
 *   and subject live in the graph's state; a report's planner runs with no
 *   checkpointer and its runner reads no transcript (a hand-off stands on its
 *   own). A thread id is `chat_thread(user, conversation)` or a context's
 *   `.thread_id`, never a bare conversation id another reader could guess; a
 *   deleted conversation deletes its thread by that id; a turn's router asks
 *   whose conversation it is before `run_turn(`. The tool store keeps calls,
 *   results and memos only - no `conv` key, no hash map of refs - and the
 *   state keeps names only (`ConversationState`: `refs`, `subject`,
 *   `run_from`). The answer's check is the innermost guard (`*checked` last
 *   in `_guards`). The Postgres saver and its driver are `agent/memory/checkpoint.py`'s
 *   alone, and `langgraph-checkpoint-postgres` is pinned exactly.
 * - **Every run is bounded and traced** — a graph streamed in `app/agent/`
 *   passes a `recursion_limit` backstop, and its module opens the run under
 *   `traced_llm`, which is how the row's call log finds it.
 * - **The harness is pinned** — `deepagents` is `==` in `pyproject.toml`: the
 *   agents rely on its internals (the protected filesystem middleware, the
 *   `general-purpose` subagent name), which a minor release may move.
 * - **Direction** — `app.agent` is imported only by the entry points that start
 *   a turn (`routers/`, `dependencies/`, `main.py`) and by itself. A service
 *   that imported the agent would put a model call inside a transaction.
 * - **Reach** — the agent reaches data through services, never repositories:
 *   a service owns its transaction, and a tool that held a repository would be
 *   a service with no name.
 * - **Tools** — every `agent/tools/<domain>.py` declares `TOOLS`, and every tool
 *   it declares is named `<domain>_<verb>_<noun>`, so a name in a span, a store
 *   key or a model's call says which file answers it. Underscores, not dots:
 *   the OpenAI wire refuses a function name outside `[a-zA-Z0-9_-]`.
 * - **Store keys** — the `agent:v<n>:` namespace is spelled in `agent/reads/store.py`
 *   alone, so a key layout change is one file and a version bump is one line.
 * - **Vocabulary** — what the model is *told* names what exists; an active
 *   written rule names no catalog component (how one is used is its row's). The prompt,
 *   the tool descriptions and every component description (a database row an
 *   operator edits in the admin screen) spell tool names, `$state` paths into
 *   a result and the fields a chart plots, as text no import checks. Each is
 *   compared with its source: a tool name with the declared `TOOLS`, a path
 *   with the state a call leaves (`state_value`, `Page`), a chart key with the
 *   fields of a declared tool's item model. A renamed tool otherwise left the
 *   model calling a name nothing answers - discovered at a live turn, if at all.
 *   The agents' written rules are `agent_prompt` rows, read here as the
 *   component descriptions are - every wording, not only the active ones, since
 *   any of them is one click from being what the agent is told.
 * - **Tools are the agent API** (`agentApiIssues`, `toolContractIssues`) — a tool
 *   in `agent/tools/<domain>.py` is the view of one GET route of
 *   `routers/agent_<domain>.py`, called over the app's own ASGI, and every
 *   route there is some tool's endpoint - a route no tool calls is dead. The
 *   agent router is the declarations: per query entity its list, `/facets`
 *   and `/rank`, per declared edge (`EDGES`) one related-rows route, and the
 *   composed reads a declared tool is the view of. A tool whose endpoint is a
 *   screen route (`/library/...`) is refused: the screen's API is the screen's.
 * - **The rule describes the layer** — every `app/agent/<dir>/*.py` module is a row
 *   of rule://backend-agent's Layout table and every row a module that exists;
 *   every control tool (`*_TOOL_NAME`) is named in the rule.
 * - **Rules are rows** — no `*_RULES` constant lives in `app/`: the written
 *   half of a prompt is an `agent_prompt` row an operator edits, and a copy in
 *   code is a second wording nothing runs, or one that silently wins.
 * - **One answer shape** — a module that builds a tool (`StructuredTool`,
 *   `@tool`) returns no JSON of its own making (`return json.dumps(…)`): a
 *   tool's answer is built by `agent/harness/answer.py` (`answered`, `refused`,
 *   `dumps`). Measured before the shape: eleven tools answered in seven
 *   shapes, and one that bypassed it now would reach the model only as
 *   `UniformAnswers`' `{"text": …}`, its keys unread.
 */

// @ts-expect-error — Node builtin, not project-compiled
import { spawnSync } from "node:child_process";
// @ts-expect-error — Node builtin, not project-compiled
import { existsSync, readdirSync, readFileSync } from "node:fs";
// @ts-expect-error — Node builtin, not project-compiled
import { join } from "node:path";
import { isPushedMigration } from "./backend-migration-policy.ts";
import { APP_LAYERS, layerFiles, routeHeads } from "./backend-layout.ts";
import { dormant } from "./hook-dormancy.ts";
import { queryDatabase } from "./hook-postgres.ts";
import { hostEnv, resolveProjectRoot } from "./hook-project-root.ts";

const APP_DIR = join(resolveProjectRoot(), "backend", "app");

/**
 * The backend's `.env.example` pairs, for a script that imports the app where no
 * `backend/.env` exists (a fresh clone): `Settings()` needs its required fields
 * at import, and the example holds a value for each. Empty when `.env` exists -
 * the app reads it itself - or when there is no example to read.
 */
function exampleSettings(): Record<string, string> {
  const backend = join(resolveProjectRoot(), "backend");
  if (existsSync(join(backend, ".env"))) return {};
  const example = join(backend, ".env.example");
  if (!existsSync(example)) return {};
  const settings: Record<string, string> = {};
  for (const line of readFileSync(example, "utf-8").split("\n")) {
    const matched = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (matched !== null) settings[matched[1]] = matched[2].replace(/^(["'])(.*)\1$/, "$2");
  }
  return settings;
}

/** The agent modules a check is keyed to, relative to app/. */
const AGENT_MODULE = {
  build: "agent/harness/build.py",
  answer: "agent/harness/answer.py",
  chat: "agent/roles/chat.py",
  report: "agent/roles/report.py",
  runner: "agent/roles/runner.py",
  prompt: "agent/roles/prompt.py",
  executor: "agent/reads/executor.py",
  store: "agent/reads/store.py",
  state: "agent/memory/state.py",
  checkpoint: "agent/memory/checkpoint.py",
} as const;

/** Where the agent layer's rule lives - the Layout table and the control tools this hook compares. */
const RULE_PATH = ".omp/rules/backend-agent.md";

/** A provider's own client: a LangChain integration package or a vendor SDK. */
const PROVIDER_MODULE = String.raw`(?:openai|anthropic|google\.genai|google\.generativeai|langchain_(?!core\b|text_splitters\b)\w+)`;

/** The agent framework itself. */
const FRAMEWORK_MODULE = String.raw`(?:langchain|langchain_core|langgraph|deepagents)`;

/** An import of `module` (or any submodule), in either spelling. */
function importOf(module: string): RegExp {
  return new RegExp(String.raw`^\s*(?:from\s+${module}(?:\.\w+)*\s+import\b|import\s+${module}(?:\.\w+)*\b)`, "m");
}

/** An SDK whose import has an owning module or layer. */
const CONFINED_IMPORTS: ReadonlyArray<{ pattern: RegExp; owners: RegExp; where: string; what: string }> = [
  { pattern: importOf(String.raw`opentelemetry\.(?:sdk|exporter)`), owners: /^core\/tracing\.py$/, where: "app/core/tracing.py", what: "the OpenTelemetry SDK/exporter (the Phoenix export)" },
  { pattern: importOf(PROVIDER_MODULE), owners: /^core\/llm\.py$/, where: "app/core/llm.py", what: "a provider's model client (the LLM transport)" },
  { pattern: /^\s*from\s+google\s+import\s+(?:\(?\s*)?(?:genai|generativeai)\b/m, owners: /^core\/llm\.py$/, where: "app/core/llm.py", what: "a provider's model client (the LLM transport)" },
  { pattern: importOf(FRAMEWORK_MODULE), owners: /^(?:agent\/|core\/llm\.py$)/, where: "app/agent/ and app/core/llm.py", what: "the agent framework (LangChain / LangGraph / Deep Agents)" },
  { pattern: importOf(String.raw`(?:langgraph\.checkpoint\.postgres|psycopg|psycopg_pool)`), owners: new RegExp(`^${AGENT_MODULE.checkpoint.replace(/[./]/g, "\\$&")}$`), where: `app/${AGENT_MODULE.checkpoint}`, what: "the Postgres checkpointer and its driver" },
];

/**
 * Building an agent: allowed in `agent/harness/build.py` alone, where its guards are
 * attached. The *name* is what is refused, not only its call: an import under
 * an alias (`create_deep_agent as build`) builds the same agent unguarded. A
 * definition of the name builds nothing: `def create_agent` is the agent
 * domain's create route (`routers/agent.py`), which files a prompt row.
 */
const AGENT_CONSTRUCTOR = /(?<!\bdef )\b(?:create_deep_agent|create_agent|create_react_agent|SubAgent|CompiledSubAgent)\b/;

/** A model built from a spec string rather than taken from `LlmModels`. */
const MODEL_FROM_SPEC = /\binit_chat_model\b/;

/** Persistence that lives and dies with the process. */
const PROCESS_MEMORY = /\b(?:MemorySaver|InMemorySaver|InMemoryStore|InMemoryCache)\b/;

/**
 * What hands the model this host: a filesystem or shell backend, or the
 * LangChain middlewares that mount a shell or a file search over the disk.
 */
const HOST_BACKEND = /\b(?:FilesystemBackend|\w*ShellBackend|\w*SandboxBackend|ShellToolMiddleware|FilesystemFileSearchMiddleware)\b/;

/** A role built: `deep_agent(` or `subagent(` called - not defined. */
const ROLE_CALL = /(?<!\bdef )\b(deep_agent|subagent)\s*\(/g;

/** The kinds of key the tool store writes: a call, its result, a memo. */
const STORE_KINDS = new Set(["call", "result", "memo"]);

/** A store key built: `_key("call", …)`. */
const STORE_KEY = /\b_key\(\s*["'](\w+)["']/g;

/** What a conversation's state may hold: names, never pages. */
const STATE_KEYS = new Set(["refs", "subject", "run_from"]);

/** A thread id written into a run's config: `"thread_id": <value>`. */
const THREAD_ID_VALUE = /["']thread_id["']\s*:\s*([^,}\n]+)/g;

/** A thread id produced by its one constructor, or carried as one. */
const THREAD_ID_SOURCE = /^(?:chat_thread\(.*|[\w.]*\bthread_id)$/;

/** A module that builds a graph, so its run calls are graph runs. */
const BUILDS_GRAPH = /\b(?:deep_agent|report_agent|create_deep_agent)\s*\(/;

/** A graph run call: every way LangGraph runs a compiled graph. */
const GRAPH_RUN = /\.(astream_events|astream|ainvoke|abatch|stream|invoke|batch)\s*\(/g;

/** A module that builds a LangChain tool, so what its functions return is a tool's answer. */
const BUILDS_TOOL = /\bStructuredTool\b|^\s*@tool\b/m;

/** An answer written by hand: a JSON text returned straight from `json.dumps`. */
const HAND_MADE_ANSWER = /\breturn\s+json\.dumps\s*\(/;

/**
 * The framework invariants of one module, over its code with comments and
 * docstrings removed - a docstring that says "never `create_agent`" is prose.
 */
export function frameworkIssues(path: string, content: string): string[] {
  const issues: string[] = [];
  const code = codeOnly(content);
  for (const confined of CONFINED_IMPORTS) {
    if (!confined.owners.test(path) && confined.pattern.test(code)) {
      issues.push(
        `app/${path}: imports ${confined.what} — only ${confined.where} may, so there is one ` +
          "transport with one timeout, one retry policy and one span around it",
      );
    }
  }
  if (path !== AGENT_MODULE.build && AGENT_CONSTRUCTOR.test(code)) {
    issues.push(
      `app/${path}: names ${AGENT_CONSTRUCTOR.exec(code)?.[0]} — every agent and subagent is built by ` +
        `${AGENT_MODULE.build} (deep_agent, subagent), which attaches the tool narrowing and the model-call ` +
        "limit; one built here has neither",
    );
  }
  if (MODEL_FROM_SPEC.test(code)) {
    issues.push(`app/${path}: builds a model with init_chat_model — a model is the active llm row's, from LlmModels (core/llm.py)`);
  }
  if (PROCESS_MEMORY.test(code)) {
    issues.push(
      `app/${path}: names ${PROCESS_MEMORY.exec(code)?.[0]} — process-memory persistence grows for the ` +
        "process's life and vanishes on restart; a conversation is a checkpointer thread in PostgreSQL",
    );
  }
  if (HOST_BACKEND.test(code)) {
    issues.push(
      `app/${path}: names ${HOST_BACKEND.exec(code)?.[0]} — a deep agent's files live in the run's own ` +
        "state; a filesystem, shell or file-search surface hands the model this host",
    );
  }
  if (BUILDS_GRAPH.test(code)) {
    const runs = [...code.matchAll(GRAPH_RUN)];
    for (const match of runs) {
      const args = callArguments(code, (match.index ?? 0) + match[0].length);
      if (!/\brecursion_limit\b/.test(args)) {
        issues.push(`app/${path}: runs a graph (.${match[1]}) with no recursion_limit — the backstop behind the model-call limit`);
      }
    }
    if (runs.length > 0 && !/\btraced_llm\s*\(/.test(code)) {
      issues.push(`app/${path}: runs a graph outside traced_llm — its model spans carry no llm_id and the row's call log misses them`);
    }
  }
  issues.push(...memoryIssues(path, code));
  const constant = RULES_CONSTANT.exec(code);
  if (constant !== null) {
    issues.push(
      `app/${path}: declares ${constant[1]} — an agent's written rules are an agent_prompt row ` +
        "(seeded by a revision, edited in the admin screen); a copy in code is a second wording",
    );
  }
  if (path !== AGENT_MODULE.answer && BUILDS_TOOL.test(code) && HAND_MADE_ANSWER.test(code)) {
    issues.push(
      `app/${path}: returns json.dumps(…) from a module that builds tools — a tool's answer is ` +
        `${AGENT_MODULE.answer}'s one shape (answered / refused / dumps); a hand-made one reaches the model as ` +
        "UniformAnswers' {\"text\": …}, its keys unread (rule://backend-agent, One Answer Shape)",
    );
  }
  return issues;
}

/**
 * The conversation's memory, held where it is written (rule://backend-agent,
 * Conversations). Each invariant is one a plausible edit undoes without any
 * test of behaviour noticing at once: a key put back in Redis, a role built
 * without the middleware that keeps its refs, a thread keyed by the client's
 * id alone, a deleted conversation whose thread lives on.
 */
export function memoryIssues(path: string, code: string): string[] {
  const issues: string[] = [];
  if (path !== AGENT_MODULE.build) {
    for (const match of code.matchAll(ROLE_CALL)) {
      const args = callArguments(code, (match.index ?? 0) + match[0].length);
      // 고칠 형태를 말한다 — 결과만 말하던 문구에 세션이 고칠 곳을 찾지 못하고 같은 위반을 되풀이했다.
      if (!/\bmiddleware=\[[^\]]*\bConversationMemory\(/.test(args)) {
        issues.push(
          `app/${path}: ${match[1]}( carries no ConversationMemory( in its middleware= list — a role's ` +
            "refs and subject live in the graph's state, kept by that middleware; write " +
            "`middleware=[ConversationMemory(toolkit), …]` inline in this call (a list built " +
            "elsewhere and passed by name is not read), importing it from " +
            "app.agent.memory.state as the other roles do",
        );
      }
      const threaded = /\bcheckpointer=/.test(args);
      if (path === AGENT_MODULE.chat && match[1] === "deep_agent" && !threaded) {
        issues.push(
          `app/${AGENT_MODULE.chat}: deep_agent( is given no checkpointer= — a chat turn runs on its ` +
            "conversation's thread, or starts from nothing every turn",
        );
      }
      if (path === AGENT_MODULE.report && threaded) {
        issues.push(
          `app/${AGENT_MODULE.report}: the report's agent is given a checkpointer= — a report is one run, ` +
            "handed its ask alone; its refs live in that run's state",
        );
      }
    }
  }
  if (path === AGENT_MODULE.runner && /\bAgentConversationService\b|app\.services\.agent\.conversation\b/.test(code)) {
    issues.push(
      `app/${AGENT_MODULE.runner}: reads the conversation's transcript — a report is handed {question, subject} ` +
        "alone; what it is about travels as the subject",
    );
  }
  if (path === AGENT_MODULE.store) {
    for (const match of code.matchAll(STORE_KEY)) {
      if (!STORE_KINDS.has(match[1])) {
        issues.push(
          `app/${AGENT_MODULE.store}: builds a "${match[1]}" key — the store keeps calls, results and memos; ` +
            "what names them in a conversation is its checkpointer thread",
        );
      }
    }
    if (/\.(?:hset|hgetall|hdel)\s*\(/.test(code)) {
      issues.push(`app/${AGENT_MODULE.store}: writes a Redis hash — a conversation's refs are the thread's state, not a store map`);
    }
  }
  if (path === AGENT_MODULE.state) {
    const body = /^class ConversationState\b[^\n]*\n([\s\S]*?)(?=^\S)/m.exec(code)?.[1] ?? "";
    for (const field of body.matchAll(/^ {4}(\w+)\s*:/gm)) {
      if (!STATE_KEYS.has(field[1])) {
        issues.push(
          `app/${AGENT_MODULE.state}: ConversationState.${field[1]} — the state holds names (refs, subject, ` +
            "run_from), never a result: a page is the screen's and its body the tool store's",
        );
      }
    }
  }
  if (path === AGENT_MODULE.build) {
    const guards = /^def _guards\([\s\S]*?\n {4}return \[([\s\S]*?)\n {4}\]/m.exec(code)?.[1] ?? "";
    const last = guards.trim().split("\n").pop()?.trim() ?? "";
    if (guards !== "" && last !== "*checked,") {
      issues.push(
        `app/${AGENT_MODULE.build}: _guards does not end with *checked — the answer's check is the innermost ` +
          "guard, so every guard outside it reads the reply as checked",
      );
    }
  }
  if (path === AGENT_MODULE.state) {
    const thread = /^def chat_thread\([\s\S]*?\n {4}return ([^\n]+)/m.exec(code)?.[1] ?? null;
    if (thread !== null && !(/\{user_id\}/.test(thread) && /\{conversation_id\}/.test(thread))) {
      issues.push(
        `app/${AGENT_MODULE.state}: chat_thread keys a thread without both the user and the conversation — ` +
          "a conversation id is the client's, and a guessed one must name no one else's thread",
      );
    }
  }
  for (const match of code.matchAll(THREAD_ID_VALUE)) {
    if (!THREAD_ID_SOURCE.test(match[1].trim())) {
      issues.push(
        `app/${path}: "thread_id": ${match[1].trim()} — a thread id is chat_thread(user, conversation) ` +
          "or a context's .thread_id, never a bare id another reader could send",
      );
    }
  }
  for (const match of code.matchAll(/\.adelete_thread\(/g)) {
    const args = callArguments(code, (match.index ?? 0) + match[0].length);
    if (!/^\s*chat_thread\(/.test(args)) {
      issues.push(`app/${path}: adelete_thread(${args.trim()}) — delete the thread by chat_thread(user, conversation), the id it runs on`);
    }
  }
  if (/\.delete_conversation\(/.test(code) && !/\.adelete_thread\(/.test(code)) {
    issues.push(
      `app/${path}: deletes a conversation and not its thread — the same id asked again would ` +
        "come back with the deleted conversation's memory",
    );
  }
  const turn = code.search(/\brun_turn\(/);
  if (path.startsWith("routers/") && turn >= 0) {
    const asked = code.search(/\.get_conversation_by_conversation_id\(/);
    if (asked < 0 || asked > turn) {
      issues.push(
        `app/${path}: runs a turn before asking whose conversation it is — another reader's id is ` +
          "refused before the model is called (get_conversation_by_conversation_id)",
      );
    }
  }
  return issues;
}

/** Each pinned package: what the app relies on that a release may move. */
const PINS: ReadonlyArray<{ name: string; reason: string }> = [
  { name: "deepagents", reason: "its protected middleware and the general-purpose subagent name" },
  { name: "langgraph-checkpoint-postgres", reason: "the tables its setup() owns in agent_checkpoint and the delta-channel layout of every thread" },
];

/**
 * A pin, read from `pyproject.toml`: exact (`==X.Y.Z`, no wildcard), and
 * present at all when the app imports it - a missing line is not a pin.
 */
export function pinIssuesFor(pyproject: string | null, used: boolean, name = "deepagents"): string[] {
  if (!used) return [];
  const escaped = name.replace(/[.-]/g, (c) => `\\${c}`);
  const declared = pyproject === null ? null : new RegExp(`"${escaped}(?:\\[[^\\]]*\\])?\\s*([^";]*)`).exec(pyproject);
  if (declared === null) {
    return [`backend/pyproject.toml: the app imports ${name} but pins no version of it`];
  }
  const reason = PINS.find((pin) => pin.name === name)?.reason ?? "its internals";
  return /^==\s*\d+(?:\.\d+)*$/.test(declared[1].trim())
    ? []
    : [`backend/pyproject.toml: ${name} is "${declared[1].trim()}", not an exact pin — the app relies on ${reason}, which a release may move`];
}

/** Python source with `#` comments and triple-quoted strings blanked out. */
function codeOnly(source: string): string {
  return source
    .replace(/("""|''')[\s\S]*?\1/g, '""')
    .replace(/(^|[^"'\w])#[^\n]*/g, "$1");
}

/** The text between a call's opening parenthesis (just before `from`) and its matching close. */
function callArguments(code: string, from: number): string {
  let depth = 1;
  for (let i = from; i < code.length; i++) {
    if (code[i] === "(") depth += 1;
    if (code[i] === ")") depth -= 1;
    if (depth === 0) return code.slice(from, i);
  }
  return code.slice(from);
}

/** A revision that writes the `llm` table and inserts a row into it: a seed. */
const LLM_TABLE = /\bsa\.table\(\s*["']llm["']/;
const BULK_INSERT = /\bop\.bulk_insert\s*\(/;

/** A module constant bound to one string literal: `CODE = "claude-sonnet-5-5"`. */
function stringConstant(code: string, name: string): string | null {
  return new RegExp(String.raw`^${name}\s*(?::[^=\n]+)?=\s*["']([^"'\n]*)["']`, "m").exec(code)?.[1] ?? null;
}

/** One seeded `llm` row, read off its revision's module constants. */
export interface LlmSeed {
  file: string;
  code: string;
  provider: string;
  model: string;
}

/**
 * The shape of one `llm` seed revision (rule://backend-agent, LLM Registration):
 * one row, declared by `CODE`/`PROVIDER`/`MODEL` constants, written inactive and
 * with no `api_token` key, in a file named `<rev>_seed_<code>_llm.py`. Returns the
 * seed when its constants are there, so the code can be compared with the model
 * by the app's own `LlmBase.code_follows_model`.
 */
export function llmSeedShapeIssues(file: string, source: string): { issues: string[]; seed: LlmSeed | null } {
  const code = codeOnly(source);
  if (!LLM_TABLE.test(code) || !BULK_INSERT.test(code)) return { issues: [], seed: null };
  const issues: string[] = [];
  const where = `alembic/versions/${file}`;
  const [seedCode, provider, model] = ["CODE", "PROVIDER", "MODEL"].map((name) => stringConstant(code, name));
  if (seedCode === null || provider === null || model === null) {
    issues.push(
      `${where}: seeds llm without CODE/PROVIDER/MODEL module constants — one revision seeds one model, ` +
        "declared where the hook and a reader find it",
    );
  }
  if (/["']api_token["']/.test(code)) {
    issues.push(`${where}: seeds an llm api_token — a key never enters the repository; an operator sets it (PATCH /llm/{id})`);
  }
  if (!/["']active["']\s*:\s*False\b/.test(code) || /["']active["']\s*:\s*True\b/.test(code)) {
    issues.push(`${where}: seeds an llm row that is not written "active": False — a migration never switches the chat's model`);
  }
  if (seedCode !== null) {
    const expected = `_seed_${seedCode.replace(/-/g, "_")}_llm.py`;
    if (!new RegExp(String.raw`^\d+${expected.replace(/\./g, "\\.")}$`).test(file)) {
      issues.push(`${where}: an llm seed is named <rev>${expected} — the listing says which model each revision adds`);
    }
  }
  const seed = seedCode !== null && provider !== null && model !== null ? { file, code: seedCode, provider, model } : null;
  return { issues, seed };
}

const VERSIONS_DIR = join(resolveProjectRoot(), "backend", "alembic", "versions");

/** The script that answers, per seed, whether its code is the one the app derives from its model. */
const LLM_CODE_CHECK = [
  "import json, sys",
  "from app.schemas.llm import LlmBase",
  "for seed in json.load(sys.stdin):",
  '    if not LlmBase.code_follows_model(seed["code"], seed["provider"], seed["model"]):',
  '        print(json.dumps({**seed, "slug": LlmBase.model_slug(seed["model"])}))',
].join("\n");

/**
 * Every unpushed `llm` seed revision against the registration standard. A pushed
 * one is immutable (rule://backend-migrations); 509 renamed what 424 seeded.
 */
export function llmSeedIssues(): string[] {
  if (!existsSync(VERSIONS_DIR)) return [];
  const issues: string[] = [];
  const seeds: LlmSeed[] = [];
  for (const file of readdirSync(VERSIONS_DIR).filter((f: string) => f.endsWith(".py")).sort()) {
    if (isPushedMigration(join("backend", "alembic", "versions", file))) continue;
    const shape = llmSeedShapeIssues(file, readFileSync(join(VERSIONS_DIR, file), "utf-8"));
    issues.push(...shape.issues);
    if (shape.seed !== null) seeds.push(shape.seed);
  }
  if (seeds.length === 0) return issues;
  if (!existsSync(PYTHON)) return [...issues, `no ${PYTHON} — run make -C backend install (llm seed codes unchecked)`];
  const run = spawnSync(PYTHON, ["-c", LLM_CODE_CHECK], {
    cwd: BACKEND_DIR,
    encoding: "utf-8",
    input: JSON.stringify(seeds),
    env: { ...exampleSettings(), ...hostEnv(), PYTHONPATH: BACKEND_DIR },
    timeout: 120_000,
  });
  if (run.status !== 0) {
    return [...issues, `llm seed codes unread: ${String(run.stderr).trim().split("\n").slice(-3).join(" | ")}`];
  }
  for (const line of String(run.stdout).split("\n").filter(Boolean)) {
    const bad = JSON.parse(line) as LlmSeed & { slug: string };
    issues.push(
      `alembic/versions/${bad.file}: seeds code "${bad.code}" for ${bad.provider} model "${bad.model}" — ` +
        `the code is derived from the model ("${bad.slug}" for a hosted one, "<server>-${bad.slug}" for an OPENAI_COMPATIBLE one)`,
    );
  }
  return issues;
}

/**
 * The checks run against planted cases before they judge the tree: a pattern
 * that stopped matching its own bad case would report a clean tree forever.
 * Each bad case is an edge an earlier version of these patterns let through.
 */
const SELF_TEST: ReadonlyArray<{ name: string; path: string; code: string; fires: boolean }> = [
  { name: "aliased constructor", path: "agent/x.py", code: "from deepagents import create_deep_agent as build\n", fires: true },
  { name: "module-attribute constructor", path: "agent/x.py", code: "import deepagents\ng = deepagents.create_deep_agent(m)\n", fires: true },
  { name: "langchain create_agent", path: "agent/x.py", code: "from langchain.agents import create_agent\n", fires: true },
  { name: "subagent spec outside build.py", path: "agent/x.py", code: "from deepagents.middleware.subagents import SubAgent\n", fires: true },
  { name: "one-line stream without a limit", path: "agent/x.py", code: "from app.core.tracing import traced_llm\ng = deep_agent(model=m)\nasync for p in g.astream({}, stream_mode='updates'):\n    pass\n", fires: true },
  { name: "ainvoke without a limit", path: "agent/x.py", code: "g = deep_agent(model=m)\nwith traced_llm(i):\n    await g.ainvoke({})\n", fires: true },
  { name: "limit only in a comment", path: "agent/x.py", code: "g = deep_agent(model=m)\nwith traced_llm(i):\n    await g.ainvoke(\n        {},  # recursion_limit later\n    )\n", fires: true },
  { name: "run outside traced_llm", path: "agent/x.py", code: "g = deep_agent(model=m)\nawait g.ainvoke({}, config={'recursion_limit': 5})\n", fires: true },
  { name: "aliased in-memory saver", path: "agent/x.py", code: "from langgraph.checkpoint.memory import InMemorySaver as S\n", fires: true },
  { name: "aliased init_chat_model", path: "agent/x.py", code: "from langchain.chat_models import init_chat_model as icm\n", fires: true },
  { name: "another provider package", path: "agent/x.py", code: "from langchain_anthropic import ChatAnthropic\n", fires: true },
  { name: "community provider", path: "agent/x.py", code: "from langchain_community.chat_models import ChatOllama\n", fires: true },
  { name: "vendor SDK from its namespace", path: "agent/x.py", code: "from google import genai\n", fires: true },
  { name: "vendor SDK module", path: "agent/x.py", code: "import anthropic\n", fires: true },
  { name: "shell middleware", path: "agent/x.py", code: "from langchain.agents.middleware import ShellToolMiddleware\n", fires: true },
  { name: "framework in a router", path: "routers/x.py", code: "from langgraph.types import Command\n", fires: true },
  { name: "the constructor in a guard module", path: "agent/harness/guards.py", code: "from deepagents import create_deep_agent\n", fires: true },
  { name: "the constructor module itself", path: AGENT_MODULE.build, code: "from deepagents import create_deep_agent\nfrom deepagents.middleware.subagents import SubAgent\n", fires: false },
  { name: "a bounded, traced run", path: "agent/x.py", code: "from app.core.tracing import traced_llm\ng = deep_agent(model=m, middleware=[ConversationMemory(t)])\nwith traced_llm(i):\n    async for p in g.astream(\n        {},\n        config={'recursion_limit': 12},\n    ):\n        pass\n", fires: false },
  { name: "a model call, not a graph", path: "agent/roles/llm.py", code: "answer = await model.ainvoke(message)\n", fires: false },
  { name: "a name in prose", path: "agent/x.py", code: "\"\"\"Never `create_agent` here; MemorySaver is refused.\"\"\"\n# init_chat_model is not used\nx = 1\n", fires: false },
  { name: "the provider transport", path: "core/llm.py", code: "from langchain_openai import ChatOpenAI\nfrom openai import OpenAIError\n", fires: false },
  { name: "rules text in code", path: AGENT_MODULE.prompt, code: "RULES = \"\"\"\\\n너는 안내 에이전트다.\n\"\"\"\n", fires: true },
  { name: "annotated rules constant", path: AGENT_MODULE.report, code: "REPORT_RULES: str = (\n    \"너는 분석가다\"\n)\n", fires: true },
  { name: "a route handler named create_agent", path: "routers/agent.py", code: "async def create_agent(data: AgentCreateRequest) -> AgentReadResponse:\n    return x\n", fires: false },
  { name: "rules named in prose", path: AGENT_MODULE.prompt, code: "# RULES = \"old\" moved to agent_prompt\nSTATE_PATH = re.compile(r\"x\")\ncheck_rules(rules, TOOLS)\n", fires: false },
  { name: "hand-made tool answer", path: "agent/x.py", code: "from langchain_core.tools import StructuredTool\nasync def run() -> str:\n    return json.dumps({\"status\": \"ok\"})\n", fires: true },
  { name: "wrapped hand-made tool answer", path: "agent/x.py", code: "from langchain_core.tools import StructuredTool\nasync def run() -> str:\n    return json.dumps(\n        {\"status\": \"ok\"}\n    )\n", fires: true },
  { name: "answer built by answer.py", path: "agent/x.py", code: "from langchain_core.tools import StructuredTool\nasync def run() -> str:\n    return dumps(answered(\"x\", {}))\n", fires: false },
  { name: "JSON returned where no tool is built", path: AGENT_MODULE.runner, code: "def _asked(run) -> str:\n    return json.dumps({\"question\": run.question})\n", fires: false },
  // The conversation's memory (memoryIssues): each invariant with the edit that would undo it.
  { name: "a chat agent with no thread", path: AGENT_MODULE.chat, code: "agent = deep_agent(\n    model=m,\n    middleware=[ConversationMemory(toolkit)],\n)\n", fires: true },
  { name: "a chat agent on its thread", path: AGENT_MODULE.chat, code: "agent = deep_agent(\n    model=m,\n    middleware=[ConversationMemory(toolkit), *_turn_middleware()],\n    checkpointer=checkpointer,\n)\n", fires: false },
  { name: "a role without its memory", path: AGENT_MODULE.report, code: "reader = subagent(\n    name=COLLECTOR,\n    middleware=[_rate_limit_retry()],\n)\n", fires: true },
  { name: "memory named only in a comment", path: AGENT_MODULE.report, code: "reader = subagent(\n    name=COLLECTOR,\n    # ConversationMemory(toolkit) later\n    middleware=[_rate_limit_retry()],\n)\n", fires: true },
  { name: "memory outside the middleware list", path: AGENT_MODULE.report, code: "reader = subagent(\n    tools=[ConversationMemory(toolkit)],\n    middleware=[_rate_limit_retry()],\n)\n", fires: true },
  { name: "every role with its memory", path: AGENT_MODULE.report, code: "reader = subagent(\n    middleware=[ConversationMemory(toolkit), _rate_limit_retry()],\n)\nreturn deep_agent(\n    middleware=[ConversationMemory(toolkit), TodoListMiddleware()],\n    subagents=[reader],\n)\n", fires: false },
  { name: "the constructors themselves", path: AGENT_MODULE.build, code: "def deep_agent(\n    *,\n    model: BaseChatModel,\n) -> X:\n    return create_deep_agent(model)\ndef subagent(\n    *,\n    name: str,\n) -> SubAgent:\n    return {}\n", fires: false },
  { name: "a report on a thread", path: AGENT_MODULE.report, code: "return deep_agent(\n    middleware=[ConversationMemory(toolkit)],\n    checkpointer=saver,\n)\n", fires: true },
  { name: "a report handed the transcript", path: AGENT_MODULE.runner, code: "from app.services.agent.conversation import AgentConversationService\n", fires: true },
  { name: "the transcript named in a docstring", path: AGENT_MODULE.runner, code: "def _report(self):\n    \"\"\"Never AgentConversationService: the ask stands alone.\"\"\"\n    return None\n", fires: false },
  { name: "a conversation key back in the store", path: AGENT_MODULE.store, code: "async def save_ref(self, c, ref, call_id):\n    await self._set(_key(\"conv\", c, \"refs\"), {ref: call_id}, 60)\n", fires: true },
  { name: "a refs map in a Redis hash", path: AGENT_MODULE.store, code: "async def save(self, key, ref, call_id):\n    await self.redis.hset(key, ref, call_id)\n", fires: true },
  { name: "the store's own kinds", path: AGENT_MODULE.store, code: "await self._set(_key(\"call\", call_id), call, 60)\nawait self._get(_key( 'result', call_id))\nawait self._set(_key(\"memo\", s, t, h), m, 60)\n", fires: false },
  { name: "a page in the conversation's state", path: AGENT_MODULE.state, code: "class ConversationState(AgentState):\n    \"\"\"Names.\"\"\"\n\n    refs: Annotated[NotRequired[dict[str, str]], _merged_refs]\n    pages: NotRequired[dict[str, Any]]\n\n\nclass ConversationMemory(AgentMiddleware):\n    state_schema = ConversationState\n", fires: true },
  { name: "the state's names only", path: AGENT_MODULE.state, code: "class ConversationState(AgentState):\n    \"\"\"Names.\"\"\"\n\n    refs: Annotated[NotRequired[dict[str, str]], _merged_refs]\n    subject: Annotated[NotRequired[dict[str, Any]], _latest_subject]\n    run_from: Annotated[NotRequired[int], UntrackedValue, PrivateStateAttr]\n\n\nclass ConversationMemory(AgentMiddleware):\n    state_schema = ConversationState\n", fires: false },
  { name: "the answer checked outside the closing call", path: AGENT_MODULE.build, code: "def _guards(prompt, offered, answer, model_calls):\n    return [\n        UniformAnswers(),\n        *checked,\n        ClosingCall(model_calls, None),\n        PromptStamp(prompt),\n    ]\n", fires: true },
  { name: "the answer checked innermost", path: AGENT_MODULE.build, code: "def _guards(prompt, offered, answer, model_calls):\n    return [\n        UniformAnswers(),\n        ClosingCall(model_calls, None),\n        PromptStamp(prompt),\n        *checked,\n    ]\n", fires: false },
  { name: "a thread keyed by the conversation alone", path: AGENT_MODULE.state, code: "def chat_thread(user_id: str, conversation_id: str) -> str:\n    return f\"chat:{conversation_id}\"\n", fires: true },
  { name: "a thread keyed by both", path: AGENT_MODULE.state, code: "def chat_thread(user_id: str, conversation_id: str) -> str:\n    \"\"\"Keyed by its asker.\"\"\"\n    return f\"chat:{user_id}:{conversation_id}\"\n", fires: false },
  { name: "a run on the client's id", path: AGENT_MODULE.chat, code: "config = {\"configurable\": {\"thread_id\": context.conversation_id}}\n", fires: true },
  { name: "a run on a hand-built id", path: AGENT_MODULE.chat, code: "config = {\"configurable\": {\"thread_id\": f\"chat:{conversation_id}\"}}\n", fires: true },
  { name: "a run on the context's thread", path: AGENT_MODULE.chat, code: "a = {\"configurable\": {\"thread_id\": context.thread_id}}\nb = {\"configurable\": {\"thread_id\": thread_id, \"x\": 1}}\nc = {\"thread_id\": chat_thread(u, c)}\n", fires: false },
  { name: "a conversation deleted, its thread kept", path: "routers/library.py", code: "async def delete_chat_conversation(s, u):\n    await s.delete_conversation(i, u.username)\n    return {\"ok\": True}\n", fires: true },
  { name: "a thread deleted by the client's id", path: "routers/library.py", code: "async def delete_chat_conversation(s, saver, u):\n    c = await s.delete_conversation(i, u.username)\n    await saver.adelete_thread(c)\n", fires: true },
  { name: "a conversation deleted with its thread", path: "routers/library.py", code: "async def delete_chat_conversation(s, saver, u):\n    c = await s.delete_conversation(i, u.username)\n    await saver.adelete_thread(chat_thread(str(u.id), c))\n", fires: false },
  { name: "a turn run before ownership is asked", path: "routers/library.py", code: "async def ask_chat(s, d, u):\n    async for p in run_turn(model=m):\n        yield p\n    await s.get_conversation_by_conversation_id(d.conversation_id, u.username)\n", fires: true },
  { name: "a turn run with no ownership asked", path: "routers/library.py", code: "async def ask_chat(s, d, u):\n    async for p in run_turn(model=m):\n        yield p\n", fires: true },
  { name: "a turn run after ownership is asked", path: "routers/library.py", code: "async def ask_chat(s, d, u):\n    await s.get_conversation_by_conversation_id(d.conversation_id, u.username)\n    async for p in run_turn(model=m):\n        yield p\n", fires: false },
  { name: "the Postgres saver outside its module", path: AGENT_MODULE.state, code: "from langgraph.checkpoint.postgres.aio import AsyncPostgresSaver\n", fires: true },
  { name: "the driver outside its module", path: AGENT_MODULE.chat, code: "from psycopg_pool import AsyncConnectionPool\n", fires: true },
  { name: "the saver's own module", path: AGENT_MODULE.checkpoint, code: "from langgraph.checkpoint.postgres.aio import AsyncPostgresSaver\nfrom psycopg.rows import dict_row\nfrom psycopg_pool import AsyncConnectionPool\n", fires: false },
  { name: "the saver's interface", path: AGENT_MODULE.state, code: "from langgraph.checkpoint.base import BaseCheckpointSaver\n", fires: false },
];

const PIN_SELF_TEST: ReadonlyArray<{ name: string; pyproject: string | null; fires: boolean; pin?: string }> = [
  { name: "exact pin", pyproject: '"deepagents==0.7.19", # pinned', fires: false },
  { name: "wildcard", pyproject: '"deepagents==0.7.*",', fires: true },
  { name: "range", pyproject: '"deepagents>=0.7.19",', fires: true },
  { name: "extras with a range", pyproject: '"deepagents[x]>=0.7",', fires: true },
  { name: "missing", pyproject: '"langchain-core>=1",', fires: true },
  { name: "checkpointer exact", pyproject: '"langgraph-checkpoint-postgres==3.1.2",', fires: false, pin: "langgraph-checkpoint-postgres" },
  { name: "checkpointer range", pyproject: '"langgraph-checkpoint-postgres>=3.1",', fires: true, pin: "langgraph-checkpoint-postgres" },
  { name: "checkpointer missing, its base pinned", pyproject: '"langgraph-checkpoint==4.2.0",', fires: true, pin: "langgraph-checkpoint-postgres" },
];

/** Every self-test case that no longer behaves as it did when it was written. */
export function selfTestIssues(): string[] {
  const issues: string[] = [];
  for (const test of SELF_TEST) {
    const fired = frameworkIssues(test.path, test.code).length > 0;
    if (fired !== test.fires) {
      issues.push(`lib/backend-agent.ts self-test "${test.name}": expected ${test.fires ? "an issue" : "none"}, got ${fired ? "an issue" : "none"} — the check no longer judges this edge`);
    }
  }
  for (const test of PIN_SELF_TEST) {
    const fired = pinIssuesFor(test.pyproject, true, test.pin).length > 0;
    if (fired !== test.fires) {
      issues.push(`lib/backend-agent.ts pin self-test "${test.name}": expected ${test.fires ? "an issue" : "none"}, got ${fired ? "an issue" : "none"}`);
    }
  }
  // The rule-doc and entity-route checks, each on a planted tree: a module with
  // no row, a row with no module and an unnamed control tool; an entity route
  // set aside, and a sub-resource route that may be.
  const rule = "# R\n\n## Layout\n\n| a | b |\n|---|---|\n| `app/agent/a.py` | x |\n| `app/agent/gone.py` | y |\n\n## Next\n`known`\n";
  const drift = ruleDocIssues([["agent/a.py", 'A_TOOL_NAME = "known"'], ["agent/b.py", 'B_TOOL_NAME = "hidden"']], rule);
  if (drift.length !== 3) issues.push(`lib/backend-agent.ts rule-doc self-test: expected 3 issues, got ${drift.length}`);
  issues.push(...agentApiSelfTestIssues());
  issues.push(...llmSeedSelfTestIssues());
  return issues;
}

/** Planted seed revisions: the conforming shape, and each way a seed has gone wrong. */
function llmSeedSelfTestIssues(): string[] {
  const good = [
    'CODE = "claude-sonnet-5-5"\nPROVIDER = "ANTHROPIC"\nMODEL = "claude-sonnet-5-5"\n',
    'def upgrade():\n    llm = sa.table("llm", sa.column("code"))\n',
    '    op.bulk_insert(llm, [{"code": CODE, "active": False}])\n',
  ].join("");
  const cases: ReadonlyArray<{ name: string; file: string; source: string; issues: number }> = [
    { name: "the conforming seed", file: "508_seed_claude_sonnet_5_5_llm.py", source: good, issues: 0 },
    { name: "a seeded key", file: "508_seed_claude_sonnet_5_5_llm.py", source: good.replace('"active": False', '"active": False, "api_token": "sk"'), issues: 1 },
    { name: "a seed switched on", file: "508_seed_claude_sonnet_5_5_llm.py", source: good.replace("False", "True"), issues: 1 },
    { name: "a seed named for nothing", file: "508_seed_claude_llm.py", source: good, issues: 1 },
    { name: "rows without constants", file: "508_seed_claude_sonnet_5_5_llm.py", source: good.replace(/^CODE = .*\n/m, ""), issues: 1 },
    { name: "a rename, not a seed", file: "509_rename_llm.py", source: 'llm = sa.table("llm")\nop.execute(llm.update())\n', issues: 0 },
  ];
  const issues: string[] = [];
  for (const test of cases) {
    const got = llmSeedShapeIssues(test.file, test.source).issues.length;
    if (got !== test.issues) {
      issues.push(`lib/backend-agent.ts llm seed self-test "${test.name}": expected ${test.issues} issue(s), got ${got}`);
    }
  }
  return issues;
}

/** Where `app.agent` may be imported from: the entry points that start a turn. */
const AGENT_IMPORTERS = /^(?:agent\/|routers\/|dependencies\/|main\.py$)/;

const AGENT_IMPORT = /^\s*(?:from\s+app\.agent(?:\.\w+)*\s+import|import\s+app\.agent\b)/m;
const REPOSITORY_IMPORT = /^\s*(?:from\s+app\.repositories(?:\.\w+)*\s+import|import\s+app\.repositories\b)/m;
const STORE_NAMESPACE = /["']agent:v\d+:/;
const TOOLS_CONSTANT = /^TOOLS\s*(?::[^=\n]*)?=/m;
const TOOL_NAME = /\bname\s*=\s*["']([^"']+)["']/g;
const ITEM_MODEL = /\bitem_model\s*=\s*(\w+)/g;

/** A module-level rules constant: `RULES = """…`, `REPORT_RULES: str = (…`. */
const RULES_CONSTANT = /^((?:[A-Z][A-Z0-9_]*_)?RULES)\s*(?::[^=\n]+)?=\s*(?:"|'|\(|f")/m;

/** A path into a bound result as the prompt writes it: `/<ref>/data/items`. */
const STATE_PATH = /\/<ref>\/([a-z_]+)(?:\/([a-z_]+))?/g;

/** A chart key a description names: `xKey 는 "key"`, `yKey: "record_count"`. */
const CHART_KEY = /\b(?:xKey|yKey|nameKey|valueKey)\b[^"\n]{0,8}"(\w+)"/g;

/** Every issue the agent boundaries raise; dormant for the agent half until `app/agent/` exists. */
export function checkAgentSync(): string[] {
  const modules = appModules();
  if (modules.length === 0) return ["backend/app: no Python module found — the agent boundaries compared nothing"];
  const issues: string[] = [...selfTestIssues()];
  for (const [path, content] of modules) {
    issues.push(...frameworkIssues(path, content));
    if (!AGENT_IMPORTERS.test(path) && AGENT_IMPORT.test(content)) {
      issues.push(
        `app/${path}: imports app.agent — a turn is started by a router, a dependency or the ` +
          "lifespan; a lower layer that called the agent would put a model call inside its transaction",
      );
    }
  }
  const agentModules = modules.filter(([path]) => path.startsWith("agent/"));
  if (!existsSync(join(APP_DIR, "agent"))) {
    return [...issues, ...dormant("check-backend-agent", "no backend/app/agent/ layer yet")];
  }
  for (const [path, content] of agentModules) {
    if (REPOSITORY_IMPORT.test(content)) {
      issues.push(
        `app/${path}: imports app.repositories — the agent reaches data through a service, which ` +
          "owns the transaction; a tool holding a repository is a service with no name",
      );
    }
    if (path !== AGENT_MODULE.store && STORE_NAMESPACE.test(content)) {
      issues.push(
        `app/${path}: spells the agent store namespace — keys are built in app/${AGENT_MODULE.store} ` +
          "alone, so a layout change is one file",
      );
    }
    if (path.startsWith("agent/tools/")) {
      issues.push(...toolIssues(path, content));
      // The agent API: `agent/tools/<domain>.py` mirrors `routers/agent_<domain>.py`.
      const router = join(APP_DIR, "routers", `agent_${path.replace(/^agent\/tools\//, "")}`);
      issues.push(...toolContractIssues(path, content, existsSync(router) ? readFileSync(router, "utf-8") : null));
    }
  }
  const pyproject = join(resolveProjectRoot(), "backend", "pyproject.toml");
  const declared = existsSync(pyproject) ? readFileSync(pyproject, "utf-8") : null;
  const imports: Record<string, string> = { deepagents: "deepagents", "langgraph-checkpoint-postgres": String.raw`langgraph\.checkpoint\.postgres` };
  for (const pin of PINS) {
    const used = modules.some(([, content]) => importOf(imports[pin.name]).test(codeOnly(content)));
    issues.push(...pinIssuesFor(declared, used, pin.name));
  }
  issues.push(...vocabularyIssues(modules));
  issues.push(...ruleDocIssues(agentModules));
  issues.push(...agentApiIssues(modules));
  issues.push(...llmSeedIssues());
  return issues;
}

/**
 * The rule describes the layer that exists. Every `app/agent/<dir>/*.py` module is a
 * row of rule://backend-agent's Layout table and every row names a module that
 * exists; every control tool (`*_TOOL_NAME = "…"`) is named in the rule. The
 * table is how a reader finds where a concern lives - measured: `entity.py`
 * (the entities offered as one tool) landed with no row, and the rule still
 * described the tools one by one.
 */
export function ruleDocIssues(agentModules: Array<[string, string]>, rule: string | null = readRule()): string[] {
  if (rule === null) return [`${RULE_PATH}: missing — the agent layer has no rule to describe it`];
  const issues: string[] = [];
  const layout = rule.split("\n## Layout\n")[1]?.split("\n## ")[0] ?? "";
  const rows = new Set([...layout.matchAll(/^\| `app\/(agent\/[\w/<>]+\.py)` \|/gm)].map((m) => m[1]));
  const modules = agentModules
    .map(([path]) => path)
    .filter((path) => !path.endsWith("__init__.py") && !path.startsWith("agent/tools/"));
  for (const path of modules) {
    if (!rows.has(path)) issues.push(`${RULE_PATH}: Layout has no row for app/${path} — say what the module holds`);
  }
  for (const row of rows) {
    if (!row.includes("<") && !modules.includes(row)) issues.push(`${RULE_PATH}: Layout names app/${row}, which does not exist`);
  }
  for (const [path, content] of agentModules) {
    for (const match of content.matchAll(/^\w+_TOOL_NAME\s*=\s*"(\w+)"/gm)) {
      if (!rule.includes(`\`${match[1]}\``)) {
        issues.push(`${RULE_PATH}: control tool ${match[1]} (app/${path}) is named nowhere in the rule`);
      }
    }
  }
  return issues;
}

/**
 * What the agent API is generated from, read through the app itself: each
 * query entity's name, path segment and id parameter, and each declared edge
 * as the route spells it. One manifest per domain whose schemas declare
 * `ENTITIES` and `EDGES` (`schemas/<domain>/query.py`).
 */
interface AgentApiManifest {
  entities: Array<{ name: string; slug: string; param: string }>;
  edges: Array<{ source: string; param: string; edge: string }>;
}

const BACKEND_DIR = join(resolveProjectRoot(), "backend");
const PYTHON = join(BACKEND_DIR, ".venv", "bin", "python");

/** The manifest script for one domain: `{module}` its `query.py`; an id parameter is `<table>_id`. */
const AGENT_API_MANIFEST = ["import json", "from {module} import EDGES, ENTITIES"].join("\n") + `
slug = lambda name: name.replace("_", "-")
print(json.dumps({
    "entities": [{"name": e.name, "slug": slug(e.name), "param": e.model.__tablename__ + "_id"} for e in ENTITIES],
    "edges": [{"source": slug(s.name), "param": s.model.__tablename__ + "_id", "edge": slug(edge.name)} for s, edge, _ in EDGES],
}))
`;

/** The manifest of one domain, or why it could not be read. */
function readAgentApiManifest(domain: string): AgentApiManifest | string {
  if (!existsSync(PYTHON)) return `no ${PYTHON} — run make -C backend install`;
  const script = AGENT_API_MANIFEST.replace("{module}", `app.schemas.${domain}.query`);
  const run = spawnSync(PYTHON, ["-c", script], {
    cwd: BACKEND_DIR,
    encoding: "utf-8",
    env: { ...exampleSettings(), ...hostEnv(), PYTHONPATH: BACKEND_DIR },
    timeout: 120_000,
    maxBuffer: 16 * 1024 * 1024,
  });
  if (run.status !== 0) return `agent API manifest unread: ${String(run.stderr).trim().split("\n").slice(-3).join(" | ")}`;
  return JSON.parse(String(run.stdout)) as AgentApiManifest;
}

/**
 * The agent API is the declarations, route for route (rule://backend-agent,
 * Tools Are The Agent API). Per domain with a `schemas/<domain>/query.py`:
 *
 * - (a) every query entity has its list, `/facets` and `/rank` routes in
 *   `routers/agent_<domain>.py`;
 * - (b) every declared edge (`EDGES`) has its related-rows route there,
 *   `GET <prefix>/<source>/{<source id>}/<edge>`;
 * - (c) every other route of the agent router is a composed read a declared
 *   tool is the view of - `toolContractIssues` holds every route to a tool,
 *   so a route that is neither standard nor tooled cannot land;
 * - (d) every tool's endpoint is under the agent router's prefix (`/agent/`) -
 *   the screen's `/<domain>/...` routes are the screen's.
 */
export function agentApiIssues(
  modules: Array<[string, string]>,
  manifestOf: (domain: string) => AgentApiManifest | string = readAgentApiManifest,
): string[] {
  const issues: string[] = [];
  const domains = modules
    .map(([path]) => /^schemas\/(\w+)\/query\.py$/.exec(path)?.[1])
    .filter((domain): domain is string => domain !== undefined);
  for (const domain of domains) {
    const toolsPath = `agent/tools/${domain}.py`;
    const routerPath = `routers/agent_${domain}.py`;
    const tools = modules.find(([path]) => path === toolsPath)?.[1];
    const router = modules.find(([path]) => path === routerPath)?.[1];
    if (tools === undefined || router === undefined) {
      issues.push(`app/${routerPath}: the ${domain} query entities have no agent API — declare the router and app/${toolsPath}`);
      continue;
    }
    const manifest = manifestOf(domain);
    if (typeof manifest === "string") {
      // No interpreter is a tree not set up; an app that cannot import its own
      // declarations is a broken tree, and its routes compared nothing.
      if (!existsSync(PYTHON)) issues.push(...dormant("check-backend-agent", manifest));
      else issues.push(`app/schemas/${domain}/query.py: ${manifest}`);
      continue;
    }
    const prefix = /APIRouter\(\s*prefix="([^"]*)"/.exec(router)?.[1] ?? "";
    const served = new Set(getRoutes(router).map((route) => route.signature));
    // 더할 데코레이터를 그대로 말한다 — 결과만 말하던 문구에 세션이 고칠 곳을 찾지 못하고 같은 위반을 되풀이했다.
    for (const entity of manifest.entities) {
      const base = `GET ${prefix}/${entity.slug}`;
      for (const route of [`${base}/`, `${base}/facets`, `${base}/rank`]) {
        if (!served.has(route)) {
          issues.push(
            `app/${routerPath}: entity ${entity.name} has no ${route} — the agent API serves every ` +
              `entity's list, facets and rank; add \`@router.get("${route.slice(`GET ${prefix}`.length)}")\` ` +
              "to that router with a handler shaped like the other entities' handler for the same " +
              "route there",
          );
        }
      }
    }
    for (const edge of manifest.edges) {
      const route = `GET ${prefix}/${edge.source}/{${edge.param}}/${edge.edge}`;
      if (!served.has(route)) {
        issues.push(
          `app/${routerPath}: edge ${edge.source}.${edge.edge} has no ${route} — every declared edge ` +
            `is a related-rows route of the agent API; add \`@router.get("${route.slice(`GET ${prefix}`.length)}")\` ` +
            "to that router with a handler shaped like its other related-rows handlers",
        );
      }
    }
    for (const tool of declaredTools(tools)) {
      if (tool.endpoint !== null && !tool.endpoint.startsWith(`GET ${prefix}/`)) {
        issues.push(`app/${toolsPath}: ${tool.name} is the view of ${tool.endpoint} — a tool is the agent API's view (${prefix}), the screen's route is not`);
      }
    }
  }
  return issues;
}

/** The five counter-cases of `agentApiIssues`, each planted on one tree and expected as one issue. */
function agentApiSelfTestIssues(): string[] {
  const manifest: AgentApiManifest = {
    entities: [{ name: "title", slug: "title", param: "library_title_id" }],
    edges: [{ source: "title", param: "library_title_id", edge: "holdings" }],
  };
  const route = (path: string, returns: string): string => `@router.get("${path}")\nasync def h(\n    current_user: CurrentUserDep,\n) -> ${returns}:\n    pass\n`;
  const router = (extra = "", drop = ""): string =>
    `router = APIRouter(prefix="/agent/library")\n${["/title/", "/title/facets", "/title/rank", "/title/{library_title_id}/holdings"]
      .filter((path) => path !== drop)
      .map((path) => route(path, "Page[X]"))
      .join("")}${extra}`;
  const tool = (endpoint: string): string => `    Tool(\n        name="library_search_titles",\n        purpose="x",\n        kind="search",\n        endpoint="${endpoint}",\n        item_model=X,\n    ),\n`;
  const tools = (endpoint: string): string => `TOOLS = (\n${tool(endpoint)})\n`;
  const tree = (routerSource: string, toolsSource: string): Array<[string, string]> => [
    ["schemas/library/query.py", "ENTITIES = ()"],
    ["routers/agent_library.py", routerSource],
    ["agent/tools/library.py", toolsSource],
  ];
  const cases: Array<[string, Array<[string, string]>, number]> = [
    ["a whole tree", tree(router(), tools("GET /agent/library/title/")), 0],
    ["an edge route missing", tree(router("", "/title/{library_title_id}/holdings"), tools("GET /agent/library/title/")), 1],
    ["a tool on a screen route", tree(router(), tools("GET /library/title/")), 1],
    ["an entity's facets missing", tree(router("", "/title/facets"), tools("GET /agent/library/title/")), 1],
  ];
  const issues: string[] = [];
  for (const [name, modules, expected] of cases) {
    const found = agentApiIssues(modules, () => manifest).length;
    if (found !== expected) issues.push(`lib/backend-agent.ts agent-api self-test "${name}": expected ${expected} issue(s), got ${found}`);
  }
  // An extra route is the tool contract's: a route no tool calls is the one issue naming it.
  const extra = toolContractIssues("agent/tools/library.py", tools("GET /agent/library/title/"), router(route("/x/", "Page[X]")));
  const unnamed = extra.filter((issue) => issue.includes("GET /agent/library/x/ has no tool")).length;
  if (unnamed !== 1) issues.push(`lib/backend-agent.ts agent-api self-test "an extra route": expected 1 issue naming it, got ${unnamed}`);
  return issues;
}

function readRule(): string | null {
  const path = join(resolveProjectRoot(), RULE_PATH);
  return existsSync(path) ? readFileSync(path, "utf-8") : null;
}

/** What the model is told, against what is declared - in the code, the component rows and the rules rows. */
function vocabularyIssues(modules: Array<[string, string]>): string[] {
  const tools = modules.filter(([path]) => path.startsWith("agent/tools/"));
  const declared = new Set(tools.flatMap(([, content]) => [...content.matchAll(TOOL_NAME)].map((m) => m[1])));
  const domains = tools.map(([path]) => path.replace(/^agent\/tools\//, "").replace(/\.py$/, ""));
  const verbs = new Set([...declared].map((name) => name.split("_")[1]));
  const toolName = new RegExp(`\\b(?:${domains.join("|")})_(?:${[...verbs].join("|")})_[a-z0-9_]+\\b`, "g");
  const stateKeys = stateValueKeys(modules);
  // A ranking's page adds `row_total` beside a page's own fields (rule://backend-query).
  const pageKeys = new Set([...classFields(schemaClasses(), "Page"), ...classFields(schemaClasses(), "RankPage")]);
  const itemFields = new Set(
    tools.flatMap(([, content]) =>
      [...content.matchAll(ITEM_MODEL)].flatMap((m) => [...classFields(schemaClasses(), m[1])]),
    ),
  );
  if (declared.size === 0 || stateKeys.size === 0 || pageKeys.size === 0 || itemFields.size === 0) {
    return ["app/agent: the tools, the state a call leaves or its item fields read as empty — the vocabulary compared nothing"];
  }

  // What an operator writes (a component row, the active wording of an agent)
  // names kinds, not tools: the prompt generates each kind's tools, and a name
  // written here is a second list that misses the next tool.
  const written: Array<[string, string]> = [];
  // The active wordings alone: a rule names no component - how one is used is
  // its row's description, which the prompt indexes (`check_rules` refuses it on save).
  const rules: Array<[string, string]> = [];
  const codes: string[] = [];
  const texts: Array<[string, string]> = modules
    .filter(([path]) => path === AGENT_MODULE.prompt || path.startsWith("agent/tools/"))
    .map(([path, content]) => [`app/${path}`, content]);
  try {
    for (const line of queryDatabase(
      "SELECT jsonb_build_object('code', code, 'description', description)::text FROM component WHERE enabled",
    )) {
      const row = JSON.parse(line) as { code: string; description: string };
      codes.push(row.code);
      texts.push([`component row ${row.code}`, row.description]);
      written.push([`component row ${row.code}`, row.description]);
    }
  } catch (error: unknown) {
    dormant("check-backend-agent", `component descriptions unread: ${String(error).slice(0, 100)}`);
  }
  try {
    for (const line of queryDatabase(
      "SELECT jsonb_build_object('code', code, 'title', title, 'rules', rules, 'active', active)::text FROM agent_prompt",
    )) {
      const row = JSON.parse(line) as { code: string; title: string; rules: string; active: boolean };
      texts.push([`agent_prompt row ${row.code} "${row.title}"`, row.rules]);
      // An inactive wording is held to it when activated (`check_rules` runs on activation).
      if (row.active) {
        written.push([`agent_prompt row ${row.code} "${row.title}" (active)`, row.rules]);
        rules.push([`agent_prompt row ${row.code} "${row.title}" (active)`, row.rules]);
      }
    }
  } catch (error: unknown) {
    dormant("check-backend-agent", `agent_prompt rules unread: ${String(error).slice(0, 100)}`);
  }

  const issues: string[] = [];
  for (const [where, text] of written) {
    for (const name of new Set([...text.matchAll(toolName)].map((m) => m[0]))) {
      if (declared.has(name)) {
        issues.push(`${where}: names tool ${name} — a written wording speaks of a kind (search, rank, lookup, detail); the prompt lists each kind's tools`);
      }
    }
  }
  for (const [where, text] of rules) {
    for (const code of codes.filter((code) => new RegExp(`\\b${code}\\b`).test(text))) {
      issues.push(`${where}: names component ${code} — how a component is used is its own description, which the prompt indexes`);
    }
  }
  for (const [where, text] of texts) {
    for (const name of new Set([...text.matchAll(toolName)].map((m) => m[0]))) {
      if (!declared.has(name)) {
        issues.push(`${where}: names tool ${name}, which no agent/tools module declares — the model would call a name nothing answers`);
      }
    }
    for (const match of text.matchAll(STATE_PATH)) {
      const [path, first, second] = match;
      if (!stateKeys.has(first)) {
        issues.push(`${where}: binds ${path}, but a bound result holds ${[...stateKeys].join(", ")} (state_value) — the binding reads nothing`);
      } else if (first === "data" && second !== undefined && !pageKeys.has(second)) {
        issues.push(`${where}: binds ${path}, but a result's data is a Page of ${[...pageKeys].join(", ")}`);
      }
    }
    for (const match of text.matchAll(CHART_KEY)) {
      if (!itemFields.has(match[1])) {
        issues.push(`${where}: a chart key "${match[1]}" is no field of any tool's item model — the chart plots nothing`);
      }
    }
  }
  return issues;
}

/** The keys `state_value` puts at `/state/<ref>` once a call returns. */
function stateValueKeys(modules: Array<[string, string]>): Set<string> {
  const executor = modules.find(([path]) => path === AGENT_MODULE.executor)?.[1] ?? "";
  const body = /def state_value\([\s\S]*?(?=\n(?:def |class |# ===)|$)/.exec(executor)?.[0] ?? "";
  return new Set([...body.matchAll(/"(\w+)":/g)].map((m) => m[1]));
}

/**
 * Every `class Name(Bases):` under app/schemas, with its own field lines and its
 * bases - in `core/page.py`, the envelope every list answers (`Page`), and in
 * `engine/query.py`, where the one row every ranking answers (`RankRow`) is
 * declared beside the engine that fills it (rule://backend-query).
 */
function schemaClasses(): Map<string, { fields: string[]; bases: string[] }> {
  const classes = new Map<string, { fields: string[]; bases: string[] }>();
  const sources = [
    ...layerFiles(join(APP_DIR, "schemas")).map((file: string) => join(APP_DIR, "schemas", file)),
    join(APP_DIR, "engine", "query.py"),
  ];
  for (const path of sources) {
    const source = readFileSync(path, "utf-8");
    for (const match of source.matchAll(/^class (\w+)(?:\[\w+\])?\(([^)]*)\):\n([\s\S]*?)(?=\n(?:class |def |# ===)|(?![\s\S]))/gm)) {
      classes.set(match[1], {
        bases: match[2].split(",").map((base: string) => base.trim()),
        // Docstrings dropped first: a wrapped sentence that opens `    decides: free
        // text ...` read as a field named `decides` (measured on an item report filter model).
        fields: [...match[3].replace(/"""[\s\S]*?"""/g, "").matchAll(/^ {4}(\w+)\s*:/gm)]
          .map((m) => m[1])
          .filter((name) => name !== "model_config"),
      });
    }
  }
  return classes;
}

/** A schema class's fields, its bases' included. */
function classFields(classes: Map<string, { fields: string[]; bases: string[] }>, name: string): Set<string> {
  const found = classes.get(name);
  if (found === undefined) return new Set();
  const fields = new Set(found.fields);
  for (const base of found.bases) for (const field of classFields(classes, base)) fields.add(field);
  return fields;
}

/** One `Tool(...)` of a tools module: what the route comparison and the prose check read. */
interface DeclaredTool {
  name: string;
  endpoint: string | null;
  purpose: string;
  filterModel: string | null;
  itemModel: string;
  sortQuery: string | null;
  reads: boolean;
  /** A rank tool counting the rows its groups folded - it answers `RankPage`, not a bare page. */
  folds: boolean;
}

/** One GET route: its signature, the inputs it takes, its sort alias and what it answers. */
interface GetRoute {
  signature: string;
  inputs: string[];
  sort: string | null;
  returns: string;
}

/** Handler parameters that are not the caller's input: injected services, the user, the page. */
const NOT_INPUT = /Dep$/;
const PAGING_PARAMS = new Set(["offset", "limit", "order"]);

/** Every `Tool(` block of a tools module. */
export function declaredTools(content: string): DeclaredTool[] {
  return content.split(/\n {4}Tool\(\n/).slice(1).map((block) => {
    const purpose = /\bpurpose=\(?([\s\S]*?)\n {8}\w+=/.exec(block)?.[1] ?? "";
    return {
      name: /\bname="([^"]+)"/.exec(block)?.[1] ?? "",
      endpoint: /\bendpoint="([^"]+)"/.exec(block)?.[1] ?? null,
      purpose: [...purpose.matchAll(/"([^"]*)"/g)].map((m) => m[1]).join(""),
      filterModel: /\bfilter_model=(\w+)/.exec(block)?.[1] ?? null,
      itemModel: /\bitem_model=(\w+)/.exec(block)?.[1] ?? "",
      sortQuery: /\bsort_query=(\w+)/.exec(block)?.[1] ?? null,
      reads: /\bpaged=False\b/.test(block),
      folds: /\bkind="rank"/.test(block),
    };
  });
}

/** Every GET route a router serves: `GET /<prefix><path>`, its inputs, sort alias and answer. */
export function getRoutes(router: string): GetRoute[] {
  const prefix = /APIRouter\(\s*prefix="([^"]*)"/.exec(router)?.[1] ?? "";
  return routeHeads(router).filter((head) => head.verb === "get" && head.returns !== "").map((head) => {
    const parameters = splitTopLevel(head.params)
      .map((part) => /^(\w+)\s*:\s*([^=]+?)\s*(?:=.*)?$/s.exec(part.trim()))
      .filter((hit): hit is RegExpExecArray => hit !== null)
      .map((hit) => ({ name: hit[1], type: hit[2].trim() }));
    return {
      signature: `GET ${prefix}${head.path}`,
      inputs: parameters
        .filter((p) => !NOT_INPUT.test(p.type) && !PAGING_PARAMS.has(p.name) && p.name !== "sort")
        .map((p) => p.name)
        .sort(),
      sort: parameters.find((p) => p.name === "sort")?.type ?? null,
      returns: head.returns,
    };
  });
}

/** A parameter list split on its top-level commas - `Annotated[list[str], ...]` holds some. */
function splitTopLevel(text: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = "";
  for (const char of text) {
    if ("[(".includes(char)) depth += 1;
    if ("])".includes(char)) depth -= 1;
    if (char === "," && depth === 0) {
      parts.push(current);
      current = "";
    } else current += char;
  }
  if (current.trim() !== "") parts.push(current);
  return parts;
}

/**
 * A tool against the route it is the view of: the same inputs (the path's
 * parameters and the filter model's fields against the handler's), the same
 * sort alias, and the route's answer (`Page[X]` for a list tool, `X` for a read).
 * Measured: `has_events` sat in the item report filter model, so the tool took
 * it, while the route took no such parameter and no repository read it - the
 * model was offered a narrowing that silently did nothing.
 */
function signatureIssues(path: string, tool: DeclaredTool, route: GetRoute): string[] {
  const issues: string[] = [];
  const pathParams = [...(tool.endpoint ?? "").matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
  const filterFields = tool.filterModel === null ? [] : [...classFields(schemaClasses(), tool.filterModel)];
  const inputs = [...pathParams, ...filterFields].sort();
  if (inputs.join(",") !== route.inputs.join(",")) {
    const extra = inputs.filter((name) => !route.inputs.includes(name));
    const missing = route.inputs.filter((name) => !inputs.includes(name));
    issues.push(
      `app/${path}: ${tool.name} takes ${JSON.stringify(inputs)} but ${route.signature} takes ` +
        `${JSON.stringify(route.inputs)} (tool only: ${extra.join(", ") || "-"}; route only: ${missing.join(", ") || "-"}) ` +
        "— the tool is the route seen from the agent, input for input",
    );
  }
  if (tool.sortQuery !== route.sort) {
    issues.push(`app/${path}: ${tool.name} sorts by ${tool.sortQuery ?? "nothing"} but ${route.signature} by ${route.sort ?? "nothing"}`);
  }
  const answers = tool.reads ? tool.itemModel : tool.folds ? "RankPage" : `Page[${tool.itemModel}]`;
  if (answers !== route.returns) {
    // 고치는 쪽을 말한다 — 모양 선언이 빠진 세션이 이 검사(하네스 코드)를 고쳐 맞춘 적이 있다.
    issues.push(
      `app/${path}: ${tool.name} answers ${answers} but ${route.signature} answers ${route.returns} — the Tool( ` +
        "block declares its shape: `paged=False` for one object, `kind=\"rank\"` for a RankPage, neither " +
        "for Page[item_model]; make the declaration (or item_model) match the route",
    );
  }
  return issues;
}

/**
 * A tools module against its router (rule://backend-agent, Tools Mirror The API):
 * every tool names the endpoint it is the agent's view of and that endpoint is
 * served; every GET endpoint has a tool - a route no tool calls is dead; and a purpose - the only prose a declaration
 * writes - restates no structure: no tool name (a value source is a
 * `ValueSource`), no `GET /` path (the endpoint is a field). What the types
 * decide - every open `list[str]` filter has a lookup source, a rank row has
 * `key` and a number - is proven over every tools module by
 * `tests/agent/reads/test_tool.py`, which reads the real annotations.
 */
export function toolContractIssues(path: string, content: string, router: string | null): string[] {
  const tools = declaredTools(content);
  const names = tools.map((tool) => tool.name);
  const issues: string[] = [];
  for (const tool of tools) {
    if (tool.endpoint === null) {
      issues.push(`app/${path}: ${tool.name} names no endpoint= — a tool is the agent's view of one GET endpoint`);
    }
    const restated = names.filter((name) => tool.purpose.includes(name));
    if (restated.length > 0 || /GET \//.test(tool.purpose)) {
      issues.push(
        `app/${path}: ${tool.name}'s purpose restates structure (${[...restated, ...(/GET \//.test(tool.purpose) ? ["a GET path"] : [])].join(", ")}) — ` +
          "a value source is a ValueSource and the endpoint a field; the generated description says both",
      );
    }
  }
  if (router === null) return issues;
  const routes = getRoutes(router);
  const signatures = routes.map((route) => route.signature);
  const endpoints = new Set(tools.map((tool) => tool.endpoint));
  for (const tool of tools) {
    const route = routes.find((candidate) => candidate.signature === tool.endpoint);
    if (tool.endpoint !== null && route === undefined) {
      issues.push(`app/${path}: ${tool.name} is the view of ${tool.endpoint}, which the router does not serve`);
    } else if (route !== undefined) {
      issues.push(...signatureIssues(path, tool, route));
    }
  }
  for (const route of signatures) {
    if (endpoints.has(route)) continue;
    issues.push(`app/${path}: ${route} has no tool — declare one with endpoint="${route}", or remove the route no tool calls`);
  }
  return issues;
}

/** `TOOLS` is declared and every tool it names is `<domain>_<verb>_<noun>` after its file. */
function toolIssues(path: string, content: string): string[] {
  const domain = path.replace(/^agent\/tools\//, "").replace(/\.py$/, "");
  if (!TOOLS_CONSTANT.test(content)) {
    return [`app/${path}: declares no TOOLS — a tool module is the list of tools it registers`];
  }
  const names = [...content.matchAll(TOOL_NAME)].map((m) => m[1]);
  if (names.length === 0) {
    return [`app/${path}: TOOLS names no tool (no name="${domain}_…") — the parser compared nothing`];
  }
  return names
    .filter((name) => !new RegExp(`^${domain}_[a-z]+_[a-z0-9_]+$`).test(name))
    .map(
      (name) =>
        `app/${path}: tool '${name}' — a tool is named '${domain}_<verb>_<noun>' after its file, ` +
        "so a name in a span or a store key says which module answers it",
    );
}

/** `[path relative to app/, content]` for every module of every layer but tests, plus main.py. */
function appModules(): Array<[string, string]> {
  const modules: Array<[string, string]> = [];
  for (const layer of Object.keys(APP_LAYERS)) {
    if (layer === "tests") continue;
    for (const file of layerFiles(join(APP_DIR, layer))) {
      modules.push([`${layer}/${file}`, readFileSync(join(APP_DIR, layer, file), "utf-8")]);
    }
  }
  const main = join(APP_DIR, "main.py");
  if (existsSync(main)) modules.push(["main.py", readFileSync(main, "utf-8")]);
  return modules;
}
