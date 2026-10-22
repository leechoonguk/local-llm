/**
 * Agent service — one function per backend endpoint, no more.
 *
 * A row of the agent domain is one wording of an agent's rules (`agent_prompt`).
 */

import { api } from '@/lib/api/client'
import { AGENT_ENDPOINTS } from '@/lib/api/endpoints'
import type { OffsetLimitParams, OkResponse, Page } from '@/types/api'
import type {
  Agent,
  AgentCallResponse,
  AgentCreateRequest,
  AgentListParams,
  AgentPreviewRequest,
  AgentPreviewResponse,
  AgentUpdateRequest,
} from '@/types/agent'

export const agentService = {
  list: (params: AgentListParams, signal?: AbortSignal) =>
    api.get<Page<Agent>>(AGENT_ENDPOINTS.LIST, { params, signal }),

  detail: (id: string) => api.get<Agent>(AGENT_ENDPOINTS.DETAIL(id)),

  create: (data: AgentCreateRequest) => api.post<Agent>(AGENT_ENDPOINTS.CREATE, data),

  update: (id: string, data: AgentUpdateRequest) =>
    api.patch<Agent>(AGENT_ENDPOINTS.UPDATE(id), data),

  remove: (id: string) => api.delete<OkResponse>(AGENT_ENDPOINTS.DELETE(id)),

  preview: (id: string, data: AgentPreviewRequest) =>
    api.post<AgentPreviewResponse>(AGENT_ENDPOINTS.PREVIEW(id), data),

  calls: (id: string, params: OffsetLimitParams) =>
    api.get<Page<AgentCallResponse>>(AGENT_ENDPOINTS.CALLS(id), { params }),
}
