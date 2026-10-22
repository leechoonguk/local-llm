# ============================================================
# Imports
# ============================================================

from __future__ import annotations

from uuid import UUID

from fastapi import APIRouter

from app.core.settings import settings
from app.dependencies.auth import CurrentUserDep
from app.dependencies.query import (
    ExactFilterQuery,
    LibraryTitleSortQuery,
    LimitQuery,
    OffsetQuery,
    OrderQuery,
    TextFilterQuery,
)
from app.dependencies.services import LibraryTitleServiceDep
from app.schemas.library import title as title_schema
from app.schemas.library.title import (
    LibraryTitleDetailReadResponse,
    LibraryTitleFacets,
    LibraryTitleFilter,
    LibraryTitleReadResponse,
)
from app.schemas.page import Page


# ============================================================
# Router
# ============================================================

# Read-only, on purpose. Every `library_*` table the API serves is derived - the
# derive job rebuilds it whole off the ledgers every night (rule://backend-ledger)
# - so a row written by hand here would be gone by morning. There is no POST,
# PATCH or DELETE, and `check-backend-domain` refuses one on a derived table
# rather than requiring it. The ledgers themselves have no route at all.
router = APIRouter(
    prefix="/library",
    tags=["library"],
    responses={404: {"description": "Not found"}},
)


@router.get("/title/")
async def list_titles(
    library_title_service: LibraryTitleServiceDep,
    current_user: CurrentUserDep,
    offset: OffsetQuery = 0,
    limit: LimitQuery = settings.items_per_user,
    title: TextFilterQuery = None,
    author: TextFilterQuery = None,
    publisher: TextFilterQuery = None,
    isbn: TextFilterQuery = None,
    subject_code: ExactFilterQuery = None,
    language_code: ExactFilterQuery = None,
    sort: LibraryTitleSortQuery = None,
    order: OrderQuery = "asc",
) -> Page[LibraryTitleReadResponse]:
    filters = LibraryTitleFilter(
        title=title,
        author=author,
        publisher=publisher,
        isbn=isbn,
        subject_code=subject_code,
        language_code=language_code,
    )
    return Page(
        items=title_schema.to_read_list(
            await library_title_service.list_titles(offset, limit, filters, sort, order)
        ),
        total=await library_title_service.count_titles(filters),
    )


@router.get("/title/facets")
async def list_title_facets(
    library_title_service: LibraryTitleServiceDep, current_user: CurrentUserDep
) -> LibraryTitleFacets:
    """The values the subject and language selects offer - the table's own, read now."""
    return await library_title_service.list_title_facets()


@router.get("/title/{library_title_id}")
async def get_title(
    library_title_id: UUID,
    library_title_service: LibraryTitleServiceDep,
    current_user: CurrentUserDep,
) -> LibraryTitleDetailReadResponse:
    """The title with the other editions under its author - candidates, never one person."""
    title = await library_title_service.get_title(library_title_id)
    return LibraryTitleDetailReadResponse(
        **title_schema.to_read(title).model_dump(),
        same_author=title_schema.to_read_list(await library_title_service.list_same_author(title)),
    )
