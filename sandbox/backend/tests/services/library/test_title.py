"""LibraryTitleService tests — the rebuild off the three library ledgers, and its reads."""

from uuid import uuid4

import pytest
from sqlalchemy import select

from app.core.exceptions import NotFoundError
from app.models.library.ledger_holding import LibraryLedgerHolding
from app.models.library.ledger_loan_stat import LibraryLedgerLoanStat
from app.models.library.ledger_title import LibraryLedgerTitle
from app.models.library.title import LibraryTitle
from app.schemas.library.title import LibraryTitleQueryFilter, LibraryTitleRankFilter
from app.services.library.title import LibraryTitleService


SYNCED_BY = "batch:derive_library_tables"


async def _rows(factory) -> dict[str, LibraryTitle]:
    async with factory() as session:
        result = await session.execute(select(LibraryTitle).order_by(LibraryTitle.isbn))
        return {row.isbn: row for row in result.scalars().all()}


@pytest.mark.asyncio
async def test_every_title_is_a_row_and_lends_its_holdings_and_newest_month(
    factory, pinned
) -> None:
    """Holdings are summed per ISBN, the newest month wins, and a rerun replaces.

    A title nobody holds and nobody borrowed is still a row - zero branches,
    no month - and a holding or a statistic whose ISBN the catalogue does not
    carry reaches nothing.
    """
    async with factory() as session:
        session.add_all(
            [
                LibraryLedgerTitle(isbn="A", title="바다의 지도", author="한서윤"),
                LibraryLedgerTitle(isbn="B", title="별을 세는 밤", author="한서윤"),
                LibraryLedgerHolding(isbn="A", branch_code="B001", copy_count=3, available_count=1),
                LibraryLedgerHolding(isbn="A", branch_code="B002", copy_count=None),
                LibraryLedgerHolding(isbn="Z", branch_code="B001", copy_count=9),
                LibraryLedgerLoanStat(isbn="A", period="202608", loan_count=12),
                LibraryLedgerLoanStat(isbn="A", period="202609", loan_count=9, reservation_count=6),
                LibraryLedgerLoanStat(isbn="Z", period="202609", loan_count=1),
            ]
        )
        await session.commit()

    async with pinned() as session:
        service = LibraryTitleService(session)
        assert await service.rebuild_title(SYNCED_BY) == 2
        assert await service.rebuild_title(SYNCED_BY) == 2

    rows = await _rows(factory)
    held, unheld = rows["A"], rows["B"]
    assert (held.branch_count, held.copy_count, held.available_count) == (2, 3, 1)
    assert (held.latest_period, held.latest_loan_count, held.latest_reservation_count) == (
        "202609",
        9,
        6,
    )
    assert (unheld.branch_count, unheld.copy_count, unheld.latest_period) == (0, 0, None)
    assert {row.created_by for row in rows.values()} == {SYNCED_BY}


@pytest.mark.asyncio
async def test_reads_page_count_and_list_the_namesakes(factory) -> None:
    """A row reads back by id; facets are the rows' own values; namesakes exclude the row.

    A row with no author has no namesakes rather than every other authorless row.
    """
    async with factory() as session:
        session.add_all(
            [
                LibraryTitle(isbn="1", author="한서윤", subject_code="813", language_code="kor"),
                LibraryTitle(isbn="2", author="한서윤", subject_code="813", language_code="kor"),
                LibraryTitle(isbn="3", author=None, subject_code="525", language_code="eng"),
            ]
        )
        await session.commit()

    async with factory() as session:
        service = LibraryTitleService(session)
        assert await service.count_titles() == 3
        rows = {row.isbn: row for row in await service.list_titles()}
        found = await service.get_title(rows["1"].id)
        assert found.isbn == "1"
        with pytest.raises(NotFoundError):
            await service.get_title(uuid4())
        facets = await service.list_title_facets()
        assert (facets.subject_code, facets.language_code) == (["525", "813"], ["eng", "kor"])
        assert [t.isbn for t in await service.list_same_author(found)] == ["2"]
        assert await service.list_same_author(rows["3"]) == []


@pytest.mark.asyncio
async def test_the_agent_reads_page_rank_and_offer_the_entity_s_own_values(factory) -> None:
    """The entity's page, its count, a ranking and its facets - one narrowing for all four."""
    async with factory() as session:
        session.add_all(
            [
                LibraryTitle(
                    isbn="1", subject_code="813", language_code="kor", published_year="2024"
                ),
                LibraryTitle(
                    isbn="2", subject_code="813", language_code="eng", published_year="2021"
                ),
                LibraryTitle(isbn="3", subject_code="525", language_code="eng"),
            ]
        )
        await session.commit()

    english = LibraryTitleQueryFilter.model_validate({"language_code": ["eng"]})
    async with factory() as session:
        service = LibraryTitleService(session)
        assert [row.isbn for row in await service.list_title_rows(filters=english)] == ["2", "3"]
        assert await service.count_title_rows(english) == 2
        ranked = LibraryTitleRankFilter.model_validate({"group_by": "subject_code"})
        groups = await service.list_title_groups(0, 10, ranked, "row_count", "desc")
        assert [(row.key, row.row_count) for row in groups] == [("813", 2), ("525", 1)]
        assert await service.count_title_groups(ranked) == 2
        facets = await service.list_title_query_facets()
        assert facets.published_year == ["2024", "2021"]
        assert facets.language_code == ["eng", "kor"]
