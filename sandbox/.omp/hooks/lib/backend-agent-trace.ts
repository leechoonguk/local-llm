// @ts-expect-error — Node builtin, not project-compiled
import { existsSync, readFileSync } from "node:fs";
// @ts-expect-error — Node builtin, not project-compiled
import { join } from "node:path";
import { queryDatabase } from "./hook-postgres.ts";
import { resolveProjectRoot } from "./hook-project-root.ts";

/**
 * One chat conversation as Phoenix recorded it (rule://backend-agent, Tracing).
 *
 * The chat's URL names the conversation (`/library/chat?c=<conversation_id>`),
 * and every span of a turn - and of a report the turn started - carries that
 * id as `session.id`. A Phoenix **session** is therefore the conversation, and
 * each **trace** in it is one turn or one report: a trace is one request, so a
 * conversation of five turns is five traces, never one. This prints the
 * session's traces in order, each as the tree of its agent, model and tool
 * spans - what the model was asked, which tools it called with what, what
 * each answered, what the screen refused - with the Phoenix UI links.
 *
 * A tool's answer is shown as the model **read** it: a TOOL span records what
 * the tool returned before `UniformAnswers` put it in the one answer shape,
 * so a `task` read as prose there and as `{results, note}` by the planner -
 * measured, the hand-back could only be proven by digging the next model
 * call's input out of Phoenix. The answer read is that input's tool message,
 * matched by `tool_call_id`; a line marked `(raw)` found none.
 *
 * Reports filed before their spans took the conversation's session live in a
 * session of their own (`agent_run:<id>`); they are found through the
 * conversation's `agent_run` rows and printed beside the turns.
 *
 * CLI only (`make agent-trace c=<conversation id or chat URL>`): it reads a
 * running Phoenix and the database.
 */

declare const process: {
  argv: string[];
  exit(code?: number): never;
};
declare function fetch(url: string, init?: unknown): Promise<{ status: number; json(): Promise<unknown> }>;

// ============================================================
// Constants
// ============================================================

const projectRoot = resolveProjectRoot();

/** The backend's settings file: where the app itself reads Phoenix from. */
const BACKEND_ENV = join(projectRoot, "backend", ".env");

/** Span kinds that are the flow; CHAIN spans (middleware, graph nodes) are descended through. */
const SHOWN_KINDS = new Set(["AGENT", "LLM", "TOOL"]);

/** A middleware hook is an AGENT span of the framework's, not a step of the flow. */
const FRAMEWORK_SPAN = /Middleware\./;

/** How much of an input or output a line shows. */
const VALUE_WIDTH = 160;

/** Spans read per request; a report is a few hundred. */
const PAGE_LIMIT = 1000;

/** A tool message in a model call's input, as the instrumentor flattens it. */
const INPUT_TOOL_CALL_ID = /^llm\.input_messages\.(\d+)\.message\.tool_call_id$/;

/** The call a tool span answered, in its recorded output. */
const OUTPUT_TOOL_CALL_ID = /"tool_call_id":\s*"([^"]+)"/;

// ============================================================
// Types
// ============================================================

interface Span {
  id: string;
  name: string;
  context: { trace_id: string; span_id: string };
  parent_id: string | null;
  span_kind: string;
  start_time: string;
  end_time: string;
  status_code: string;
  status_message?: string;
  attributes: Record<string, unknown>;
}

interface Session {
  id: string;
  session_id: string;
  traces: Array<{ trace_id: string; start_time: string }>;
}

interface Phoenix {
  base: string;
  headers: Record<string, string>;
  projectId: string;
}

// ============================================================
// Functions
// ============================================================

export async function traceConversation(argument: string): Promise<string[]> {
  const conversationId = conversationOf(argument);
  const phoenix = await connect();
  if (typeof phoenix === "string") return [phoenix];
  const lines: string[] = [];
  const sessions = [conversationId, ...legacyThreadSessions(conversationId), ...legacyReportSessions(conversationId)];
  const traces: Array<{ trace_id: string; start_time: string; session: Session }> = [];
  for (const sessionId of sessions) {
    const session = await read<{ data: Session }>(phoenix, `/v1/sessions/${encodeURIComponent(sessionId)}`);
    if (session === null) continue;
    for (const trace of session.data.traces) traces.push({ ...trace, session: session.data });
    lines.push(`session ${sessionId} — ${session.data.traces.length} trace(s) — ${phoenix.base}/projects/${phoenix.projectId}/sessions/${session.data.id}`);
  }
  if (traces.length === 0) return [`no Phoenix session ${conversationId} — was the conversation asked with tracing on (PHOENIX_BASE_URL)?`];
  traces.sort((a, b) => a.start_time.localeCompare(b.start_time));
  for (const trace of traces) {
    const spans = await traceSpans(phoenix, trace.trace_id);
    lines.push("", ...flow(spans, phoenix, trace.trace_id));
  }
  return lines;
}

