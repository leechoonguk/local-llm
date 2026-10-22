"""LibraryHoldingService tests — the rebuild off the holdings and title ledgers, and its reads."""

import pytest
from sqlalchemy import select

from app.models.library.holding import LibraryHolding
from app.models.library.ledger_holding import LibraryLedgerHolding
from app.models.library.ledger_title import LibraryLedgerTitle
from app.schemas.library.holding import LibraryHoldingQueryFilter, LibraryHoldingRankFilter
from app.services.library.holding import LibraryHoldingService
from tests.agent.rows import holding_row, seed


SYNCED_BY = "batch:derive_library_tables"


@pytest.mark.asyncio
async def test_every_catalogued_holding_is_a_row_with_its_title(factory, pinned) -> None:
    """A holding the catalogue carries is a row with the title lent; an orphan reaches none.

    A count the portal left empty is none of anything, and a rerun replaces the table.
    """
    async with factory() as session:
        session.add_all(
            [
                LibraryLedgerTitle(isbn="A", title="바다의 지도"),
                LibraryLedgerHolding(
                    isbn="A",
                    branch_code="B001",
                    branch_name="중앙",
                    copy_count=3,
                    available_count=1,
                ),
                LibraryLedgerHolding(isbn="A", branch_code="B002", copy_count=None),
                LibraryLedgerHolding(isbn="Z", branch_code="B001", copy_count=9),
            ]
        )
        await session.commit()

    async with pinned() as session:
        service = LibraryHoldingService(session)
        assert await service.rebuild_holding(SYNCED_BY) == 2
        assert await service.rebuild_holding(SYNCED_BY) == 2

    async with factory() as session:
        result = await session.execute(select(LibraryHolding).order_by(LibraryHolding.branch_code))
        rows = result.scalars().all()
    assert [(r.branch_code, r.title, r.copy_count, r.available_count) for r in rows] == [
        ("B001", "바다의 지도", 3, 1),
        ("B002", "바다의 지도", 0, 0),
    ]
    assert {row.created_by for row in rows} == {SYNCED_BY}


@pytest.mark.asyncio
async def test_reads_page_count_rank_and_offer_the_rows_own_values(factory) -> None:
    """The entity's page, its count, a ranking with a folded measure, and its facets."""
    await seed(
        factory,
        holding_row("A", "B01", branch_name="중앙", copy_count=2),
        holding_row("B", "B01", branch_name="중앙", copy_count=3),
        holding_row("A", "B02", branch_name="동부", copy_count=1),
    )

    central = LibraryHoldingQueryFilter.model_validate({"branch_name": ["중앙"]})
    async with factory() as session:
        service = LibraryHoldingService(session)
        assert [row.isbn for row in await service.list_holdings(filters=central)] == ["A", "B"]
        assert await service.count_holdings(central) == 2
        ranked = LibraryHoldingRankFilter.model_validate(
            {"group_by": "branch_name", "measure": "copy_count"}
        )
        groups = await service.list_holding_groups(0, 10, ranked, "value", "desc")
        assert [(row.key, row.value) for row in groups] == [("중앙", 5), ("동부", 1)]
        assert await service.count_holding_groups(ranked) == 2
        facets = await service.list_holding_facets()
        assert (facets.branch_code, facets.branch_name) == (["B01", "B02"], ["동부", "중앙"])
