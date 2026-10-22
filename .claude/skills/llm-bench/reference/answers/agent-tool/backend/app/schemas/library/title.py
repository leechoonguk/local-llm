# ============================================================
# Imports
# ============================================================

from __future__ import annotations

from collections.abc import Sequence
from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict

from app.engine.query import FACETS, Entity
from app.models.library.title import LibraryTitle
from app.schemas.library.holding import LibraryHoldingReadResponse


# ============================================================
# Constants
# ============================================================

#: The query contract of `library_title` (rule://backend-agent): one catalogued
#: edition per row, with what the union holds of it and its newest loan month.
#: The subject class and the language are the table's own vocabularies; the
#: year is a list of years; every count is a range, a sort key and a measure.
ENTITY = Entity(
    name="title",
    model=LibraryTitle,
    exact={
        "subject_code": FACETS,
        "language_code": FACETS,
    },
    groups=(
        "subject_code",
        "language_code",
        "published_year",
        "publisher",
        "author",
    ),
    key=("isbn",),
    default_order=(("isbn", "asc"),),
)


# ============================================================
# Classes
# ============================================================


class LibraryTitleBase(BaseModel):
    """One catalogued edition as the derived table holds it.

    Read-only over HTTP: the table is rebuilt whole by the derive job every
    night (rule://backend-ledger), so there is no Create or Update request.
    """

    model_config = ConfigDict(extra="forbid")

    isbn: str
    title: str | None = None
    author: str | None = None
    publisher: str | None = None
    published_year: str | None = None
    subject_code: str | None = None
    language_code: str | None = None
    branch_count: int
    copy_count: int
    available_count: int
    latest_period: str | None = None
    latest_loan_count: int | None = None
    latest_reservation_count: int | None = None


class LibraryTitleReadResponse(LibraryTitleBase):
    model_config = ConfigDict(from_attributes=True, extra="forbid")

    id: UUID
    created_by: str | None = None
    updated_by: str | None = None
    created_at: datetime
    updated_at: datetime
    version: int


class LibraryTitleDetailReadResponse(LibraryTitleReadResponse):
    """The title with the other editions its author wrote.

    `same_author` matches the author string whole, as the catalogue wrote it -
    a candidate list, never a claim about one person.
    """

    same_author: list[LibraryTitleReadResponse]


class LibraryTitleAvailabilityReadResponse(LibraryTitleReadResponse):
    """One edition's lending state in one object - the agent's `detail` read of a title.

    The title row with every branch holding it (`holdings`, the branches with a
    copy to lend first) and what neither row holds: how many branches can lend
    it now (`available_branch_count`) and how many copies cannot be lent now
    (`unavailable_count`, the copies less the lendable, never below zero).
    """

    available_branch_count: int
    unavailable_count: int
    holdings: list[LibraryHoldingReadResponse]


class LibraryTitleFilter(BaseModel):
    """What a list may be narrowed by - the query parameters, as one object.

    Free text (title, author, publisher, ISBN) matches a fragment; the subject
    class and the language are picked from `LibraryTitleFacets` and matched
    whole.
    """

    model_config = ConfigDict(extra="forbid")

    title: str | None = None
    author: str | None = None
    publisher: str | None = None
    isbn: str | None = None
    subject_code: str | None = None
    language_code: str | None = None


class LibraryTitleQueryFilter(ENTITY.filter_model("LibraryTitleQueryFilterBase")):
    """What the agent's title read may be narrowed by - every column by its role, plus `where`."""


class LibraryTitleRankFilter(ENTITY.rank_model("LibraryTitleRankBase", LibraryTitleQueryFilter)):
    """A title narrowing, and what its rows are counted by."""


class LibraryTitleQueryFacets(BaseModel):
    """The values each select of the agent's title read offers - the facet columns and the years.

    Wider than the screen's `LibraryTitleFacets`: the agent picks a publication
    year from the rows too, so its year list has a source.
    """

    model_config = ConfigDict(extra="forbid")

    subject_code: list[str]
    language_code: list[str]
    published_year: list[str]


class LibraryTitleFacets(BaseModel):
    """The closed vocabularies the selects offer - the table's own values, read now."""

    model_config = ConfigDict(extra="forbid")

    subject_code: list[str]
    language_code: list[str]


# ============================================================
# Functions
# ============================================================


def to_read(title: object) -> LibraryTitleReadResponse:
    return LibraryTitleReadResponse.model_validate(title)


def to_read_list(titles: Sequence[object]) -> list[LibraryTitleReadResponse]:
    return [to_read(title) for title in titles]
