/**
 * LLM service — one function per backend endpoint, no more.
 */

import { api } from '@/lib/api/client'
import { LLM_ENDPOINTS } from '@/lib/api/endpoints'
import type { OffsetLimitParams, OkResponse, Page } from '@/types/api'
import type {
  Llm,
  LlmCallResponse,
  LlmCreateRequest,
  LlmListParams,
  LlmTestRequest,
  LlmTestResponse,
  LlmUpdateRequest,
} from '@/types/llm'

export const llmService = {
  list: (params: LlmListParams, signal?: AbortSignal) =>
    api.get<Page<Llm>>(LLM_ENDPOINTS.LIST, { params, signal }),

  detail: (id: string) => api.get<Llm>(LLM_ENDPOINTS.DETAIL(id)),

  create: (data: LlmCreateRequest) => api.post<Llm>(LLM_ENDPOINTS.CREATE, data),

  update: (id: string, data: LlmUpdateRequest) => api.patch<Llm>(LLM_ENDPOINTS.UPDATE(id), data),

  remove: (id: string) => api.delete<OkResponse>(LLM_ENDPOINTS.DELETE(id)),

  test: (id: string, data: LlmTestRequest) =>
    api.post<LlmTestResponse>(LLM_ENDPOINTS.TEST(id), data),

  calls: (id: string, params: OffsetLimitParams) =>
    api.get<Page<LlmCallResponse>>(LLM_ENDPOINTS.CALLS(id), { params }),
}
