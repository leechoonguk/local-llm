/**
 * Vehicle domain types — mirror of `backend/app/schemas/vehicle.py`.
 *
 * A vehicle is an operations car the team books for site visits. `grounded` is
 * the state that needs action, so the server lists those rows first;
 * `inspected_at` is `null` until the first inspection.
 */

import type { AuditedResource, PageParams, VehicleFilterParams } from '@/types/api'

export interface Vehicle extends AuditedResource {
  plate: string
  note: string
  grounded: boolean
  inspected_at: string | null
}

export interface VehicleCreateRequest {
  plate: string
  note: string
  grounded?: boolean
  inspected_at?: string | null
}

export interface VehicleUpdateRequest {
  plate?: string | null
  note?: string | null
  grounded?: boolean | null
  inspected_at?: string | null
}

/** What `GET /vehicle/` accepts: the page plus one filter per filterable column. */
export type VehicleListParams = PageParams & VehicleFilterParams