/** The conversation id a chat URL names (`?c=`), or the argument itself. */
function conversationOf(argument: string): string {
  const linked = /[?&]c=([^&#]+)/.exec(argument)?.[1];
  return decodeURIComponent(linked ?? argument).trim();
}

/** Reports of the conversation filed before their spans joined its session. */
function legacyReportSessions(conversationId: string): string[] {
  if (!/^[\w-]+$/.test(conversationId)) return [];
  try {
    return queryDatabase(
      `SELECT 'agent_run:' || id FROM agent_run WHERE conversation_id = '${conversationId}' ORDER BY created_at`,
    );
  } catch {
    return [];
  }
}

/**
 * Turns filed under the conversation's checkpointer thread (`chat:<user id>:<id>`)
 * rather than the conversation: the LangChain instrumentor took `session.id` off
 * LangGraph's `thread_id` metadata until the turn named `session_id` itself, and
 * Phoenix filed the trace under that. Those traces are recorded and stay where
 * they are, so the thread's session is read beside the conversation's.
 */
function legacyThreadSessions(conversationId: string): string[] {
  if (!/^[\w-]+$/.test(conversationId)) return [];
  try {
    return queryDatabase(
      `SELECT 'chat:' || u.id || ':' || c.conversation_id FROM agent_conversation c ` +
        `JOIN "user" u ON u.username = c.created_by WHERE c.conversation_id = '${conversationId}'`,
    );
  } catch {
    return [];
  }
}

/** Phoenix as the backend is configured to export to it, and the project's id. */
async function connect(): Promise<Phoenix | string> {
  const env = readEnv(BACKEND_ENV);
  const base = env.get("PHOENIX_BASE_URL");
  if (base === undefined) return `PHOENIX_BASE_URL is not set in ${BACKEND_ENV} — the backend exports no traces`;
  const secret = env.get("PHOENIX_ADMIN_SECRET");
  const headers: Record<string, string> = secret === undefined ? {} : { Authorization: `Bearer ${secret}` };
  const phoenix = { base: base.replace(/\/$/, ""), headers, projectId: "" };
  const name = env.get("PHOENIX_PROJECT_NAME") ?? "default";
  const projects = await read<{ data: Array<{ id: string; name: string }> }>(phoenix, "/v1/projects");
  if (projects === null) return `Phoenix at ${phoenix.base} did not answer — start it with make infra-up`;
  const project = projects.data.find((row) => row.name === name);
  if (project === undefined) return `Phoenix has no project ${name}`;
  return { ...phoenix, projectId: project.id };
}

async function read<T>(phoenix: Omit<Phoenix, "projectId"> | Phoenix, path: string): Promise<T | null> {
  try {
    const response = await fetch(`${phoenix.base}${path}`, { headers: phoenix.headers });
    return response.status === 200 ? ((await response.json()) as T) : null;
  } catch {
    return null;
  }
}

async function traceSpans(phoenix: Phoenix, traceId: string): Promise<Span[]> {
  const spans: Span[] = [];
  let cursor: string | null = null;
  do {
    const page: { data: Span[]; next_cursor?: string | null } | null = await read(
      phoenix,
      `/v1/projects/${phoenix.projectId}/spans?trace_id=${traceId}&limit=${PAGE_LIMIT}${cursor === null ? "" : `&cursor=${cursor}`}`,
    );
    if (page === null) break;
    spans.push(...page.data);
    cursor = page.next_cursor ?? null;
  } while (cursor !== null);
  return spans.sort((a, b) => a.start_time.localeCompare(b.start_time));
}

/** One trace as its tree of agent, model and tool spans, the chains between them skipped. */
function flow(spans: Span[], phoenix: Phoenix, traceId: string): string[] {
  const byParent = new Map<string | null, Span[]>();
  const ids = new Set(spans.map((span) => span.context.span_id));
  for (const span of spans) {
    const parent = span.parent_id !== null && ids.has(span.parent_id) ? calledFrom(span, spans) : null;
    byParent.set(parent, [...(byParent.get(parent) ?? []), span]);
  }
  const root = (byParent.get(null) ?? [])[0];
  const head =
    root === undefined
      ? `trace ${traceId}`
      : `== ${root.name} ${root.start_time.slice(0, 19)} ${seconds(root)} ${root.status_code}` +
        (root.attributes["agent.agent_run_id"] === undefined ? "" : ` run ${String(root.attributes["agent.agent_run_id"])}`);
  const lines = [head, `   ${phoenix.base}/projects/${phoenix.projectId}/traces/${traceId}`];
  if (root !== undefined) lines.push(`   asked: ${clip(root.attributes["input.value"])}`);
  const read = answersRead(spans);
  const walk = (parent: string, depth: number) => {
    for (const span of byParent.get(parent) ?? []) {
      const shown = SHOWN_KINDS.has(span.span_kind) && !FRAMEWORK_SPAN.test(span.name);
      if (shown) lines.push(`${"   ".repeat(depth)}${line(span, read)}`);
      walk(span.context.span_id, shown ? depth + 1 : depth);
    }
  };
  if (root !== undefined) {
    walk(root.context.span_id, 1);
    const refused = root.attributes["agent.screen.refused"];
    if (refused !== undefined) lines.push(`   screen refused: ${clip(refused)}`);
    if (root.status_code === "ERROR") lines.push(`   error: ${clip(root.status_message)}`);
  }
  return lines;
}

/**
 * The span a span belongs under. The executor's span of a declared tool
 * (`library_search_*`, carrying `agent.tool.mode`) is parented to the turn, not to the
 * framework's span of the tool the model called: the LangChain instrumentor's
 * spans are not the current context while a tool runs (measured - every
 * executor span sat at the turn's end, after the answer). It belongs under the
 * innermost framework TOOL span whose time holds it, which is the call it ran for.
 */
function calledFrom(span: Span, spans: Span[]): string | null {
  if (span.attributes["agent.tool.mode"] === undefined) return span.parent_id;
  const holders = spans.filter(
    (other) =>
      other !== span &&
      other.span_kind === "TOOL" &&
      other.attributes["agent.tool.mode"] === undefined &&
      other.start_time <= span.start_time &&
      other.end_time >= span.end_time,
  );
  const innermost = holders.sort((a, b) => b.start_time.localeCompare(a.start_time))[0];
  return innermost?.context.span_id ?? span.parent_id;
}

/** Every tool message a model call was given, by `tool_call_id` - the answers as read. */
function answersRead(spans: Span[]): Map<string, string> {
  const read = new Map<string, string>();
  for (const span of spans) {
    if (span.span_kind !== "LLM") continue;
    for (const [key, id] of Object.entries(span.attributes)) {
      const index = INPUT_TOOL_CALL_ID.exec(key)?.[1];
      const content = span.attributes[`llm.input_messages.${index}.message.content`];
      if (index !== undefined && typeof content === "string") read.set(String(id), content);
    }
  }
  return read;
}

/** One span as the flow reads it: what ran, how long, what went in and came out. */
function line(span: Span, read: Map<string, string>): string {
  const a = span.attributes;
  const failed = span.status_code === "ERROR" ? ` ERROR ${clip(span.status_message)}` : "";
  if (span.span_kind === "LLM") {
    const calls = Object.entries(a)
      .filter(([key]) => /^llm\.output_messages\.\d+\.message\.tool_calls\.\d+\.tool_call\.function\.name$/.test(key))
      .map(([, value]) => String(value));
    const text = Object.entries(a).find(([key]) =>
      /^llm\.output_messages\.\d+\.message\.(content|contents\.\d+\.message_content\.text)$/.test(key),
    )?.[1];
    const said = calls.length > 0 ? `→ ${calls.join(", ")}` : text === undefined ? "" : `→ "${clip(text)}"`;
    return `LLM ${seconds(span)} prompt ${String(a["llm.token_count.prompt"] ?? "-")} tok ${said}${failed}`;
  }
  if (span.span_kind === "TOOL") {
    const ref = a["agent.ref"] === undefined ? "" : ` ${String(a["agent.ref"])}`;
    const memo = a["agent.memo_hit"] === true ? " (memo)" : "";
    if (a["agent.tool.mode"] !== undefined) {
      // The executor's own span: its envelope, which no model reads directly.
      return `TOOL ${span.name}${ref}${memo} ${seconds(span)} ${clip(a["input.value"])} → ${answer(a["output.value"])}${failed}`;
    }
    const callId = OUTPUT_TOOL_CALL_ID.exec(String(a["output.value"] ?? ""))?.[1];
    const readAs = callId === undefined ? undefined : read.get(callId);
    const said = readAs === undefined ? `(raw) ${answer(a["output.value"])}` : readAnswer(readAs);
    return `TOOL ${span.name}${ref}${memo} ${seconds(span)} ${clip(a["input.value"])} → ${said}${failed}`;
  }
  return `${span.span_kind} ${span.name} ${seconds(span)}${failed}`;
}

/**
 * What a tool answered, in the one answer shape (rule://backend-agent): ok
 * with the result's total or run status, or the refusal's code and problems.
 * The framework's span holds the answer as the escaped `content` of a tool
 * message, so the escapes are read away first.
 */
function answer(raw: unknown): string {
  if (typeof raw !== "string") return "-";
  const output = raw.replace(/\\"/g, '"');
  const status = /"status":\s*"(ok|error)"/.exec(output)?.[1];
  const total = /"total":\s*(\d+)/.exec(output)?.[1];
  const runStatus = /"run_status":\s*"(\w+)"/.exec(output)?.[1];
  const code = /"code":\s*"(\w+)"/.exec(output)?.[1];
  if (status === "error") return `error ${code ?? ""} ${clip(/"problems":\s*(\[[^\]]*\])/.exec(output)?.[1] ?? "")}`.trim();
  if (status !== undefined) return `ok${total === undefined ? "" : ` total ${total}`}${runStatus === undefined ? "" : ` ${runStatus}`}`;
  // A subagent's hand-back is a message whose content is its report.
  const content = /"content":\s*"((?:[^"\\]|\\.)*)"/.exec(raw)?.[1];
  return clip(content ?? output);
}

