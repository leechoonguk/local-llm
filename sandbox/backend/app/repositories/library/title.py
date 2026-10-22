# ============================================================
# Imports
# ============================================================

from __future__ import annotations

from collections.abc import Sequence
from typing import Any
from uuid import UUID

from pydantic import BaseModel
from sqlalchemy import Select, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.sorting import ordered
from app.engine.query import Query, RankRow
from app.models.library.title import LibraryTitle
from app.schemas.library.title import ENTITY, LibraryTitleFilter


# ============================================================
# Constants
# ============================================================

#: The entity compiled over this table: every column bound by name - what the
#: agent API's page, ranking and facets read (rule://backend-agent).
QUERY = Query(ENTITY, base=lambda: select(LibraryTitle))


# ============================================================
# Classes
# ============================================================


class LibraryTitleRepository:
    """Reads over the derived title table. Nothing here writes: the derive job does."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def get(self, library_title_id: UUID) -> LibraryTitle | None:
        result = await self.session.execute(
            select(LibraryTitle).where(LibraryTitle.id == library_title_id)
        )
        return result.scalar_one_or_none()

    async def list(
        self,
        offset: int = 0,
        limit: int = 100,
        filters: LibraryTitleFilter | None = None,
        sort: str | None = None,
        order: str = "asc",
    ) -> list[LibraryTitle]:
        query = (
            ordered(
                _apply_filters(select(LibraryTitle), filters),
                LibraryTitle,
                sort,
                order,
                LibraryTitle.isbn,
            )
            .offset(offset)
            .limit(limit)
        )
        return list((await self.session.execute(query)).scalars().all())

    async def count(self, filters: LibraryTitleFilter | None = None) -> int:
        query = _apply_filters(select(func.count()).select_from(LibraryTitle), filters)
        return (await self.session.execute(query)).scalar_one()

    async def list_by_author(self, author: str, except_id: UUID) -> list[LibraryTitle]:
        """Every other edition written under the same author string, by ISBN."""
        query = (
            select(LibraryTitle)
            .where(LibraryTitle.author == author, LibraryTitle.id != except_id)
            .order_by(LibraryTitle.isbn)
        )
        return list((await self.session.execute(query)).scalars().all())

    async def list_rows(
        self,
        offset: int = 0,
        limit: int = 100,
        filters: BaseModel | None = None,
        sort: str | None = None,
        order: str = "asc",
    ) -> Sequence[LibraryTitle]:
        """One page under the entity's own narrowing - as the agent API reads it."""
        return await QUERY.list(self.session, filters, offset, limit, sort, order)

    async def count_rows(self, filters: BaseModel | None = None) -> int:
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

    async def distinct_values(self, column: str) -> list[str]:
        """Every value one closed-vocabulary column holds, sorted, NULL left out."""
        attribute = getattr(LibraryTitle, column)
        query = select(attribute).where(attribute.is_not(None)).distinct().order_by(attribute)
        return list((await self.session.execute(query)).scalars().all())


# ============================================================
# Functions
# ============================================================


def _apply_filters(query: Select[Any], filters: LibraryTitleFilter | None) -> Select[Any]:
    """Narrow a title query by each field the caller named.

    One builder for the page and its count, so the two cannot disagree. AND
    across fields. Free text matches a fragment; the subject class and the
    language are picked from a closed list and matched whole.
    """
    if filters is None:
        return query
    for column, value in (
        (LibraryTitle.title, filters.title),
        (LibraryTitle.author, filters.author),
        (LibraryTitle.publisher, filters.publisher),
        (LibraryTitle.isbn, filters.isbn),
    ):
        if value is not None:
            query = query.where(column.ilike(f"%{value}%"))
    for column, value in (
        (LibraryTitle.subject_code, filters.subject_code),
        (LibraryTitle.language_code, filters.language_code),
    ):
        if value is not None:
            query = query.where(column == value)
    return query
