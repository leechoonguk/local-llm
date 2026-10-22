# ============================================================
# Imports
# ============================================================

from __future__ import annotations

from datetime import UTC, datetime
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.fleet.parking_contract import FleetParkingContract
from app.schemas.fleet.parking_contract import (
    FleetParkingContractCreateInternal,
    FleetParkingContractUpdateInternal,
)


# ============================================================
# Classes
# ============================================================


class FleetParkingContractRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def get(self, fleet_parking_contract_id: UUID) -> FleetParkingContract | None:
        return await self.session.get(FleetParkingContract, fleet_parking_contract_id)

    async def list(self, offset: int = 0, limit: int = 100) -> list[FleetParkingContract]:
        query = select(FleetParkingContract).order_by(FleetParkingContract.id)
        result = await self.session.execute(query.offset(offset).limit(limit))
        return list(result.scalars().all())

    async def create(self, data: FleetParkingContractCreateInternal) -> FleetParkingContract:
        contract = FleetParkingContract(**data.model_dump())
        self.session.add(contract)
        await self.session.flush()
        return contract

    async def update(
        self, fleet_parking_contract_id: UUID, data: FleetParkingContractUpdateInternal
    ) -> FleetParkingContract | None:
        contract = await self.session.get(FleetParkingContract, fleet_parking_contract_id)
        if contract is None:
            return None
        for field, value in data.model_dump(exclude_unset=True).items():
            setattr(contract, field, value)
        # Set before the flush: a post-flush assignment costs a second UPDATE
        # and a second version bump.
        contract.updated_at = datetime.now(UTC)
        await self.session.flush()
        return contract

    async def delete(self, fleet_parking_contract_id: UUID) -> bool:
        contract = await self.session.get(FleetParkingContract, fleet_parking_contract_id)
        if contract is None:
            return False
        await self.session.delete(contract)
        return True
