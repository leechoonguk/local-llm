"""Batch job tests — derive_library_tables against an in-memory engine."""

from uuid import UUID

import pytest
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

import app.batch.derive_library_tables as derive
from app.core.exceptions import BatchSkippedError
from app.models.library.holding import LibraryHolding
from app.models.library.ledger_holding import LibraryLedgerHolding
from app.models.library.ledger_loan_stat import LibraryLedgerLoanStat
from app.models.library.ledger_title import LibraryLedgerTitle
from app.models.library.title import LibraryTitle
from app.models.library.title_shortage import LibraryTitleShortage
from app.services.batch.run import BatchRunService, current_run_id
from tests.batch.scripted import rows, swapped_engine


async def _ledgers(engine) -> None:
    """Two titles: one held and borrowed, one asked for and held nowhere - every table filled."""
    factory = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)
    async with factory() as session:
        session.add_all(
            [
                LibraryLedgerTitle(isbn="9788900000017", title="바다의 지도"),
                LibraryLedgerTitle(isbn="9788900000024", title="별을 세는 밤"),
                LibraryLedgerHolding(isbn="9788900000017", branch_code="B001", copy_count=3),
                LibraryLedgerLoanStat(isbn="9788900000017", period="202609", loan_count=9),
                LibraryLedgerLoanStat(isbn="9788900000024", period="202609", reservation_count=2),
            ]
        )
        await session.commit()


async def _start_run(engine, code: str) -> UUID:
    factory = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)
    async with factory() as session:
        run = await BatchRunService(session).create_started_run(None, code, "CRON", "scheduler")
        return run.id


@pytest.mark.asyncio
async def test_derive_rebuilds_every_derived_table_off_the_ledgers() -> None:
    """One run fills every derived table and reports the rows it wrote over all of them."""
    async with swapped_engine(derive) as engine:
        await _ledgers(engine)

        assert await derive.derive_library_tables() == 4

        (holding,) = await rows(engine, LibraryHolding)
        assert (holding.isbn, holding.title, holding.copy_count) == (
            "9788900000017",
            "바다의 지도",
            3,
        )

        titles = {row.isbn: row for row in await rows(engine, LibraryTitle)}
        assert titles["9788900000017"].copy_count == 3
        assert titles["9788900000017"].latest_loan_count == 9
        assert titles["9788900000024"].branch_count == 0

        (shortage,) = await rows(engine, LibraryTitleShortage)
        assert (shortage.isbn, shortage.title, shortage.period) == (
            "9788900000024",
            "별을 세는 밤",
            "202609",
        )
        assert (shortage.loan_count, shortage.reservation_count) == (0, 2)


@pytest.mark.asyncio
async def test_derive_stands_down_while_a_ledger_job_is_running() -> None:
    """A ledger job or a second derivation in flight: skip, write nothing.

    Any other job running is not its business, and its own run - the row the
    scheduler opened for this very execution - is not somebody else.
    """
    async with swapped_engine(derive) as engine:
        await _ledgers(engine)
        await _start_run(engine, "sync_library_ledger_holding")

        with pytest.raises(BatchSkippedError, match="sync_library_ledger_holding"):
            await derive.derive_library_tables()
        assert await rows(engine, LibraryTitle) == []

    async with swapped_engine(derive) as engine:
        await _ledgers(engine)
        await _start_run(engine, "derive_library_tables")

        with pytest.raises(BatchSkippedError, match="derive_library_tables"):
            await derive.derive_library_tables()

    async with swapped_engine(derive) as engine:
        await _ledgers(engine)
        await _start_run(engine, "purge_old_batch_runs")
        own = await _start_run(engine, "derive_library_tables")

        token = current_run_id.set(own)
        try:
            assert await derive.derive_library_tables() == 4
        finally:
            current_run_id.reset(token)
