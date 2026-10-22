/**
 * Vehicle query/mutation hooks — same shape as the batch schedule hooks.
 */

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { QUERY_STALE_TIME } from '@/lib/api/queryDefaults'
import { vehicleKeys } from '@/lib/api/queryKeys'
import { vehicleService } from '@/lib/api/services/vehicle.service'
import type { VehicleCreateRequest, VehicleListParams, VehicleUpdateRequest } from '@/types/vehicle'

export function useVehicleList(params: VehicleListParams) {
  return useQuery({
    queryKey: vehicleKeys.list(params),
    queryFn: () => vehicleService.list(params),
    staleTime: QUERY_STALE_TIME.STANDARD,
    placeholderData: (previous) => previous,
  })
}

export function useVehicle(id: string | null) {
  return useQuery({
    queryKey: vehicleKeys.detail(id ?? ''),
    queryFn: () => vehicleService.detail(id ?? ''),
    staleTime: QUERY_STALE_TIME.STANDARD,
    enabled: id !== null,
  })
}

export function useCreateVehicle() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (data: VehicleCreateRequest) => vehicleService.create(data),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: vehicleKeys.lists() }),
  })
}

export function useUpdateVehicle() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: VehicleUpdateRequest }) =>
      vehicleService.update(id, data),
    onSuccess: (vehicle) => {
      queryClient.invalidateQueries({ queryKey: vehicleKeys.lists() })
      queryClient.invalidateQueries({ queryKey: vehicleKeys.detail(vehicle.id) })
    },
  })
}

export function useDeleteVehicle() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => vehicleService.remove(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: vehicleKeys.lists() }),
  })
}