/**
 * An answer in the one shape, as the model read it, by its own fields: a
 * refusal's code and problems, a hand-back's refs and totals beside its note,
 * a plan's size, a read's total. Anything else is the text itself.
 */
function readAnswer(content: string): string {
  let shaped: { status?: string; result?: Record<string, unknown> | null; error?: { code?: string; problems?: unknown[] } | null };
  try {
    shaped = JSON.parse(content);
  } catch {
    return clip(content);
  }
  if (shaped.status === "error") return `error ${shaped.error?.code ?? ""} ${clip(JSON.stringify(shaped.error?.problems ?? []))}`;
  const result = shaped.result ?? {};
  if (Array.isArray(result.results)) {
    const refs = (result.results as Array<{ ref?: string; result?: { total?: number } | null; error?: { code?: string } | null }>)
      .map((one) => `${one.ref ?? "-"} ${one.error?.code ?? `total ${one.result?.total ?? "-"}`}`);
    return `ok results [${refs.join(", ")}] note "${clip(result.note)}"`;
  }
  if (Array.isArray(result.todos)) return `ok todos ${result.todos.length}`;
  const total = typeof result.total === "number" ? ` total ${result.total}` : "";
  const run = typeof result.run_status === "string" ? ` ${result.run_status}` : "";
  const unknown = Array.isArray(result.unknown) ? ` unknown ${JSON.stringify(result.unknown)}` : "";
  return `ok${total}${run}${unknown}`;
}

