# ============================================================
# Imports
# ============================================================

from __future__ import annotations

from collections.abc import Sequence
from typing import Any
from uuid import UUID

from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import DeclarativeBase

from app.core.exceptions import NotFoundError
from app.engine.query import Query
from app.engine.relations import Edge
from app.repositories.library import holding, title, title_shortage


# ============================================================
# Constants
# ============================================================

#: Every query entity's compiled query, by the model it reads - the far end of
#: an edge is a model, and its rows are read by that table's own query
#: (rule://backend-repository-files: no second select of another table here).
QUERIES: dict[type[DeclarativeBase], Query] = {
    module.QUERY.entity.model: module.QUERY for module in (title, holding, title_shortage)
}


# ============================================================
# Classes
# ============================================================


class LibraryRelationService:
    """Reads along the declared edges between derived tables.

    The agent API's related-rows routes come here: an edge is walked from the
    parent row the path names, and the far end is narrowed, sorted and paged
    by its own entity's query - the same filter the entity's list takes.
    """

    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def list_related(
        self,
        source_id: UUID,
        edge: Edge,
        filters: BaseModel | None,
        offset: int,
        limit: int,
        sort: str | None = None,
        order: str = "asc",
    ) -> Sequence[Any]:
        """One page of the rows `edge` reaches from the source row `source_id` names."""
        parent = await self._parent(edge, source_id)
        return await QUERIES[edge.target].list_related(
            self.session, parent, edge, filters, offset, limit, sort, order
        )

    async def count_related(self, source_id: UUID, edge: Edge, filters: BaseModel | None) -> int:
        parent = await self._parent(edge, source_id)
        return await QUERIES[edge.target].count_related(self.session, parent, edge, filters)

    async def _parent(self, edge: Edge, source_id: UUID) -> DeclarativeBase:
        """The mapped row an edge is walked from - `with_parent` reads its key columns."""
        parent = await self.session.get(edge.source, source_id)
        if parent is None:
            raise NotFoundError(source_id)
        return parent
