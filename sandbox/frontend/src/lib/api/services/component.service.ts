/**
 * Component service — one function per backend endpoint, no more.
 */

import { api } from '@/lib/api/client'
import { COMPONENT_ENDPOINTS } from '@/lib/api/endpoints'
import type { OffsetLimitParams, OkResponse, Page } from '@/types/api'
import type {
  Component,
  ComponentCreateRequest,
  ComponentListParams,
  ComponentPreviewRequest,
  ComponentPreviewResponse,
  ComponentUpdateRequest,
  ComponentUseResponse,
} from '@/types/component'

export const componentService = {
  list: (params: ComponentListParams, signal?: AbortSignal) =>
    api.get<Page<Component>>(COMPONENT_ENDPOINTS.LIST, { params, signal }),

  detail: (id: string) => api.get<Component>(COMPONENT_ENDPOINTS.DETAIL(id)),

  create: (data: ComponentCreateRequest) => api.post<Component>(COMPONENT_ENDPOINTS.CREATE, data),

  update: (id: string, data: ComponentUpdateRequest) =>
    api.patch<Component>(COMPONENT_ENDPOINTS.UPDATE(id), data),

  remove: (id: string) => api.delete<OkResponse>(COMPONENT_ENDPOINTS.DELETE(id)),

  preview: (id: string, data: ComponentPreviewRequest) =>
    api.post<ComponentPreviewResponse>(COMPONENT_ENDPOINTS.PREVIEW(id), data),

  uses: (id: string, params: OffsetLimitParams) =>
    api.get<Page<ComponentUseResponse>>(COMPONENT_ENDPOINTS.USES(id), { params }),
}
