/**
 * Component query/mutation hooks — same shape as the llm domain.
 *
 * The catalog is STANDARD: a row changes when an operator edits it, and every
 * edit here invalidates it. A preview writes no row, so it invalidates only the
 * uses log it adds a span to.
 */

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { QUERY_STALE_TIME } from '@/lib/api/queryDefaults'
import { componentKeys, componentUseKeys } from '@/lib/api/queryKeys'
import { componentService } from '@/lib/api/services/component.service'
import type { OffsetLimitParams } from '@/types/api'
import type {
  ComponentCreateRequest,
  ComponentListParams,
  ComponentPreviewRequest,
  ComponentUpdateRequest,
} from '@/types/component'

/**
 * How long after a preview the uses log is read once more. The server flushes
 * the span before it answers, but Phoenix makes it readable only after its own
 * insert - measured 0.03–0.17s, while the immediate refetch left at ~30ms and
 * showed the log without the preview just run.
 */
const SPAN_INGEST_DELAY_MS = 1000

export function useComponentList(params: ComponentListParams) {
  return useQuery({
    queryKey: componentKeys.list(params),
    queryFn: ({ signal }) => componentService.list(params, signal),
    staleTime: QUERY_STALE_TIME.STANDARD,
    placeholderData: (previous) => previous,
  })
}

export function useComponent(id: string | null) {
  return useQuery({
    queryKey: componentKeys.detail(id ?? ''),
    queryFn: () => componentService.detail(id ?? ''),
    staleTime: QUERY_STALE_TIME.STANDARD,
    enabled: id !== null,
  })
}

/**
 * One component's expansions, newest first, read from Phoenix.
 *
 * REALTIME: every chat turn that places it writes one, outside any request of
 * this client, so no mutation here could mark the log stale.
 */
export function useComponentUseList(componentId: string | null, params: OffsetLimitParams) {
  return useQuery({
    queryKey: componentUseKeys.list({ componentId, ...params }),
    queryFn: () => componentService.uses(componentId ?? '', params),
    staleTime: QUERY_STALE_TIME.REALTIME,
    placeholderData: (previous) => previous,
    enabled: componentId !== null,
  })
}

export function useCreateComponent() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (data: ComponentCreateRequest) => componentService.create(data),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: componentKeys.lists() }),
  })
}

export function useUpdateComponent() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: ComponentUpdateRequest }) =>
      componentService.update(id, data),
    onSuccess: (component) => {
      queryClient.invalidateQueries({ queryKey: componentKeys.lists() })
      queryClient.invalidateQueries({ queryKey: componentKeys.detail(component.id) })
    },
  })
}

export function useDeleteComponent() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => componentService.remove(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: componentKeys.lists() }),
  })
}

export function usePreviewComponent() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: ComponentPreviewRequest }) =>
      componentService.preview(id, data),
    // Settled, not succeeded: a refused preview is traced too, as a failed use.
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: componentUseKeys.all })
      setTimeout(() => void queryClient.invalidateQueries({ queryKey: componentUseKeys.all }), SPAN_INGEST_DELAY_MS)
    },
  })
}
