# ============================================================
# Imports
# ============================================================

# Deferred annotations, as every other repository declares them: the class's
# own `list` method would otherwise shadow the builtin in `-> list[...]`.
from __future__ import annotations

from datetime import UTC, datetime
from typing import Any
from uuid import UUID

from sqlalchemy import Select, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.sorting import ordered
from app.models.vehicle import Vehicle
from app.schemas.vehicle import VehicleCreateInternal, VehicleUpdateInternal


# ============================================================
# Classes
# ============================================================


class VehicleRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def get(self, vehicle_id: UUID) -> Vehicle | None:
        return await self.session.get(Vehicle, vehicle_id)

    async def get_by_plate(self, plate: str) -> Vehicle | None:
        result = await self.session.execute(select(Vehicle).where(Vehicle.plate == plate))
        return result.scalar_one_or_none()

    async def list(
        self,
        offset: int = 0,
        limit: int = 100,
        plate: str | None = None,
        sort: str | None = None,
        order: str = "asc",
    ) -> list[Vehicle]:
        # Grounded first is the endpoint's own order: those are the rows that
        # need action. A caller's sort goes in front of it, and it stays as the
        # tiebreak with the id last, so a page boundary never lands on two
        # overlapping sets.
        query = ordered(
            _apply_filters(select(Vehicle), plate),
            Vehicle,
            sort,
            order,
            Vehicle.grounded.desc(),
            Vehicle.id,
        )
        result = await self.session.execute(query.offset(offset).limit(limit))
        return list(result.scalars().all())

    async def count(self, plate: str | None = None) -> int:
        """How many rows the unwindowed `list` would return, under the same filter."""
        query = _apply_filters(select(func.count()).select_from(Vehicle), plate)
        result = await self.session.execute(query)
        return result.scalar_one()

    async def create(self, data: VehicleCreateInternal) -> Vehicle:
        vehicle = Vehicle(**data.model_dump())
        self.session.add(vehicle)
        await self.session.flush()
        return vehicle

    async def update(self, vehicle_id: UUID, data: VehicleUpdateInternal) -> Vehicle | None:
        vehicle = await self.session.get(Vehicle, vehicle_id)
        if vehicle is None:
            return None
        for field, value in data.model_dump(exclude_unset=True).items():
            setattr(vehicle, field, value)
        # Set before the flush: a post-flush assignment would cost a second
        # UPDATE (and a second version bump).
        vehicle.updated_at = datetime.now(UTC)
        await self.session.flush()
        return vehicle

    async def delete(self, vehicle_id: UUID) -> bool:
        vehicle = await self.session.get(Vehicle, vehicle_id)
        if vehicle is None:
            return False
        await self.session.delete(vehicle)
        return True


# ============================================================
# Functions
# ============================================================


def _apply_filters(query: Select[Any], plate: str | None) -> Select[Any]:
    """Narrow a vehicle query to plates containing `plate`.

    One builder for the page and its count, so the two never disagree.
    """
    if plate is None:
        return query
    return query.where(Vehicle.plate.ilike(f"%{plate}%"))
