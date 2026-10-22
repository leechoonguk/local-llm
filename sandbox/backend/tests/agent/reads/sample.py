"""Tools over the engine's sample schema, and the domain that adds them to the library's.

The library's entities hold a few roles; the catalog places a condition by
every role there is. These tools serve the sample schema (`tests/engine/sample.py`)
under the library's agent API prefix, and `sample_domain` hands the catalog a
domain that declares them beside the library's own.
"""

from __future__ import annotations

import dataclasses
from typing import Annotated, Any
from uuid import UUID

import pytest
from fastapi import Query
from pydantic import BaseModel, ConfigDict

from app.agent.domain import Domain
from app.agent.reads.tool import Tool, ValueSource
from app.agent.registry import DOMAIN
from app.core.exceptions import AgentApiError
from app.engine.query import RankRow, rank_sort_literal
from app.engine.relations import edges_of
from tests.engine.sample import PARENT, PARENT_QUERY, ROW, ROW_QUERY, SampleParent


RowFilter = ROW.filter_model("SampleRowFilter")
RowRank = ROW.rank_model("SampleRowRank", RowFilter)
RowFacets = ROW.facets_model("SampleRowFacets")
ParentFilter = PARENT.filter_model("SampleParentFilter")
ParentRank = PARENT.rank_model("SampleParentRank", ParentFilter)
ParentFacets = PARENT.facets_model("SampleParentFacets")


class SampleRowRead(BaseModel):
    """One sample row as a page answers it."""

    model_config = ConfigDict(from_attributes=True, extra="forbid")

    id: UUID
    code: str
    name: str | None = None
    kind: str | None = None
    category: str | None = None
    amount: float | None = None
    recorded_date: str | None = None


class SampleParentRead(BaseModel):
    """One sample parent as a page answers it."""

    model_config = ConfigDict(from_attributes=True, extra="forbid")

    id: UUID
    code: str
    name: str | None = None


RowSort = Annotated[ROW.sort_literal() | None, Query()]
ParentSort = Annotated[PARENT.sort_literal() | None, Query()]
RankSort = Annotated[rank_sort_literal() | None, Query()]

CATEGORY = ValueSource("category", "library_list_row_facets", "category")
PARENT_CODE = ValueSource("parent_code", "library_search_parents", "code")
PARENT_ID = ValueSource("library_parent_id", "library_search_parents", "id")

SAMPLE_TOOLS: tuple[Tool, ...] = (
    Tool(
        name="library_search_rows",
        purpose="표본 행 - 모든 역할의 열을 가진 행.",
        kind="search",
        endpoint="GET /agent/library/row/",
        filter_model=RowFilter,
        item_model=SampleRowRead,
        summary_fields=("id", "code", "name"),
        sort_query=RowSort,
        sources=(CATEGORY, PARENT_CODE),
        notes=("일부 행은 수량이 비어 있다.",),
    ),
    Tool(
        name="library_rank_rows",
        purpose="분류별 표본 행 수.",
        kind="rank",
        endpoint="GET /agent/library/row/rank",
        filter_model=RowRank,
        item_model=RankRow,
        sort_query=RankSort,
        sources=(CATEGORY, PARENT_CODE),
        notes=("순위는 표본이다.",),
    ),
    Tool(
        name="library_list_row_facets",
        purpose="표본 행의 선택지.",
        kind="lookup",
        endpoint="GET /agent/library/row/facets",
        item_model=RowFacets,
        paged=False,
    ),
    Tool(
        name="library_search_parents",
        purpose="표본 부모 - 행이 매달린 행.",
        kind="search",
        endpoint="GET /agent/library/parent/",
        filter_model=ParentFilter,
        item_model=SampleParentRead,
        summary_fields=("id", "code"),
        sort_query=ParentSort,
    ),
    Tool(
        name="library_rank_parents",
        purpose="이름별 표본 부모 수.",
        kind="rank",
        endpoint="GET /agent/library/parent/rank",
        filter_model=ParentRank,
        item_model=RankRow,
        sort_query=RankSort,
    ),
    Tool(
        name="library_list_parent_rows",
        purpose="한 부모의 행.",
        kind="search",
        endpoint="GET /agent/library/parent/{library_parent_id}/rows",
        filter_model=RowFilter,
        item_model=SampleRowRead,
        summary_fields=("id", "code", "name"),
        sort_query=RowSort,
        sources=(PARENT_ID, CATEGORY, PARENT_CODE),
    ),
    Tool(
        name="library_find_parents",
        purpose="표본 부모 찾기 - 다음 조건에 넣을 부모 코드.",
        kind="lookup",
        endpoint="GET /agent/library/parent/find",
        filter_model=ParentFilter,
        item_model=SampleParentRead,
        sort_query=ParentSort,
    ),
    Tool(
        name="library_list_parent_detail",
        purpose="한 부모의 상세.",
        kind="detail",
        endpoint="GET /agent/library/parent/{library_parent_id}/detail",
        item_model=SampleParentRead,
        paged=False,
        sources=(PARENT_ID,),
    ),
)

