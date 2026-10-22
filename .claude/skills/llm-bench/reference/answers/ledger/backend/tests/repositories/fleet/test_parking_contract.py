"""FleetParkingContractRepository tests — the five operations in sequence."""

from uuid import uuid4

import pytest

from app.repositories.fleet.parking_contract import FleetParkingContractRepository
from app.schemas.fleet.parking_contract import (
    FleetParkingContractCreateInternal,
    FleetParkingContractUpdateInternal,
)


LOT_CODE = "1010001000001"


@pytest.mark.asyncio
async def test_parking_contract_repository_crud(factory) -> None:
    """Deleting twice reports `False` instead of raising — the service turns that into 404."""
    async with factory() as session:
        repo = FleetParkingContractRepository(session)
        created = await repo.create(
            FleetParkingContractCreateInternal(
                parking_lot_code=LOT_CODE,
                holder_name="배송1팀",
                monthly_fee=150000,
                created_by="tester",
            )
        )
        await session.commit()
        item_id = created.id
        assert created.parking_lot_code == LOT_CODE

        got = await repo.get(item_id)
        assert got is not None
        assert got.id == item_id
        assert len(await repo.list()) == 1

        updated = await repo.update(
            item_id, FleetParkingContractUpdateInternal(monthly_fee=160000, updated_by="tester")
        )
        assert updated is not None
        assert updated.monthly_fee == 160000
        assert (
            await repo.update(uuid4(), FleetParkingContractUpdateInternal(updated_by="tester"))
            is None
        )

        assert await repo.delete(item_id) is True
        await session.commit()
        assert await repo.get(item_id) is None
        assert await repo.delete(item_id) is False
