"""VehicleRepository tests — CRUD, the plate lookup, and the grounded-first order."""

from uuid import uuid4

import pytest

from app.repositories.vehicle import VehicleRepository
from app.schemas.vehicle import VehicleCreateInternal, VehicleUpdateInternal


@pytest.mark.asyncio
async def test_vehicle_repository_crud(factory) -> None:
    """The five operations in sequence, ending with a second delete that reports `False`."""
    async with factory() as session:
        repo = VehicleRepository(session)
        created = await repo.create(
            VehicleCreateInternal(plate="12가3456", note="현장 A 전담", created_by="tester")
        )
        await session.commit()
        item_id = created.id
        assert created.grounded is False
        assert created.inspected_at is None

        got = await repo.get(item_id)
        assert got is not None
        assert (await repo.get_by_plate("12가3456")) is not None
        assert await repo.get_by_plate("없는번호") is None

        updated = await repo.update(
            item_id, VehicleUpdateInternal(grounded=True, updated_by="tester")
        )
        assert updated is not None
        assert updated.grounded is True
        assert await repo.update(uuid4(), VehicleUpdateInternal(updated_by="tester")) is None

        assert await repo.delete(item_id) is True
        await session.commit()
        assert await repo.get(item_id) is None
        assert await repo.delete(item_id) is False


@pytest.mark.asyncio
async def test_vehicle_repository_lists_grounded_first(factory) -> None:
    """The endpoint's own order puts grounded vehicles first; the filter and count agree."""
    async with factory() as session:
        repo = VehicleRepository(session)
        await repo.create(VehicleCreateInternal(plate="11가1111", note="운행", created_by="t"))
        await repo.create(
            VehicleCreateInternal(plate="22나2222", note="정비", grounded=True, created_by="t")
        )
        await session.commit()

        assert [v.plate for v in await repo.list()] == ["22나2222", "11가1111"]
        assert [v.plate for v in await repo.list(sort="plate")] == ["11가1111", "22나2222"]
        assert [v.plate for v in await repo.list(plate="나")] == ["22나2222"]
        assert await repo.count() == 2
        assert await repo.count(plate="나") == 1
