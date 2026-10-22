"""FleetLedgerParkingLotService tests - the ledger the parking lot sync replaces."""

import pytest

from app.models.fleet.ledger_parking_lot import FleetLedgerParkingLot
from app.services.fleet.ledger_parking_lot import FleetLedgerParkingLotService
from tests.services.ledger_helpers import ledger_rows, pages


SYNCED_BY = "batch:sync_fleet_ledger_parking_lot"

PARKING_LOT_CODE = "1010001000001"


def _record(**overrides: object) -> dict[str, object]:
    """One canonical record, in the keys the operation's fields map to."""
    record: dict[str, object] = {
        "parking_lot_code": PARKING_LOT_CODE,
        "parking_lot_name": "시청 앞 공영주차장",
        "address": "중앙구 시청로 110",
        "parking_kind": "공영",
        "total_slot_count": "120",
        "charge_info": "최초 30분 1,000원 / 이후 10분당 500원",
        "operator_name": "중앙구 시설관리공단",
        "last_updated_date": "20260901",
    }
    record.update(overrides)
    return record


@pytest.mark.asyncio
async def test_parking_lot_after_a_second_pass_is_the_second_pass(factory, pinned) -> None:
    """A re-sent row is written again, under the id its key mints, read in the portal's dialect.

    The count arrives as text and is stored as a number; a blank one is the
    portal declining to say and stays NULL - not a lot with no spaces.
    """
    async with pinned() as session:
        service = FleetLedgerParkingLotService(session)
        assert await service.replace_parking_lot_ledger(pages([_record()]), SYNCED_BY) == (1, 1)

    async with factory() as session:
        (first,) = await ledger_rows(session, FleetLedgerParkingLot)
        assert first.total_slot_count == 120

    async with pinned() as session:
        service = FleetLedgerParkingLotService(session)
        assert await service.replace_parking_lot_ledger(
            pages([_record(total_slot_count="", parking_lot_name=" 시청 앞 주차장 ")]), SYNCED_BY
        ) == (1, 1)

    async with factory() as session:
        (row,) = await ledger_rows(session, FleetLedgerParkingLot)
        assert row.id == first.id
        assert (row.parking_lot_name, row.total_slot_count) == ("시청 앞 주차장", None)
        assert row.created_by == SYNCED_BY


@pytest.mark.asyncio
async def test_parking_lot_pass_drops_what_the_portal_stopped_publishing(factory, pinned) -> None:
    """The fill is an overwrite: a lot missing from the pass stops being a row."""
    async with pinned() as session:
        await FleetLedgerParkingLotService(session).replace_parking_lot_ledger(
            pages([_record(), _record(parking_lot_code="1010001000002")]), SYNCED_BY
        )
    async with pinned() as session:
        assert await FleetLedgerParkingLotService(session).replace_parking_lot_ledger(
            pages([_record()]), SYNCED_BY, floor=0
        ) == (1, 1)

    async with factory() as session:
        rows = await ledger_rows(session, FleetLedgerParkingLot)
        assert [row.parking_lot_code for row in rows] == [PARKING_LOT_CODE]


@pytest.mark.asyncio
async def test_parking_lot_skips_records_without_a_key(factory, pinned) -> None:
    """A record missing its 주차장코드 cannot be matched again, so it must not be stored."""
    async with pinned() as session:
        assert await FleetLedgerParkingLotService(session).replace_parking_lot_ledger(
            pages(
                [_record(), _record(parking_lot_code=None)], [_record(parking_lot_code="  "), "x"]
            ),
            SYNCED_BY,
        ) == (4, 1)

    async with factory() as session:
        assert len(await ledger_rows(session, FleetLedgerParkingLot)) == 1
