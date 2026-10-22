# ============================================================
# Imports
# ============================================================

from __future__ import annotations

from collections.abc import Sequence
from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict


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
