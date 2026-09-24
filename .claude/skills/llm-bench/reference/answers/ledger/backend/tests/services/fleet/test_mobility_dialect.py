"""The 도시 모빌리티 포털 wire dialect — what its records mean before a ledger sees them."""

import pytest

from app.schemas.fleet.ledger_parking_lot import FleetLedgerParkingLotCreateRequest


def _record(**overrides: object) -> dict[str, object]:
    record: dict[str, object] = {"parking_lot_code": "SEOUL-0001"}
    record.update(overrides)
    return record


@pytest.mark.parametrize(
    ("published", "stored"),
    [
        ("120", 120),
        ("1,024", 1024),  # the portal groups thousands on its larger lots
        ("", None),  # blank is the portal declining to say, not a lot with no spaces
        ("미정", None),  # prose in a numeric column is unreadable, and the row survives it
        (None, None),  # a key the page omitted entirely
    ],
)
def test_a_published_count_reads_as_a_number_or_as_nothing(
    published: object, stored: int | None
) -> None:
    """총 주차면수 arrives as text; the column is a number the ledger can sum."""
    parsed = FleetLedgerParkingLotCreateRequest.from_record(_record(total_slots=published))

    assert parsed is not None
    assert parsed.total_slots == stored


def test_a_value_that_is_not_a_portal_string_is_not_a_reading() -> None:
    """A page that answers an object where text belongs has no reading to store."""
    record = _record(parking_lot_name={"ko": "시청"})
    parsed = FleetLedgerParkingLotCreateRequest.from_record(record)

    assert parsed is not None
    assert parsed.parking_lot_name is None
