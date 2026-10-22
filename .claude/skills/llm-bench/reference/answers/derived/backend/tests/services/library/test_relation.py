"""LibraryRelationService tests — the rows a declared edge reaches from one row."""

from uuid import uuid4

import pytest

from app.core.exceptions import NotFoundError
from app.dependencies.entity import EDGE_READS, ENTITY_READS, get_entity_queries
from app.schemas.library.holding import LibraryHoldingQueryFilter
from app.services.library.relation import QUERIES, LibraryRelationService
from tests.agent.rows import holding_row, seed, title_row


@pytest.mark.asyncio
async def test_an_edge_reaches_the_parent_s_own_rows_narrowed_and_paged(factory) -> None:
    """A title's holdings are its own branches only, narrowed by the holding's own filter."""
    title, _other = await seed(factory, title_row("A"), title_row("B"))
    await seed(
        factory,
        holding_row("A", "B01", available_count=1),
        holding_row("A", "B02", available_count=0),
        holding_row("B", "B01"),
    )
    edge, _ = EDGE_READS["title", "holdings"]
    shelved = LibraryHoldingQueryFilter.model_validate({"where": ["available_count>=1"]})

    async with factory() as session:
        service = LibraryRelationService(session)
        rows = await service.list_related(title.id, edge, None, 0, 10)
        assert [row.branch_code for row in rows] == ["B01", "B02"]
        assert await service.count_related(title.id, edge, None) == 2
        assert await service.count_related(title.id, edge, shelved) == 1
        with pytest.raises(NotFoundError):
            await service.list_related(uuid4(), edge, None, 0, 10)


def test_every_entity_is_read_and_queried_by_its_own_table() -> None:
    """The reads, the edges and the compiled queries name the same entities."""
    assert set(ENTITY_READS) == {"title", "holding", "title_shortage"}
    assert {reads.entity.model for reads in ENTITY_READS.values()} == set(QUERIES)
    assert get_entity_queries() is QUERIES