function seconds(span: Span): string {
  return `${((Date.parse(span.end_time) - Date.parse(span.start_time)) / 1000).toFixed(1)}s`;
}

function clip(value: unknown): string {
  if (value === undefined || value === null) return "";
  const text = String(value).replace(/\s+/g, " ");
  return text.length > VALUE_WIDTH ? `${text.slice(0, VALUE_WIDTH)}…` : text;
}

/** The `.env` pairs, as the backend's settings read them. */
function readEnv(path: string): Map<string, string> {
  const env = new Map<string, string>();
  if (!existsSync(path)) return env;
  for (const entry of readFileSync(path, "utf-8").split("\n")) {
    const match = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(entry);
    if (match !== null && match[2] !== "") env.set(match[1], match[2].replace(/^["']|["']$/g, ""));
  }
  return env;
}

// Direct execution (make agent-trace c=<conversation id or chat URL>).
if (typeof process !== "undefined" && process.argv[1]?.endsWith("backend-agent-trace.ts")) {
  const argument = process.argv[2] ?? "";
  if (argument === "") {
    console.log("usage: make agent-trace c=<conversation id, or the chat URL with ?c=>");
    process.exit(2);
  }
  traceConversation(argument).then((lines: string[]) => {
    for (const entry of lines) console.log(entry);
  });
}