ROWS_EDGE = next(edge for edge in edges_of(SampleParent) if edge.name == "rows")

#: The library's domain with the sample entities, their edge and their tools beside its own.
SAMPLE_DOMAIN: Domain = dataclasses.replace(
    DOMAIN,
    entities=(*DOMAIN.entities, ROW, PARENT),
    edges=(*DOMAIN.edges, (PARENT, ROWS_EDGE, ROW)),
    tools=(*DOMAIN.tools, *SAMPLE_TOOLS),
)


def sample_domain(monkeypatch: pytest.MonkeyPatch, *modules: object) -> Domain:
    """Hand each module the sample domain in place of the registry's."""
    for module in modules:
        monkeypatch.setattr(module, "DOMAIN", SAMPLE_DOMAIN)
    return SAMPLE_DOMAIN


class SampleApi:
    """The agent API for the sample routes, read straight off the engine; the rest is the app's.

    The sample schema has no router: its tools' routes are answered here, as a
    route would answer them - a page, a ranking, facets, an edge's rows and one
    row - over the sample tables, and every other path goes to the real API.
    """

    def __init__(self, sessions: Any, real: Any) -> None:
        """Answer the sample's routes over `sessions`; hand every other path to `real`."""
        self.sessions = sessions
        self.real = real

    async def get(self, token: str, path: str, params: dict[str, Any]) -> Any:
        """What the route `path` would answer, as the agent API's JSON."""
        if not path.startswith(("/agent/library/row/", "/agent/library/parent/")):
            return await self.real.get(token, path, params)
        asked = dict(params)
        paging = {
            key: asked.pop(key) for key in ("limit", "offset", "sort", "order") if key in asked
        }
        offset, limit = int(paging.get("offset", 0)), int(paging.get("limit", 20))
        sort, order = paging.get("sort"), paging.get("order", "asc")
        parts = path.removeprefix("/agent/library/").strip("/").split("/")
        query = ROW_QUERY if parts[0] == "row" else PARENT_QUERY
        read = SampleRowRead if parts[0] == "row" else SampleParentRead
        listed = RowFilter if parts[0] == "row" else ParentFilter
        ranked = RowRank if parts[0] == "row" else ParentRank
        async with self.sessions() as session:
            if parts[1:] == ["facets"]:
                return await query.facets(session)
            if parts[1:] == ["rank"]:
                filters = ranked.model_validate(asked)
                rows = await query.rank(session, filters, offset, limit, sort, order)
                return {
                    "items": [row.model_dump() for row in rows],
                    "total": await query.count_groups(session, filters),
                    "row_total": await query.count(session, filters),
                    "years": None,
                }
            if len(parts) == 3:
                parent = await session.get(SampleParent, UUID(parts[1]))
                if parent is None:
                    raise AgentApiError(404, {"detail": "Resource not found"})
                if parts[2] == "detail":
                    return SampleParentRead.model_validate(parent).model_dump(mode="json")
                filters = RowFilter.model_validate(asked)
                rows = await ROW_QUERY.list_related(
                    session, parent, ROWS_EDGE, filters, offset, limit, sort, order
                )
                total = await ROW_QUERY.count_related(session, parent, ROWS_EDGE, filters)
            else:
                filters = listed.model_validate(asked)
                rows = await query.list(session, filters, offset, limit, sort, order)
                total = await query.count(session, filters)
            items = [read.model_validate(row).model_dump(mode="json") for row in rows]
            return {"items": items, "total": total}

    async def aclose(self) -> None:
        """Nothing to close: the sessions are the test's."""
