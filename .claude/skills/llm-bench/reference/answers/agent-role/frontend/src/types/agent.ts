/**
 * Agent types — mirror of `backend/app/schemas/agent/`.
 *
 * A row of the agent domain is one wording of an agent's written rules
 * (`agent_prompt`): each agent holds several, one `active`. A run is a
 * background report the chat handed off: the chat's card follows it by id
 * (`AgentChatReport`), reading its plan (`todos`) and its steps while it works
 * and its report once it succeeded.
 */

import type { AgentFilterParams, AuditedResource, PageParams } from '@/types/api'
import type { AgentSpec } from '@/types/component'

/**
 * `ck_agent_prompt_code`, verbatim — which agent the rules instruct. `AGENT` is
 * the common half every role's prompt opens with.
 */
export type AgentCode = 'AGENT' | 'CHAT' | 'REPORT' | 'COLLECTOR' | 'SUMMARY'

/** How a traced model call ended, in Phoenix's words. */
export type AgentCallStatus = 'OK' | 'ERROR' | 'UNSET'

/** One wording of an agent's rules — mirror of `AgentReadResponse`. */
export interface Agent extends AuditedResource {
  code: AgentCode
  title: string
  rules: string
  active: boolean
}

export interface AgentCreateRequest {
  code: AgentCode
  title: string
  rules: string
  active?: boolean
}

export interface AgentUpdateRequest {
  title?: string | null
  rules?: string | null
  active?: boolean | null
}

/** A draft to preview instead of the saved rules. */
export interface AgentPreviewRequest {
  rules?: string | null
}

/** The whole system prompt the agent would be given now. */
export interface AgentPreviewResponse {
  system_prompt: string
}

/** One model call the rules drove, read back from Phoenix — no row of this database. */
export interface AgentCallResponse {
  id: string
  trace_id: string
  started_at: string
  duration_ms: number
  status: AgentCallStatus
  /** The row version the call ran with; absent on a call stamped before versions were. */
  version: number | null
  prompt_token_count: number | null
  completion_token_count: number | null
}

/** What `GET /agent/` accepts: the page plus the one filterable column. */
export type AgentListParams = PageParams & AgentFilterParams

/** `ck_agent_run_status`, verbatim — waiting, working, or one of four endings. */
export type AgentRunStatus =
  | 'QUEUED'
  | 'RUNNING'
  | 'SUCCEEDED'
  | 'FAILED'
  | 'STOPPED'
  | 'INTERRUPTED'

/** `write_todos`' own vocabulary for one item of the plan. */
export type AgentTodoStatus = 'pending' | 'in_progress' | 'completed'

/** `ck_agent_step_kind` — a declared tool's call, or work handed to a subagent. */
export type AgentStepKind = 'TOOL' | 'TASK'

/** `ck_agent_step_status` — a step is written once it has ended. */
export type AgentStepStatus = 'SUCCEEDED' | 'FAILED'

/** One item of the plan — mirror of `AgentTodoReadResponse`. */
export interface AgentTodo {
  content: string
  status: AgentTodoStatus
}

/** What a report is about, as a `query_entity` call states it — mirror of `AgentRunSubject`. */
export interface AgentRunSubject {
  entity: string
  where: string[]
}

/** One background report — mirror of `AgentRunReadResponse`. */
export interface AgentRun extends AuditedResource {
  status: AgentRunStatus
  question: string
  subject: AgentRunSubject | null
  conversation_id: string | null
  llm_id: string | null
  title: string | null
  /** The plan as the agent last wrote it — each an `AgentTodo`, sent untyped. */
  todos: Record<string, string>[]
  /** The report's screen with the data it binds, once it succeeded (a json-render spec). */
  report_spec: Record<string, unknown> | null
  stopped_by: string | null
  started_at: string | null
  finished_at: string | null
  duration_ms: number | null
  error_code: string | null
  error_detail: string | null
}

/** One thing a run did — mirror of `AgentStepReadResponse`. */
export interface AgentStep extends AuditedResource {
  agent_run_id: string
  position: number
  kind: AgentStepKind
  name: string
  status: AgentStepStatus
  summary: string
}

/** A reader's stop — mirror of `AgentRunUpdateRequest`; `STOPPED` is the one value accepted. */
export interface AgentRunUpdateRequest {
  status: AgentRunStatus
}

/** `ck_agent_message_role` — who said it. */
export type AgentMessageRole = 'user' | 'assistant'

/** One chat conversation in the reader's history — mirror of `AgentConversationReadResponse`. */
export interface AgentConversation extends AuditedResource {
  /** The id the client names the conversation by on every turn. */
  conversation_id: string
  title: string
}

/** One message of a transcript — mirror of `AgentMessageReadResponse`. */
export interface AgentMessage extends AuditedResource {
  agent_conversation_id: string
  position: number
  role: AgentMessageRole
  text: string
  /** The screen the answer drew, with the data it binds (a json-render spec). */
  spec: Record<string, unknown> | null
  agent_run_id: string | null
  /** Set on an answer that failed; the transcript says why instead of the text. */
  error_code: string | null
}

