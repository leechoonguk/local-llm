/**
 * Agent query/mutation hooks — same shape as the llm domain.
 *
 * The list is STANDARD: a wording changes when an operator edits it, and every
 * edit here invalidates it.
 */

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { QUERY_STALE_TIME } from '@/lib/api/queryDefaults'
import { agentCallKeys, agentKeys } from '@/lib/api/queryKeys'
import { agentService } from '@/lib/api/services/agent.service'
import type { OffsetLimitParams } from '@/types/api'
import type {
  AgentCreateRequest,
  AgentListParams,
  AgentPreviewRequest,
  AgentUpdateRequest,
} from '@/types/agent'

export function useAgentList(params: AgentListParams) {
  return useQuery({
    queryKey: agentKeys.list(params),
    queryFn: ({ signal }) => agentService.list(params, signal),
    staleTime: QUERY_STALE_TIME.STANDARD,
    placeholderData: (previous) => previous,
  })
}

export function useAgent(id: string | null) {
  return useQuery({
    queryKey: agentKeys.detail(id ?? ''),
    queryFn: () => agentService.detail(id ?? ''),
    staleTime: QUERY_STALE_TIME.STANDARD,
    enabled: id !== null,
  })
}

/**
 * One wording's model calls, newest first, read from Phoenix.
 *
 * REALTIME: every chat turn and report writes one, outside any request of
 * this client, so no mutation here could ever mark the log stale.
 */
export function useAgentCallList(agentId: string | null, params: OffsetLimitParams) {
  return useQuery({
    queryKey: agentCallKeys.list({ agentId, ...params }),
    queryFn: () => agentService.calls(agentId ?? '', params),
    staleTime: QUERY_STALE_TIME.REALTIME,
    placeholderData: (previous) => previous,
    enabled: agentId !== null,
  })
}

/** A wording created active replaces its agent's current one, so the list is invalidated. */
export function useCreateAgent() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (data: AgentCreateRequest) => agentService.create(data),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: agentKeys.lists() }),
  })
}

/**
 * Marking one wording active clears its agent's other on the server, so the
 * whole list is invalidated, not only the edited row.
 */
export function useUpdateAgent() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: AgentUpdateRequest }) =>
      agentService.update(id, data),
    onSuccess: (agent) => {
      queryClient.invalidateQueries({ queryKey: agentKeys.lists() })
      queryClient.invalidateQueries({ queryKey: agentKeys.detail(agent.id) })
    },
  })
}

export function useDeleteAgent() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => agentService.remove(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: agentKeys.lists() }),
  })
}

/** The system prompt the agent would be given now — a read that writes nothing. */
export function usePreviewAgent() {
  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: AgentPreviewRequest }) =>
      agentService.preview(id, data),
  })
}
