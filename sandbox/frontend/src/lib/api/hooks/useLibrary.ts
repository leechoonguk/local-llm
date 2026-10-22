/**
 * Library query hooks — the caching half of the library domain.
 *
 * Queries only: no mutation exists here, because the rows change when the
 * nightly derive job runs, not when a user clicks. That is also why the
 * staleness is `REALTIME`: no write on this side can cut a cache window short,
 * so the query refetches on mount and focus, and the toolbar's refresh covers
 * the reader who knows a rebuild just ran (`check-frontend-api-layer`).
 */

import { useQuery } from '@tanstack/react-query'
import { QUERY_STALE_TIME } from '@/lib/api/queryDefaults'
import { libraryTitleKeys } from '@/lib/api/queryKeys'
import { libraryService } from '@/lib/api/services/library.service'
import type { LibraryTitleListParams } from '@/types/library'

export function useLibraryTitleList(params: LibraryTitleListParams) {
  return useQuery({
    queryKey: libraryTitleKeys.list(params),
    queryFn: () => libraryService.listTitles(params),
    staleTime: QUERY_STALE_TIME.REALTIME,
    placeholderData: (previous) => previous,
  })
}

/** The subject and language selects' options - the table's own values, keyed with a discriminator. */
export function useLibraryTitleFacets() {
  return useQuery({
    queryKey: libraryTitleKeys.list({ facets: true }),
    queryFn: () => libraryService.titleFacets(),
    staleTime: QUERY_STALE_TIME.REALTIME,
  })
}

/** One title with the other editions under its author; `null` fetches nothing. */
export function useLibraryTitle(id: string | null) {
  return useQuery({
    queryKey: libraryTitleKeys.detail(id ?? ''),
    queryFn: () => libraryService.getTitle(id ?? ''),
    enabled: id !== null,
    staleTime: QUERY_STALE_TIME.REALTIME,
  })
}
