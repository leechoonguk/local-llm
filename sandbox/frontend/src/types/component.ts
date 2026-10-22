/**
 * Component domain types — mirror of `backend/app/schemas/component.py`.
 *
 * A row is one entry of the json-render catalog the chat agent composes from:
 * a PRIMITIVE the frontend registry draws (`components/agent-ui/registry.ts`), or a
 * COMPOSITE template of primitives the server expands.
 */

import type { AuditedResource, ComponentFilterParams, PageParams } from '@/types/api'

/** `ck_component_kind`, verbatim — who owns the rendering. */
export type ComponentKind = 'PRIMITIVE' | 'COMPOSITE'

/** How a traced expansion ended, in Phoenix's words. */
export type ComponentUseStatus = 'OK' | 'ERROR' | 'UNSET'

export interface Component extends AuditedResource {
  code: string
  kind: ComponentKind
  description: string
  props_schema: Record<string, unknown>
  slots: string[]
  spec: Record<string, unknown> | null
  accepts: string | null
  enabled: boolean
}

/** A composite only (`kind: 'COMPOSITE'`) — a primitive is a React component, added with its file and a seed. */
export interface ComponentCreateRequest {
  code: string
  kind: ComponentKind
  description: string
  props_schema: Record<string, unknown>
  slots?: string[]
  /** Required in practice: the server refuses a composite without its template. */
  spec?: Record<string, unknown> | null
  accepts?: string | null
  enabled?: boolean
}

export interface ComponentUpdateRequest {
  description?: string | null
  props_schema?: Record<string, unknown> | null
  slots?: string[] | null
  spec?: Record<string, unknown> | null
  accepts?: string | null
  enabled?: boolean | null
}

export interface ComponentPreviewRequest {
  props?: Record<string, unknown>
}

/** A flat json-render spec of primitives only — what the chat is ever sent. */
export interface ComponentPreviewResponse {
  root: string
  elements: Record<string, Record<string, unknown>>
}

/** One element of a drawn spec: a primitive's code, its props, the elements under it. */
export interface AgentElement {
  type: string
  props?: Record<string, unknown>
  children?: string[]
}

/**
 * A json-render screen as `components/agent-ui` draws it — primitives only (the
 * server expanded every composite), and the state its `$state` bindings read.
 * A chat turn builds one from `patch` events; the preview gets one from
 * `ComponentPreviewResponse` with an empty state.
 */
export interface AgentSpec {
  root: string
  elements: Record<string, AgentElement>
  state: Record<string, unknown>
}

/** One traced expansion, read back from Phoenix — no row of this database. */
export interface ComponentUseResponse {
  id: string
  trace_id: string
  started_at: string
  duration_ms: number
  status: ComponentUseStatus
}

/** What `GET /component/` accepts: the page plus the one filterable column. */
export type ComponentListParams = PageParams & ComponentFilterParams
