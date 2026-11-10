"""LibraryLedgerLoanStatService tests - the ledger the loan statistics sync replaces."""

import pytest

from app.core.exceptions import LedgerFloorError
from app.models.library.ledger_loan_stat import LibraryLedgerLoanStat
from app.services.library.ledger_loan_stat import LibraryLedgerLoanStatService
from tests.services.ledger_helpers import ledger_rows, pages


SYNCED_BY = "batch:sync_library_ledger_loan_stat"


def _record(**overrides: object) -> dict[str, object]:
    """One canonical record, in the keys the operation's fields map to."""
    record: dict[str, object] = {
        "isbn": "9788900000017",
        "period": "202609",
        "loan_count": 9,
        "reservation_count": 6,
        "source_updated_at": "2026-10-01 03:00:00",
    }
    record.update(overrides)
    return record


@pytest.mark.asyncio
async def test_loan_stat_keeps_one_row_per_isbn_and_month(factory, pinned) -> None:
    """The pair is the key: two months of one ISBN are two rows."""
    async with pinned() as session:
        assert await LibraryLedgerLoanStatService(session).replace_loan_stat_ledger(
            pages([_record(period="202608", loan_count=12), _record()]), SYNCED_BY
        ) == (2, 2)

    async with factory() as session:
        rows = await ledger_rows(session, LibraryLedgerLoanStat)
        assert sorted((row.period, row.loan_count) for row in rows) == [
            ("202608", 12),
            ("202609", 9),
        ]


@pytest.mark.asyncio
async def test_loan_stat_skips_records_without_a_key(factory, pinned) -> None:
    """A record missing either key part cannot be matched again, so it must not be stored."""
    async with pinned() as session:
        assert await LibraryLedgerLoanStatService(session).replace_loan_stat_ledger(
            pages([_record(), _record(isbn=None), _record(period=None), "not-a-record"]),
            SYNCED_BY,
        ) == (4, 1)

    async with factory() as session:
        assert len(await ledger_rows(session, LibraryLedgerLoanStat)) == 1


@pytest.mark.asyncio
async def test_loan_stat_pass_drops_what_the_portal_stopped_publishing(factory, pinned) -> None:
    """The fill is an overwrite: a month missing from the pass stops being a row.

    A pass under half the live rows is refused first and the ledger keeps what
    it had; `floor=0` is the caller vouching for the short pass. An empty pass
    is refused at any floor, so there is no clearing a ledger through its feed.
    """
    async with pinned() as session:
        await LibraryLedgerLoanStatService(session).replace_loan_stat_ledger(
            pages([_record(), _record(period="202608"), _record(period="202607")]), SYNCED_BY
        )
    async with pinned() as session:
        with pytest.raises(LedgerFloorError):
            await LibraryLedgerLoanStatService(session).replace_loan_stat_ledger(
                pages([_record()]), SYNCED_BY
            )
    async with factory() as session:
        assert len(await ledger_rows(session, LibraryLedgerLoanStat)) == 3

    async with pinned() as session:
        assert await LibraryLedgerLoanStatService(session).replace_loan_stat_ledger(
            pages([_record()]), SYNCED_BY, floor=0
        ) == (1, 1)
    async with factory() as session:
        (row,) = await ledger_rows(session, LibraryLedgerLoanStat)
        assert row.period == _record()["period"]
