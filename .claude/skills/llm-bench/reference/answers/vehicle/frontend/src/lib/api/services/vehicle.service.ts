/**
 * Vehicle service — one function per backend endpoint, no more.
 */

import { api } from '@/lib/api/client'
import { VEHICLE_ENDPOINTS } from '@/lib/api/endpoints'
import type { OkResponse, Page } from '@/types/api'
import type {
  Vehicle,
  VehicleCreateRequest,
  VehicleListParams,
  VehicleUpdateRequest,
} from '@/types/vehicle'

export const vehicleService = {
  list: (params: VehicleListParams) =>
    api.get<Page<Vehicle>>(VEHICLE_ENDPOINTS.LIST, { params }),

  detail: (id: string) => api.get<Vehicle>(VEHICLE_ENDPOINTS.DETAIL(id)),

  create: (data: VehicleCreateRequest) => api.post<Vehicle>(VEHICLE_ENDPOINTS.CREATE, data),

  update: (id: string, data: VehicleUpdateRequest) =>
    api.patch<Vehicle>(VEHICLE_ENDPOINTS.UPDATE(id), data),

  remove: (id: string) => api.delete<OkResponse>(VEHICLE_ENDPOINTS.DELETE(id)),
}
