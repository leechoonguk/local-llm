/**
 * LLM domain types — mirror of `backend/app/schemas/llm.py`.
 *
 * A row is one model the chat agent can speak to. `api_token` travels only
 * toward the server: a response says `api_token_set`, never the token.
 */

import type { AuditedResource, LlmFilterParams, PageParams } from '@/types/api'

/** `ck_llm_provider`, verbatim — the wire formats the backend speaks. */
export type LlmWireFormat = 'OPENAI_COMPATIBLE' | 'GEMINI' | 'ANTHROPIC'

/** `ck_llm_thinking_mode`, verbatim — `DEFAULT` sends no switch at all. */
export type LlmThinkingMode = 'DEFAULT' | 'ON' | 'OFF'

/** `ck_llm_reasoning_effort`, verbatim — `DEFAULT` sends no effort at all. */
export type LlmReasoningEffort = 'DEFAULT' | 'LOW' | 'MEDIUM' | 'HIGH'

/** How a traced model call ended, in Phoenix's words. */
export type LlmCallStatus = 'OK' | 'ERROR' | 'UNSET'

export interface Llm extends AuditedResource {
  code: string
  description: string | null
  provider: LlmWireFormat
  base_url: string
  model: string
  timeout_ms: number
  thinking_mode: LlmThinkingMode
  reasoning_effort: LlmReasoningEffort
  max_output_tokens: number | null
  active: boolean
  api_token_set: boolean
}

export interface LlmCreateRequest {
  code: string
  description?: string | null
  provider?: LlmWireFormat
  base_url: string
  model: string
  timeout_ms?: number
  thinking_mode?: LlmThinkingMode
  reasoning_effort?: LlmReasoningEffort
  max_output_tokens?: number | null
  active?: boolean
  api_token?: string | null
}

/** `code`, `provider` and `model` are the row's identity: another model is another row. */
export interface LlmUpdateRequest {
  description?: string | null
  base_url?: string | null
  timeout_ms?: number | null
  thinking_mode?: LlmThinkingMode | null
  reasoning_effort?: LlmReasoningEffort | null
  max_output_tokens?: number | null
  active?: boolean | null
  /** Omitted keeps the stored token, a value replaces it, `null` clears it. */
  api_token?: string | null
}

export interface LlmTestRequest {
  message: string
}

export interface LlmTestResponse {
  text: string
  duration_ms: number
}

/** One traced model call, read back from Phoenix — no row of this database. */
export interface LlmCallResponse {
  id: string
  trace_id: string
  started_at: string
  duration_ms: number
  status: LlmCallStatus
  prompt_token_count: number | null
  completion_token_count: number | null
}

/** What `GET /llm/` accepts: the page plus the one filterable column. */
export type LlmListParams = PageParams & LlmFilterParams
