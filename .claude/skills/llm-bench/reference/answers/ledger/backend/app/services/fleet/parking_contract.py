# ============================================================
# Imports
# ============================================================

from __future__ import annotations

from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import NotFoundError
from app.models.fleet.parking_contract import FleetParkingContract
from app.repositories.fleet.parking_contract import FleetParkingContractRepository
from app.schemas.fleet.parking_contract import (
    FleetParkingContractCreateInternal,
    FleetParkingContractCreateRequest,
    FleetParkingContractUpdateInternal,
    FleetParkingContractUpdateRequest,
)


# ============================================================
# Classes
# ============================================================


class FleetParkingContractService:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.fleet_parking_contract_repository = FleetParkingContractRepository(session)

    async def get_contract(self, fleet_parking_contract_id: UUID) -> FleetParkingContract:
        contract = await self.fleet_parking_contract_repository.get(fleet_parking_contract_id)
        if contract is None:
            raise NotFoundError(fleet_parking_contract_id)
        return contract

    async def list_contracts(self, offset: int = 0, limit: int = 100) -> list[FleetParkingContract]:
        return await self.fleet_parking_contract_repository.list(offset, limit)

    async def create_contract(
        self, data: FleetParkingContractCreateRequest, created_by: str
    ) -> FleetParkingContract:
        internal = FleetParkingContractCreateInternal(**data.model_dump(), created_by=created_by)
        async with self.session.begin():
            return await self.fleet_parking_contract_repository.create(internal)

    async def update_contract(
        self,
        fleet_parking_contract_id: UUID,
        data: FleetParkingContractUpdateRequest,
        updated_by: str,
    ) -> FleetParkingContract:
        internal = FleetParkingContractUpdateInternal(
            **data.model_dump(exclude_unset=True), updated_by=updated_by
        )
        async with self.session.begin():
            contract = await self.fleet_parking_contract_repository.update(
                fleet_parking_contract_id, internal
            )
            if contract is None:
                raise NotFoundError(fleet_parking_contract_id)
            return contract

    async def delete_contract(self, fleet_parking_contract_id: UUID) -> None:
        async with self.session.begin():
            if not await self.fleet_parking_contract_repository.delete(fleet_parking_contract_id):
                raise NotFoundError(fleet_parking_contract_id)
