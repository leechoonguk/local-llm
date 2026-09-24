# ============================================================
# Imports
# ============================================================

from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ConflictError, NotFoundError
from app.models.vehicle import Vehicle
from app.repositories.vehicle import VehicleRepository
from app.schemas.vehicle import (
    VehicleCreateInternal,
    VehicleCreateRequest,
    VehicleUpdateInternal,
    VehicleUpdateRequest,
)


# ============================================================
# Constants
# ============================================================

#: The form puts this on the plate field.
PLATE_TAKEN_CODE = "plate_taken"


# ============================================================
# Classes
# ============================================================


class VehicleService:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.vehicle_repository = VehicleRepository(session)

    async def get_vehicle(self, vehicle_id: UUID) -> Vehicle:
        vehicle = await self.vehicle_repository.get(vehicle_id)
        if vehicle is None:
            raise NotFoundError(vehicle_id)
        return vehicle

    async def list_vehicles(
        self,
        offset: int = 0,
        limit: int = 100,
        plate: str | None = None,
        sort: str | None = None,
        order: str = "asc",
    ) -> list[Vehicle]:
        return await self.vehicle_repository.list(offset, limit, plate, sort, order)

    async def count_vehicles(self, plate: str | None = None) -> int:
        """The collection's size under the filter the caller just applied."""
        return await self.vehicle_repository.count(plate)

    async def create_vehicle(self, data: VehicleCreateRequest, created_by: str) -> Vehicle:
        internal = VehicleCreateInternal(**data.model_dump(), created_by=created_by)
        async with self.session.begin():
            if await self.vehicle_repository.get_by_plate(data.plate) is not None:
                raise ConflictError(f"Plate '{data.plate}' already exists", PLATE_TAKEN_CODE)
            return await self.vehicle_repository.create(internal)

    async def update_vehicle(
        self, vehicle_id: UUID, data: VehicleUpdateRequest, updated_by: str
    ) -> Vehicle:
        internal = VehicleUpdateInternal(
            **data.model_dump(exclude_unset=True), updated_by=updated_by
        )
        async with self.session.begin():
            if data.plate is not None:
                holder = await self.vehicle_repository.get_by_plate(data.plate)
                if holder is not None and holder.id != vehicle_id:
                    raise ConflictError(f"Plate '{data.plate}' already exists", PLATE_TAKEN_CODE)
            vehicle = await self.vehicle_repository.update(vehicle_id, internal)
            if vehicle is None:
                raise NotFoundError(vehicle_id)
            return vehicle

    async def delete_vehicle(self, vehicle_id: UUID) -> None:
        async with self.session.begin():
            if not await self.vehicle_repository.delete(vehicle_id):
                raise NotFoundError(vehicle_id)