/**
 * Mirror of `backend/app/schemas/agent/chat.py` - a stream's events, not rows.
 * One json-render patch - `value` is absent on a `remove` (`AgentChatPatchEvent`).
 */
export interface AgentChatPatchEvent {
  op: 'add' | 'replace' | 'remove'
  path: string
  value?: unknown
}

/** What one turn sends: the message, under the conversation the server keeps. */
export interface AgentChatAskRequest {
  conversation_id: string
  message: string
}

/**
 * A table's whole, asked again by the request its page was one page of —
 * mirror of `AgentChatExportRequest`.
 */
export interface AgentChatExportRequest {
  tool: string
  arguments: Record<string, unknown>
}

/**
 * The request as `/state/<ref>/query` holds it: the export's two, and the
 * entity each row is a record of (`title`) when the rows are an entity's
 * own - the executor's `_query`. A ranking grouped by a record's own key names
 * the record with `record_key`, the column its rows' `key` is (`isbn`). The export is sent the two alone.
 */
export interface AgentChatBoundQuery extends AgentChatExportRequest {
  record?: string
  record_key?: string
}

/** The turn is over: the screen's words, the transcript's text. */
export interface AgentChatEndEvent {
  text: string
}

/** A report the chat handed off — mirror of `AgentChatReportReadResponse`. */
export interface AgentChatReport {
  run: AgentRun
  steps: AgentStep[]
}

/** The turn handed a long analysis to a background report. */
export interface AgentChatRunEvent {
  agent_run_id: string
}

/**
 * What the turn turned to when a model call ended, said when it changes —
 * mirror of `AgentChatStepEvent`: a read asked, the screen being composed, a
 * refused screen being sent again. The progress line between two patches.
 */
export type AgentChatPhase = 'reading' | 'answering' | 'revising'

export interface AgentChatStepEvent {
  phase: AgentChatPhase
}

export interface AgentChatErrorEvent {
  code: string
}

/**
 * What moves in a conversation outside any request of this client — mirror of
 * `AgentChatActivity`. `settled_at` is the latest ending (the last filed turn
 * or a report's finish): what a dot compares with what was seen.
 */
export interface AgentChatActivity {
  running_turn_key: string | null
  running_question: string | null
  /** When the live turn began - a transcript message filed after it is that turn's own. */
  started_at: string | null
  report_running: boolean
  settled_at: string | null
}

/** One conversation in the history list beside what moves in it — mirror of `AgentChatConversationRow`. */
export interface AgentChatConversationRow {
  conversation: AgentConversation
  activity: AgentChatActivity
}

/** One conversation and its transcript — mirror of `AgentChatHistoryReadResponse`. */
export interface AgentChatHistory {
  conversation: AgentConversation
  messages: AgentMessage[]
}

/**
 * The turn's id, said first: what a reload follows the turn by and a stop
 * names - and how long it had run when this subscription took it up, a
 * duration the progress line counts on from (no two clocks compared).
 */
export interface AgentChatTurnEvent {
  turn_key: string
  duration_ms: number
}

/** The history list's page, sortable by `AgentChatConversationSortQuery`; last moved first unsorted. */
export type AgentChatConversationListParams = PageParams

/**
 * One conversation as the chat screen holds it: a saved one from the server's
 * history, or the one being started, which is saved when its first turn ends.
 * `running` and `unseen` are the dots the nav and the history row draw.
 */
export interface AgentChatConversation {
  /** The client's id — what every turn is sent under. */
  id: string
  title: string
  /** The saved row's id, or null for a conversation not filed yet. */
  savedId: string | null
  updatedAt: string | null
  /** A turn or a report of this conversation is at work on the server. */
  running: boolean
  /** The server's id of the turn at work, what a reload takes up again. */
  runningTurnId: string | null
  /** Something ended since the conversation was last open on the chat screen. */
  unseen: boolean
}

/** One turn on screen: who said it, and what has arrived of it so far. */
export interface AgentChatTurn {
  id: string
  author: 'user' | 'assistant'
  /**
   * The reader's words on a user turn; the screen's words on an assistant
   * turn (`end.text`), kept for the history title.
   */
  text: string
  /** True while patches are still landing on this turn. */
  streaming: boolean
  /**
   * The json-render screen the turn built, or null until the first patch.
   * `root` and `elements` come from `/root` and `/elements/*` patches;
   * `state` from `/state/*`, which is where a bound tool's result lands.
   */
  spec: AgentSpec | null
  /** The background report this turn handed off, followed by its own card. */
  agentRunId: string | null
  /** The last `step` while the turn runs - what its progress line says; absent on a saved turn. */
  phase?: AgentChatPhase
  /**
   * The server's id of the turn being written - what a stop names; null on a
   * user turn and on a saved one.
   */
  turnId: string | null
  /** The answer ended in a failure rather than a screen - what a retry is offered under. */
  failed: boolean
  /**
   * When the turn began on this tab's clock (`Date.now()` less the turn
   * event's `duration_ms`) - what the progress line counts from, so a
   * conversation opened again does not start its seconds at 0.
   */
  startedAt?: number
  /**
   * The reader stopped it - here, in another tab (the stream's
   * `agent_turn_stopped`), or before a reload (the filed `error_code`).
   */
  stopped?: boolean
}
