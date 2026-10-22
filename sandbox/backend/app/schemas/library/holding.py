# ============================================================
# Imports
# ============================================================

from __future__ import annotations

from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict

from app.engine.query import FACETS, Entity
from app.models.library.holding import LibraryHolding


# ============================================================
# Constants
# ============================================================

#: The query contract of `library_holding` (rule://backend-agent): one branch's
#: copies of one edition per row. The branch is picked from the table's own
#: names; an ISBN is matched whole - a fragment of one is a prefix of others -
#: and its values are the title entity's.
ENTITY = Entity(
    name="holding",
    model=LibraryHolding,
    exact={
        "isbn": "library_title.isbn",
        "branch_code": FACETS,
        "branch_name": FACETS,
    },
    groups=(
        "branch_code",
        "branch_name",
        # An edition's own key: a ranking by it opens each group as its title.
        "isbn",
    ),
    key=("isbn", "branch_code"),
    default_order=(("isbn", "asc"), ("branch_code", "asc")),
)


# ============================================================
# Classes
# ============================================================


class LibraryHoldingReadResponse(BaseModel):
    """One branch's copies of one edition, as the derived table holds it.

    Read-only over HTTP: the table is rebuilt whole by the derive job every
    night (rule://backend-ledger), so there is no Create or Update request.
    """

    model_config = ConfigDict(from_attributes=True, extra="forbid")

    id: UUID
    isbn: str
    branch_code: str
    branch_name: str | None = None
    call_number: str | None = None
    title: str | None = None
    copy_count: int
    available_count: int
    created_by: str | None = None
    updated_by: str | None = None
    created_at: datetime
    updated_at: datetime
    version: int


class LibraryHoldingQueryFilter(ENTITY.filter_model("LibraryHoldingQueryFilterBase")):
    """What the agent's holding read may be narrowed by - every column by its role, plus `where`."""


class LibraryHoldingRankFilter(
    ENTITY.rank_model("LibraryHoldingRankBase", LibraryHoldingQueryFilter)
):
    """A holding narrowing, and what its rows are counted by."""


class LibraryHoldingFacets(BaseModel):
    """The values each select of the holding read offers - the table's own, read now."""

    model_config = ConfigDict(extra="forbid")

    branch_code: list[str]
    branch_name: list[str]
