"""VehicleService tests — every public method (success + error)."""

from uuid import uuid4

import pytest

from app.core.exceptions import ConflictError, NotFoundError
from app.schemas.vehicle import VehicleCreateRequest, VehicleUpdateRequest
from app.services.vehicle import PLATE_TAKEN_CODE, VehicleService


MISSING_UUID = uuid4()


@pytest.mark.asyncio
async def test_vehicle_service_crud(factory) -> None:
    """Each step in its own session, as a request would — no identity-map shortcuts."""
    async with factory() as session:
        created = await VehicleService(session).create_vehicle(
            VehicleCreateRequest(plate="12가3456", note="현장 A 전담"), "tester"
        )
        item_id = created.id
        assert created.created_by == "tester"

    async with factory() as session:
        svc = VehicleService(session)
        assert (await svc.get_vehicle(item_id)).plate == "12가3456"
        assert [v.id for v in await svc.list_vehicles()] == [item_id]
        assert await svc.count_vehicles() == 1

    async with factory() as session:
        updated = await VehicleService(session).update_vehicle(
            item_id, VehicleUpdateRequest(plate="12가3456", grounded=True), "tester"
        )
        assert updated.grounded is True
        assert updated.note == "현장 A 전담"

    async with factory() as session:
        await VehicleService(session).delete_vehicle(item_id)

    async with factory() as session:
        with pytest.raises(NotFoundError):
            await VehicleService(session).get_vehicle(item_id)


@pytest.mark.asyncio
async def test_vehicle_service_not_found(factory) -> None:
    """Read, update and delete of a missing id all raise the same domain error."""
    async with factory() as session:
        with pytest.raises(NotFoundError):
            await VehicleService(session).get_vehicle(MISSING_UUID)
    async with factory() as session:
        with pytest.raises(NotFoundError):
            await VehicleService(session).update_vehicle(
                MISSING_UUID, VehicleUpdateRequest(grounded=True), "tester"
            )
    async with factory() as session:
        with pytest.raises(NotFoundError):
            await VehicleService(session).delete_vehicle(MISSING_UUID)


@pytest.mark.asyncio
async def test_vehicle_service_plate_is_unique(factory) -> None:
    """A taken plate is a conflict on create and on update — never an IntegrityError."""
    async with factory() as session:
        svc = VehicleService(session)
        await svc.create_vehicle(VehicleCreateRequest(plate="11가1111", note="a"), "t")
    async with factory() as session:
        other = await VehicleService(session).create_vehicle(
            VehicleCreateRequest(plate="22나2222", note="b"), "t"
        )
    async with factory() as session:
        with pytest.raises(ConflictError) as created:
            await VehicleService(session).create_vehicle(
                VehicleCreateRequest(plate="11가1111", note="c"), "t"
            )
        assert created.value.code == PLATE_TAKEN_CODE
    async with factory() as session:
        with pytest.raises(ConflictError):
            await VehicleService(session).update_vehicle(
                other.id, VehicleUpdateRequest(plate="11가1111"), "t"
            )
