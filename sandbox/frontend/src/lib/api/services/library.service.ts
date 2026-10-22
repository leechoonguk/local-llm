/**
 * Library service — one function per backend endpoint, no more.
 *
 * Three reads and nothing else, because the router has nothing else: the derived
 * title table is written by the derive job, not by a request.
 */

import { api } from '@/lib/api/client'
import { LIBRARY_ENDPOINTS } from '@/lib/api/endpoints'
import type { Page } from '@/types/api'
import type {
  LibraryTitle,
  LibraryTitleDetail,
  LibraryTitleFacets,
  LibraryTitleListParams,
} from '@/types/library'

export const libraryService = {
  listTitles: (params: LibraryTitleListParams) =>
    api.get<Page<LibraryTitle>>(LIBRARY_ENDPOINTS.TITLE_LIST, { params }),

  titleFacets: () => api.get<LibraryTitleFacets>(LIBRARY_ENDPOINTS.TITLE_FACETS),

  getTitle: (id: string) => api.get<LibraryTitleDetail>(LIBRARY_ENDPOINTS.TITLE_DETAIL(id)),
}
