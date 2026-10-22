# ============================================================
# Imports
# ============================================================

from __future__ import annotations

from collections.abc import Sequence

from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.engine.query import Query, RankRow
from app.models.library.holding import LibraryHolding
from app.schemas.library.holding import ENTITY


# ============================================================
# Constants
# ============================================================

#: The entity compiled over this table: every column bound by name.
QUERY = Query(ENTITY, base=lambda: select(LibraryHolding))


# ============================================================
# Classes
# ============================================================


class LibraryHoldingRepository:
    """Reads over the derived holding table. Nothing here writes: the derive job does."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def list(
        self,
        offset: int = 0,
        limit: int = 100,
        filters: BaseModel | None = None,
        sort: str | None = None,
        order: str = "asc",
    ) -> Sequence[LibraryHolding]:
        return await QUERY.list(self.session, filters, offset, limit, sort, order)

    async def count(self, filters: BaseModel | None = None) -> int:
        return await QUERY.count(self.session, filters)

    async def list_groups(
        self,
        filters: BaseModel,
        offset: int = 0,
        limit: int = 100,
        sort: str | None = None,
        order: str = "asc",
    ) -> list[RankRow]:
        return await QUERY.rank(self.session, filters, offset, limit, sort, order)

    async def count_groups(self, filters: BaseModel) -> int:
        return await QUERY.count_groups(self.session, filters)

    async def facets(self) -> dict[str, list[str]]:
        return await QUERY.facets(self.session)

    async def list_by_isbn(self, isbn: str) -> Sequence[LibraryHolding]:
        """Every branch's row of one edition - the branches with copies to lend first."""
        result = await self.session.execute(
            select(LibraryHolding)
            .where(LibraryHolding.isbn == isbn)
            .order_by(LibraryHolding.available_count.desc(), LibraryHolding.branch_code)
        )
        return result.scalars().all()
