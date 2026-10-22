"""LibraryAvailabilityService tests - one edition's lending state over the two derived tables."""

from uuid import uuid4

import pytest

from app.core.exceptions import NotFoundError
from app.services.library.availability import LibraryAvailabilityService
from tests.agent.rows import holding_row, seed, title_row


@pytest.mark.asyncio
async def test_a_title_reads_with_its_branches_lendable_first_and_the_counts_no_row_holds(
    factory,
) -> None:
    """Branches with a copy to lend come first; the two counts are read off the rows.

    Another edition's branches never join, and the lent-out count never goes
    below zero when the derived sums disagree.
    """
    title, _, _, _, unheld = await seed(
        factory,
        title_row("9788900000001", branch_count=3, copy_count=6, available_count=2),
        holding_row("9788900000001", "B01", copy_count=2, available_count=0),
        holding_row("9788900000001", "B02", copy_count=3, available_count=2),
        holding_row("9788900000002", "B03", copy_count=1, available_count=1),
        title_row("9788900000003", branch_count=0, copy_count=0, available_count=1),
    )

    async with factory() as session:
        service = LibraryAvailabilityService(session)
        read = await service.get_title_availability(title.id)
        lonely = await service.get_title_availability(unheld.id)

    assert (read.id, read.isbn) == (title.id, "9788900000001")
    assert [row.branch_code for row in read.holdings] == ["B02", "B01"]
    assert (read.available_branch_count, read.unavailable_count) == (1, 4)
    assert (lonely.holdings, lonely.available_branch_count, lonely.unavailable_count) == ([], 0, 0)


@pytest.mark.asyncio
async def test_an_unknown_title_is_not_found(factory) -> None:
    """An id no title row has is the domain's not-found, which the route answers 404."""
    async with factory() as session:
        with pytest.raises(NotFoundError):
            await LibraryAvailabilityService(session).get_title_availability(uuid4())
