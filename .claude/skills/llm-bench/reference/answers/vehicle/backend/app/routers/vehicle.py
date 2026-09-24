# ============================================================
# Imports
# ============================================================

from __future__ import annotations

from uuid import UUID

from fastapi import APIRouter, status

from app.core.settings import settings
from app.dependencies.auth import CurrentUserDep
from app.dependencies.query import (
    LimitQuery,
    OffsetQuery,
    OrderQuery,
    TextFilterQuery,
    VehicleSortQuery,
)
from app.dependencies.services import VehicleServiceDep
from app.schemas.page import Page
from app.schemas.vehicle import (
    VehicleCreateRequest,
    VehicleReadResponse,
    VehicleUpdateRequest,
    to_read,
    to_read_list,
)


# ============================================================
# Router
# ============================================================

router = APIRouter(
    prefix="/vehicle",
    tags=["vehicle"],
    responses={404: {"description": "Not found"}},
)


@router.post("/", status_code=status.HTTP_201_CREATED)
async def create_vehicle(
    data: VehicleCreateRequest, vehicle_service: VehicleServiceDep, current_user: CurrentUserDep
) -> VehicleReadResponse:
    vehicle = await vehicle_service.create_vehicle(data, created_by=current_user.username)
    return to_read(vehicle)


@router.get("/")
async def list_vehicles(
    vehicle_service: VehicleServiceDep,
    current_user: CurrentUserDep,
    offset: OffsetQuery = 0,
    limit: LimitQuery = settings.items_per_user,
    plate: TextFilterQuery = None,
    sort: VehicleSortQuery = None,
    order: OrderQuery = "asc",
) -> Page[VehicleReadResponse]:
    return Page(
        items=to_read_list(await vehicle_service.list_vehicles(offset, limit, plate, sort, order)),
        total=await vehicle_service.count_vehicles(plate),
    )


@router.get("/{vehicle_id}")
async def get_vehicle(
    vehicle_id: UUID, vehicle_service: VehicleServiceDep, current_user: CurrentUserDep
) -> VehicleReadResponse:
    return to_read(await vehicle_service.get_vehicle(vehicle_id))


@router.patch("/{vehicle_id}")
async def update_vehicle(
    vehicle_id: UUID,
    data: VehicleUpdateRequest,
    vehicle_service: VehicleServiceDep,
    current_user: CurrentUserDep,
) -> VehicleReadResponse:
    vehicle = await vehicle_service.update_vehicle(
        vehicle_id, data, updated_by=current_user.username
    )
    return to_read(vehicle)


@router.delete("/{vehicle_id}")
async def delete_vehicle(
    vehicle_id: UUID, vehicle_service: VehicleServiceDep, current_user: CurrentUserDep
) -> dict[str, bool]:
    await vehicle_service.delete_vehicle(vehicle_id)
    return {"ok": True}
