# ============================================================
# Imports
# ============================================================

from __future__ import annotations

from collections.abc import Sequence

from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.engine.query import Query, RankRow
from app.models.library.title_shortage import LibraryTitleShortage
from app.schemas.library.title_shortage import ENTITY


# ============================================================
# Constants
# ============================================================

#: The entity compiled over this table: every column bound by name.
QUERY = Query(ENTITY, base=lambda: select(LibraryTitleShortage))


# ============================================================
# Classes
# ============================================================


class LibraryTitleShortageRepository:
    """Reads over the derived shortage table. Nothing here writes: the derive job does."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def list(
        self,
        offset: int = 0,
        limit: int = 100,
        filters: BaseModel | None = None,
        sort: str | None = None,
        order: str = "asc",
    ) -> Sequence[LibraryTitleShortage]:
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
