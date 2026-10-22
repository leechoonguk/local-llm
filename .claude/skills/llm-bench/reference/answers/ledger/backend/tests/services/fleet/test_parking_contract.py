"""FleetParkingContractService tests — every public method (success + error)."""

from uuid import uuid4

import pytest
from pydantic import ValidationError

from app.core.exceptions import NotFoundError
from app.schemas.fleet.parking_contract import (
    FleetParkingContractCreateRequest,
    FleetParkingContractUpdateRequest,
    to_read,
    to_read_list,
)
from app.services.fleet.parking_contract import FleetParkingContractService


MISSING_UUID = uuid4()

LOT_CODE = "1010001000001"


def _request(**overrides: object) -> FleetParkingContractCreateRequest:
    fields: dict[str, object] = {
        "parking_lot_code": LOT_CODE,
        "holder_name": "배송1팀",
        "monthly_fee": 150000,
    }
    return FleetParkingContractCreateRequest.model_validate(fields | overrides)


@pytest.mark.asyncio
async def test_parking_contract_service_crud(factory) -> None:
    """Each step in its own session, as a request would — no identity-map shortcuts."""
    async with factory() as session:
        created = await FleetParkingContractService(session).create_contract(_request(), "tester")
        item_id = created.id
        assert created.created_by == "tester"
        assert created.active is True

    async with factory() as session:
        svc = FleetParkingContractService(session)
        got = await svc.get_contract(item_id)
        assert to_read(got).id == item_id
        assert [read.id for read in to_read_list(await svc.list_contracts())] == [item_id]

    async with factory() as session:
        updated = await FleetParkingContractService(session).update_contract(
            item_id, FleetParkingContractUpdateRequest(active=False), "tester"
        )
        assert updated.active is False
        assert updated.monthly_fee == 150000
        assert updated.updated_by == "tester"

    async with factory() as session:
        await FleetParkingContractService(session).delete_contract(item_id)

    async with factory() as session:
        with pytest.raises(NotFoundError):
            await FleetParkingContractService(session).get_contract(item_id)


@pytest.mark.asyncio
async def test_parking_contract_service_not_found(factory) -> None:
    """Read, update and delete of a missing id all raise the same domain error."""
    async with factory() as session:
        with pytest.raises(NotFoundError):
            await FleetParkingContractService(session).get_contract(MISSING_UUID)
    async with factory() as session:
        with pytest.raises(NotFoundError):
            await FleetParkingContractService(session).update_contract(
                MISSING_UUID, FleetParkingContractUpdateRequest(active=False), "tester"
            )
    async with factory() as session:
        with pytest.raises(NotFoundError):
            await FleetParkingContractService(session).delete_contract(MISSING_UUID)


def test_parking_contract_request_refuses_what_the_columns_cannot_hold() -> None:
    """A negative fee and an over-wide lot code are 422s, not IntegrityErrors."""
    with pytest.raises(ValidationError):
        _request(monthly_fee=-1)
    with pytest.raises(ValidationError):
        _request(parking_lot_code="X" * 15)
