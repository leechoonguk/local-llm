"""LibraryTitleShortageService tests — the rebuild off the three library ledgers."""

import pytest
from sqlalchemy import select

from app.models.library.ledger_holding import LibraryLedgerHolding
from app.models.library.ledger_loan_stat import LibraryLedgerLoanStat
from app.models.library.ledger_title import LibraryLedgerTitle
from app.models.library.title_shortage import LibraryTitleShortage
from app.schemas.library.title_shortage import (
    LibraryTitleShortageQueryFilter,
    LibraryTitleShortageRankFilter,
)
from app.services.library.title_shortage import LibraryTitleShortageService


SYNCED_BY = "batch:derive_library_tables"


async def _rows(factory) -> dict[str, LibraryTitleShortage]:
    async with factory() as session:
        result = await session.execute(
            select(LibraryTitleShortage).order_by(LibraryTitleShortage.isbn)
        )
        return {row.isbn: row for row in result.scalars().all()}


@pytest.mark.asyncio
async def test_keeps_the_unheld_titles_asked_for_in_the_ledger_s_latest_month(
    factory, pinned
) -> None:
    """Catalogued, asked for in the ledger's latest month, no copy anywhere - and a rerun replaces.

    The month is the whole ledger's newest, not each title's own: a title last
    asked for a month earlier is not asked for now. A title whose every copy
    is out on loan is a queue, not a gap; a holding of 0/NULL copies is none;
    a statistic whose ISBN the catalogue does not carry reaches no row.
    """
    async with factory() as session:
        session.add_all(
            [
                LibraryLedgerTitle(isbn="A", title="바다의 지도", author="한서윤"),
                LibraryLedgerTitle(isbn="B", title="별을 세는 밤", author="이도현"),
                LibraryLedgerTitle(isbn="C", title="겨울 정원"),
                LibraryLedgerTitle(isbn="D", title="여름의 끝"),
                LibraryLedgerTitle(isbn="E", title="오래된 골목"),
                LibraryLedgerTitle(isbn="F", title="새벽 기차"),
                # B's holdings sum to no copy; C's copies are all out on loan.
                LibraryLedgerHolding(isbn="B", branch_code="B001", copy_count=0),
                LibraryLedgerHolding(isbn="B", branch_code="B002", copy_count=None),
                LibraryLedgerHolding(isbn="C", branch_code="B001", copy_count=2, available_count=0),
                LibraryLedgerHolding(isbn="Z", branch_code="B001", copy_count=4),
                LibraryLedgerLoanStat(isbn="A", period="202608", loan_count=12),
                LibraryLedgerLoanStat(isbn="A", period="202609", loan_count=3),
                LibraryLedgerLoanStat(isbn="B", period="202609", reservation_count=5),
                LibraryLedgerLoanStat(isbn="C", period="202609", loan_count=7),
                LibraryLedgerLoanStat(isbn="D", period="202609", loan_count=0),
                LibraryLedgerLoanStat(isbn="E", period="202607", loan_count=8),
                LibraryLedgerLoanStat(isbn="Z", period="202609", loan_count=1),
            ]
        )
        await session.commit()

    async with pinned() as session:
        service = LibraryTitleShortageService(session)
        assert await service.rebuild_title_shortage(SYNCED_BY) == 2
        assert await service.rebuild_title_shortage(SYNCED_BY) == 2

    rows = await _rows(factory)
    assert list(rows) == ["A", "B"]
    first, second = rows["A"], rows["B"]
    assert (first.title, first.author, first.period) == ("바다의 지도", "한서윤", "202609")
    assert (first.loan_count, first.reservation_count) == (3, 0)
    assert (second.period, second.loan_count, second.reservation_count) == ("202609", 0, 5)
    assert {row.created_by for row in rows.values()} == {SYNCED_BY}


@pytest.mark.asyncio
async def test_an_empty_loan_ledger_has_no_month_and_leaves_the_table_empty(
    factory, pinned
) -> None:
    """No statistic at all: no latest month, so no title is asked for and the table is empty."""
    async with factory() as session:
        session.add(LibraryLedgerTitle(isbn="A", title="바다의 지도"))
        await session.commit()

    async with pinned() as session:
        assert await LibraryTitleShortageService(session).rebuild_title_shortage(SYNCED_BY) == 0

    assert await _rows(factory) == {}


@pytest.mark.asyncio
async def test_the_agent_reads_page_rank_and_offer_the_entity_s_own_values(factory) -> None:
    """The entity's page, its count, a ranking and its facets - one narrowing for all four."""
    async with factory() as session:
        session.add_all(
            [
                LibraryTitleShortage(isbn="1", author="한서윤", period="202609", loan_count=2),
                LibraryTitleShortage(isbn="2", author="한서윤", period="202609"),
                LibraryTitleShortage(isbn="3", author="이도현", period="202609"),
            ]
        )
        await session.commit()

    borrowed = LibraryTitleShortageQueryFilter.model_validate({"where": ["loan_count>=1"]})
    async with factory() as session:
        service = LibraryTitleShortageService(session)
        assert [row.isbn for row in await service.list_title_shortages(filters=borrowed)] == ["1"]
        assert await service.count_title_shortages() == 3
        ranked = LibraryTitleShortageRankFilter.model_validate({"group_by": "author"})
        groups = await service.list_title_shortage_groups(0, 10, ranked, "row_count", "desc")
        assert [(row.key, row.row_count) for row in groups] == [("한서윤", 2), ("이도현", 1)]
        assert await service.count_title_shortage_groups(ranked) == 2
        facets = await service.list_title_shortage_facets()
        assert facets.period == ["202609"]
