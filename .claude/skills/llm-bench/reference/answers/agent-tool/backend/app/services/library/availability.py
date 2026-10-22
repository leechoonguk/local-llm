# ============================================================
# Imports
# ============================================================

from __future__ import annotations

from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import NotFoundError
from app.repositories.library.holding import LibraryHoldingRepository
from app.repositories.library.title import LibraryTitleRepository
from app.schemas.library.holding import LibraryHoldingReadResponse
from app.schemas.library.title import LibraryTitleAvailabilityReadResponse, to_read


# ============================================================
# Classes
# ============================================================


class LibraryAvailabilityService:
    """One edition's lending state, composed over the two derived library tables.

    The agent API's title detail comes here: the title row and the branches
    holding it are read together, and what no single row holds is counted from
    them - the branches with a copy to lend and the copies that cannot be lent
    now. Nothing here writes: the derive job owns both tables.
    """

    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.title_repository = LibraryTitleRepository(session)
        self.holding_repository = LibraryHoldingRepository(session)

    async def get_title_availability(
        self, library_title_id: UUID
    ) -> LibraryTitleAvailabilityReadResponse:
        """The title, its branches (lendable first) and the two counts read off them."""
        title = await self.title_repository.get(library_title_id)
        if title is None:
            raise NotFoundError(library_title_id)
        holdings = await self.holding_repository.list_by_isbn(title.isbn)
        return LibraryTitleAvailabilityReadResponse(
            **to_read(title).model_dump(),
            available_branch_count=sum(1 for row in holdings if row.available_count > 0),
            unavailable_count=max(title.copy_count - title.available_count, 0),
            holdings=[LibraryHoldingReadResponse.model_validate(row) for row in holdings],
        )
