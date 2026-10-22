# ============================================================
# Imports
# ============================================================

from __future__ import annotations

from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict

from app.engine.query import FACETS, Entity
from app.models.library.title_shortage import LibraryTitleShortage


# ============================================================
# Constants
# ============================================================

#: The query contract of `library_title_shortage` (rule://backend-agent): one
#: catalogued edition asked for in the latest month and held nowhere per row.
#: An ISBN is matched whole - a fragment of one is a prefix of others - and its
#: values are the title entity's; the month is picked from the table's own.
ENTITY = Entity(
    name="title_shortage",
    model=LibraryTitleShortage,
    exact={
        "isbn": "library_title.isbn",
        "period": FACETS,
    },
    groups=(
        "period",
        "author",
    ),
    key=("isbn",),
    default_order=(("isbn", "asc"),),
)


# ============================================================
# Classes
# ============================================================


class LibraryTitleShortageReadResponse(BaseModel):
    """One unheld edition asked for in the latest month, as the derived table holds it.

    Read-only over HTTP: the table is rebuilt whole by the derive job every
    night (rule://backend-ledger), so there is no Create or Update request.
    """

    model_config = ConfigDict(from_attributes=True, extra="forbid")

    id: UUID
    isbn: str
    title: str | None = None
    author: str | None = None
    period: str
    loan_count: int
    reservation_count: int
    created_by: str | None = None
    updated_by: str | None = None
    created_at: datetime
    updated_at: datetime
    version: int


class LibraryTitleShortageQueryFilter(
    ENTITY.filter_model("LibraryTitleShortageQueryFilterBase")
):
    """What the agent's shortage read may be narrowed by - each column by its role, plus `where`."""


class LibraryTitleShortageRankFilter(
    ENTITY.rank_model("LibraryTitleShortageRankBase", LibraryTitleShortageQueryFilter)
):
    """A shortage narrowing, and what its rows are counted by."""


class LibraryTitleShortageFacets(BaseModel):
    """The values each select of the shortage read offers - the table's own, read now."""

    model_config = ConfigDict(extra="forbid")

    period: list[str]
