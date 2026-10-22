/**
 * LLM query/mutation hooks — same shape as the batch domain.
 *
 * The list is STANDARD: a model row changes when an operator edits it, and
 * every edit here invalidates it.
 */

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { QUERY_STALE_TIME } from '@/lib/api/queryDefaults'
import { llmCallKeys, llmKeys } from '@/lib/api/queryKeys'
import { llmService } from '@/lib/api/services/llm.service'
import type { OffsetLimitParams } from '@/types/api'
import type { LlmCreateRequest, LlmListParams, LlmTestRequest, LlmUpdateRequest } from '@/types/llm'

export function useLlmList(params: LlmListParams) {
  return useQuery({
    queryKey: llmKeys.list(params),
    queryFn: ({ signal }) => llmService.list(params, signal),
    staleTime: QUERY_STALE_TIME.STANDARD,
    placeholderData: (previous) => previous,
  })
}

export function useLlm(id: string | null) {
  return useQuery({
    queryKey: llmKeys.detail(id ?? ''),
    queryFn: () => llmService.detail(id ?? ''),
    staleTime: QUERY_STALE_TIME.STANDARD,
    enabled: id !== null,
  })
}

/**
 * One model's calls, newest first, read from Phoenix.
 *
 * REALTIME: every chat turn of every user writes one, outside any request of
 * this client, so no mutation here could ever mark the log stale.
 */
export function useLlmCallList(llmId: string | null, params: OffsetLimitParams) {
  return useQuery({
    queryKey: llmCallKeys.list({ llmId, ...params }),
    queryFn: () => llmService.calls(llmId ?? '', params),
    staleTime: QUERY_STALE_TIME.REALTIME,
    placeholderData: (previous) => previous,
    enabled: llmId !== null,
  })
}

export function useCreateLlm() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (data: LlmCreateRequest) => llmService.create(data),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: llmKeys.lists() }),
  })
}

/**
 * Marking one model active clears every other on the server, so the whole
 * list is invalidated, not only the edited row.
 */
export function useUpdateLlm() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: LlmUpdateRequest }) =>
      llmService.update(id, data),
    onSuccess: (llm) => {
      queryClient.invalidateQueries({ queryKey: llmKeys.lists() })
      queryClient.invalidateQueries({ queryKey: llmKeys.detail(llm.id) })
    },
  })
}

export function useDeleteLlm() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => llmService.remove(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: llmKeys.lists() }),
  })
}

/**
 * Ask a model one message now. It writes a span, so the call log is refreshed
 * — the one mutation of this client that does add a log row.
 */
export function useTestLlm() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: LlmTestRequest }) => llmService.test(id, data),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: llmCallKeys.all }),
  })
}
