"""LibraryLedgerHoldingService tests - the ledger the holding sync replaces."""

import pytest

from app.core.exceptions import LedgerFloorError
from app.models.library.ledger_holding import LibraryLedgerHolding
from app.services.library.ledger_holding import LibraryLedgerHoldingService
from tests.services.ledger_helpers import ledger_rows, pages


SYNCED_BY = "batch:sync_library_ledger_holding"


def _record(**overrides: object) -> dict[str, object]:
    """One canonical record, in the keys the operation's fields map to."""
    record: dict[str, object] = {
        "isbn": "9788900000017",
        "branch_code": "B001",
        "branch_name": "중앙도서관",
        "call_number": "813.7-한54바",
        "copy_count": 3,
        "available_count": 1,
        "source_updated_at": "2026-10-01 02:00:00",
    }
    record.update(overrides)
    return record


@pytest.mark.asyncio
async def test_holding_keeps_one_row_per_isbn_and_branch(factory, pinned) -> None:
    """The pair is the key: two branches of one ISBN are two rows, a repeat is one."""
    async with pinned() as session:
        assert await LibraryLedgerHoldingService(session).replace_holding_ledger(
            pages([_record(), _record(branch_code="B002", copy_count=1)], [_record()]),
            SYNCED_BY,
        ) == (3, 2)

    async with factory() as session:
        rows = await ledger_rows(session, LibraryLedgerHolding)
        assert sorted((row.branch_code, row.copy_count) for row in rows) == [
            ("B001", 3),
            ("B002", 1),
        ]
        assert {row.created_by for row in rows} == {SYNCED_BY}


@pytest.mark.asyncio
async def test_holding_skips_records_without_a_key(factory, pinned) -> None:
    """A record missing either key part cannot be matched again, so it must not be stored."""
    async with pinned() as session:
        assert await LibraryLedgerHoldingService(session).replace_holding_ledger(
            pages([_record(), _record(isbn=None), _record(branch_code=""), "not-a-record"]),
            SYNCED_BY,
        ) == (4, 1)

    async with factory() as session:
        assert len(await ledger_rows(session, LibraryLedgerHolding)) == 1


@pytest.mark.asyncio
async def test_holding_pass_drops_what_the_portal_stopped_publishing(factory, pinned) -> None:
    """The fill is an overwrite: a holding missing from the pass stops being a row.

    A pass under half the live rows is refused first and the ledger keeps what
    it had; `floor=0` is the caller vouching for the short pass. An empty pass
    is refused at any floor, so there is no clearing a ledger through its feed.
    """
    async with pinned() as session:
        await LibraryLedgerHoldingService(session).replace_holding_ledger(
            pages([_record(), _record(branch_code="B002"), _record(branch_code="B003")]), SYNCED_BY
        )
    async with pinned() as session:
        with pytest.raises(LedgerFloorError):
            await LibraryLedgerHoldingService(session).replace_holding_ledger(
                pages([_record()]), SYNCED_BY
            )
    async with factory() as session:
        assert len(await ledger_rows(session, LibraryLedgerHolding)) == 3

    async with pinned() as session:
        assert await LibraryLedgerHoldingService(session).replace_holding_ledger(
            pages([_record()]), SYNCED_BY, floor=0
        ) == (1, 1)
    async with factory() as session:
        (row,) = await ledger_rows(session, LibraryLedgerHolding)
        assert row.branch_code == _record()["branch_code"]
