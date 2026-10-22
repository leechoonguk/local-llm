# ============================================================
# Imports
# ============================================================

# No `from __future__ import annotations` here, on purpose: FastAPI reads a
# query-parameter model (`filters: <Entity>QueryDep`) off the evaluated
# annotation, and under postponed evaluation it took the model for one scalar
# parameter named `filters` - every entity read answered 422.

from typing import Any
from uuid import UUID

from fastapi import APIRouter
from pydantic import BaseModel

from app.agent.reads.tool import TOOL_PAGE_DEFAULT
from app.dependencies.auth import CurrentUserDep
from app.dependencies.entity import EDGE_READS, ENTITY_READS
from app.dependencies.query import (
    AgentLimitQuery,
    LibraryHoldingQueryDep,
    LibraryHoldingRankQueryDep,
    LibraryHoldingSortQuery,
    LibraryTitleQueryDep,
    LibraryTitleQuerySortQuery,
    LibraryTitleRankQueryDep,
    LibraryTitleShortageQueryDep,
    LibraryTitleShortageRankQueryDep,
    LibraryTitleShortageSortQuery,
    OffsetQuery,
    OrderQuery,
    RankSortQuery,
)
from app.dependencies.services import (
    LibraryHoldingServiceDep,
    LibraryRelationServiceDep,
    LibraryTitleServiceDep,
    LibraryTitleShortageServiceDep,
)
from app.engine.query import (
    YEARS_MAX,
    EntityReads,
    RankPage,
    believable_span,
    spread_year,
    today_kst,
)
from app.engine.relations import Edge
from app.schemas.library.holding import LibraryHoldingFacets, LibraryHoldingReadResponse
from app.schemas.library.title import LibraryTitleQueryFacets, LibraryTitleReadResponse
from app.schemas.library.title_shortage import (
    LibraryTitleShortageFacets,
    LibraryTitleShortageReadResponse,
)
from app.schemas.page import Page


# ============================================================
# Router
# ============================================================

# The agent API (rule://backend-agent, Tools Are The Agent API): what the chat's
# tools call, over the app's own ASGI with the turn's bearer. Per query entity
# its list, facets and rank routes; per declared edge between two entities the
# related rows. Written out handler by handler - the harness reads
# `@router.get(` as text - each a line calling the entity's reads by their slot
# (`dependencies/entity.py`). The screen's `/library/*` routes stay the
# screen's: this API pages by the tool's own default and lets an export read
# its window whole (`AgentLimitQuery`).
router = APIRouter(
    prefix="/agent/library",
    tags=["agent-library"],
    responses={404: {"description": "Not found"}},
)


@router.get("/title/")
async def agent_list_title(
    library_title_service: LibraryTitleServiceDep,
    current_user: CurrentUserDep,
    filters: LibraryTitleQueryDep,
    offset: OffsetQuery = 0,
    limit: AgentLimitQuery = TOOL_PAGE_DEFAULT,
    sort: LibraryTitleQuerySortQuery = None,
    order: OrderQuery = "asc",
) -> Page[LibraryTitleReadResponse]:
    return await _page(
        ENTITY_READS["title"],
        library_title_service,
        filters,
        offset,
        limit,
        sort,
        order,
    )


@router.get("/title/facets")
async def agent_list_title_facets(
    library_title_service: LibraryTitleServiceDep,
    current_user: CurrentUserDep,
) -> LibraryTitleQueryFacets:
    return await library_title_service.list_title_query_facets()


@router.get("/title/rank")
async def agent_rank_title(
    library_title_service: LibraryTitleServiceDep,
    current_user: CurrentUserDep,
    filters: LibraryTitleRankQueryDep,
    offset: OffsetQuery = 0,
    limit: AgentLimitQuery = TOOL_PAGE_DEFAULT,
    sort: RankSortQuery = None,
    order: OrderQuery = "asc",
) -> RankPage:
    return await _rank(
        ENTITY_READS["title"],
        library_title_service,
        filters,
        offset,
        limit,
        sort,
        order,
    )


@router.get("/title/{library_title_id}/holdings")
async def agent_list_title_holdings(
    library_title_id: UUID,
    library_relation_service: LibraryRelationServiceDep,
    current_user: CurrentUserDep,
    filters: LibraryHoldingQueryDep,
    offset: OffsetQuery = 0,
    limit: AgentLimitQuery = TOOL_PAGE_DEFAULT,
    sort: LibraryHoldingSortQuery = None,
    order: OrderQuery = "asc",
) -> Page[LibraryHoldingReadResponse]:
    return await _related(
        library_relation_service,
        EDGE_READS["title", "holdings"],
        library_title_id,
        filters,
        offset,
        limit,
        sort,
        order,
    )


