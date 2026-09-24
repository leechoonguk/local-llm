"""FleetLedgerParkingLotService tests — the ledger the 도시 모빌리티 batch replaces."""

import pytest

from app.models.fleet.ledger_parking_lot import FleetLedgerParkingLot
from app.services.fleet.ledger_parking_lot import FleetLedgerParkingLotService
from tests.services.food.helpers import ledger_rows, pages


PARKING_LOT_CODE = "SEOUL-0001"
SYNCED_BY = "batch:sync_fleet_ledger_parking_lot"


def _service(session) -> FleetLedgerParkingLotService:
    return FleetLedgerParkingLotService(session)


def _record(**overrides: object) -> dict[str, object]:
    """One canonical M120 record, in the keys the operation's fields map to."""
    record: dict[str, object] = {
        "parking_lot_code": PARKING_LOT_CODE,
        "parking_lot_name": "시청 앞 공영주차장",
        "address": "서울특별시 중구 세종대로 110",
        "parking_kind": "공영",
        "total_slots": "120",
        "charge_info": "최초 30분 1,000원, 이후 10분당 500원",
        "operator_name": "서울특별시",
        "last_updated_date": "20260901",
    }
    record.update(overrides)
    return record


@pytest.mark.asyncio
async def test_a_pass_writes_the_feed_column_for_column(factory, pinned) -> None:
    """The ledger is the portal's record, read through the wire types.

    A published count arrives as text and is stored as a number; a blank one is
    the portal declining to say and stays NULL, which is a different fact from
    a lot with no spaces.
    """
    async with pinned() as session:
        assert await _service(session).replace_parking_lot_ledger(
            pages([_record(), _record(parking_lot_code="SEOUL-0002", total_slots="")]),
            SYNCED_BY,
        ) == (2, 2)

    async with factory() as session:
        written = await ledger_rows(session, FleetLedgerParkingLot)
    rows = {row.parking_lot_code: row for row in written}

    assert rows[PARKING_LOT_CODE].total_slots == 120
    assert rows[PARKING_LOT_CODE].parking_kind == "공영"
    assert rows[PARKING_LOT_CODE].created_by == SYNCED_BY
    assert rows["SEOUL-0002"].total_slots is None


@pytest.mark.asyncio
async def test_a_record_without_its_code_cannot_become_a_row(factory, pinned) -> None:
    """The key is 주차장코드: a record without one could never be matched again."""
    async with pinned() as session:
        assert await _service(session).replace_parking_lot_ledger(
            pages([_record(), _record(parking_lot_code="  ")]),
            SYNCED_BY,
        ) == (2, 1)

    async with factory() as session:
        rows = await ledger_rows(session, FleetLedgerParkingLot)

    assert [row.parking_lot_code for row in rows] == [PARKING_LOT_CODE]


@pytest.mark.asyncio
async def test_the_ledger_after_a_second_pass_is_the_second_pass(factory, pinned) -> None:
    """A whole pass replaces: what the portal stopped publishing stops being a row."""
    async with pinned() as session:
        await _service(session).replace_parking_lot_ledger(
            pages([_record(), _record(parking_lot_code="SEOUL-0002")]), SYNCED_BY
        )
    async with pinned() as session:
        assert await _service(session).replace_parking_lot_ledger(
            pages([_record(parking_lot_name="시청 앞 주차장")]), SYNCED_BY
        ) == (1, 1)

    async with factory() as session:
        rows = await ledger_rows(session, FleetLedgerParkingLot)

    assert [row.parking_lot_code for row in rows] == [PARKING_LOT_CODE]
    assert rows[0].parking_lot_name == "시청 앞 주차장"