@router.get("/holding/")
async def agent_list_holding(
    library_holding_service: LibraryHoldingServiceDep,
    current_user: CurrentUserDep,
    filters: LibraryHoldingQueryDep,
    offset: OffsetQuery = 0,
    limit: AgentLimitQuery = TOOL_PAGE_DEFAULT,
    sort: LibraryHoldingSortQuery = None,
    order: OrderQuery = "asc",
) -> Page[LibraryHoldingReadResponse]:
    return await _page(
        ENTITY_READS["holding"],
        library_holding_service,
        filters,
        offset,
        limit,
        sort,
        order,
    )


@router.get("/holding/facets")
async def agent_list_holding_facets(
    library_holding_service: LibraryHoldingServiceDep,
    current_user: CurrentUserDep,
) -> LibraryHoldingFacets:
    return await library_holding_service.list_holding_facets()


@router.get("/holding/rank")
async def agent_rank_holding(
    library_holding_service: LibraryHoldingServiceDep,
    current_user: CurrentUserDep,
    filters: LibraryHoldingRankQueryDep,
    offset: OffsetQuery = 0,
    limit: AgentLimitQuery = TOOL_PAGE_DEFAULT,
    sort: RankSortQuery = None,
    order: OrderQuery = "asc",
) -> RankPage:
    return await _rank(
        ENTITY_READS["holding"],
        library_holding_service,
        filters,
        offset,
        limit,
        sort,
        order,
    )


@router.get("/title-shortage/")
async def agent_list_title_shortage(
    library_title_shortage_service: LibraryTitleShortageServiceDep,
    current_user: CurrentUserDep,
    filters: LibraryTitleShortageQueryDep,
    offset: OffsetQuery = 0,
    limit: AgentLimitQuery = TOOL_PAGE_DEFAULT,
    sort: LibraryTitleShortageSortQuery = None,
    order: OrderQuery = "asc",
) -> Page[LibraryTitleShortageReadResponse]:
    return await _page(
        ENTITY_READS["title_shortage"],
        library_title_shortage_service,
        filters,
        offset,
        limit,
        sort,
        order,
    )


@router.get("/title-shortage/facets")
async def agent_list_title_shortage_facets(
    library_title_shortage_service: LibraryTitleShortageServiceDep,
    current_user: CurrentUserDep,
) -> LibraryTitleShortageFacets:
    return await library_title_shortage_service.list_title_shortage_facets()


@router.get("/title-shortage/rank")
async def agent_rank_title_shortage(
    library_title_shortage_service: LibraryTitleShortageServiceDep,
    current_user: CurrentUserDep,
    filters: LibraryTitleShortageRankQueryDep,
    offset: OffsetQuery = 0,
    limit: AgentLimitQuery = TOOL_PAGE_DEFAULT,
    sort: RankSortQuery = None,
    order: OrderQuery = "asc",
) -> RankPage:
    return await _rank(
        ENTITY_READS["title_shortage"],
        library_title_shortage_service,
        filters,
        offset,
        limit,
        sort,
        order,
    )


# ============================================================
# Functions
# ============================================================


async def _page(
    reads: EntityReads,
    entity_service: Any,
    filters: BaseModel,
    offset: int,
    limit: int,
    sort: str | None,
    order: str,
) -> Page[Any]:
    """One page of the entity's rows and their total, each row as its read model."""
    rows = await reads.list(entity_service, offset, limit, filters, sort, order)
    return Page(
        items=[reads.row_model.model_validate(row) for row in rows],
        total=await reads.count(entity_service, filters),
    )


async def _rank(
    reads: EntityReads,
    entity_service: Any,
    filters: BaseModel,
    offset: int,
    limit: int,
    sort: str | None,
    order: str,
) -> RankPage:
    """One page of the ranking, the rows it folded, and the years it spanned unsaid.

    A ranking grouped by anything but its year, with no year condition, folds
    every year its rows hold: the first and last are read beside the page so
    the reader is told the span a total runs over (`spread_year`) - the first
    and last a reader can believe, a typo's `0000` or `2103` left out.
    """
    years: list[str] | None = None
    year = spread_year(filters)
    if year is not None:
        spread = filters.model_copy(update={"group_by": year})
        series = await reads.list_groups(entity_service, 0, YEARS_MAX, spread, "key", "asc")
        years = believable_span([row.key for row in series], today_kst())
    return RankPage(
        items=await reads.list_groups(entity_service, offset, limit, filters, sort, order),
        total=await reads.count_groups(entity_service, filters),
        row_total=await reads.count(entity_service, filters),
        years=years,
    )


async def _related(
    relation: Any,
    read: tuple[Edge, EntityReads],
    source_id: UUID,
    filters: BaseModel,
    offset: int,
    limit: int,
    sort: str | None,
    order: str,
) -> Page[Any]:
    """The rows the edge reaches from the source row, narrowed and paged as the target's list."""
    edge, target = read
    rows = await relation.list_related(source_id, edge, filters, offset, limit, sort, order)
    return Page(
        items=[target.row_model.model_validate(row) for row in rows],
        total=await relation.count_related(source_id, edge, filters),
    )
