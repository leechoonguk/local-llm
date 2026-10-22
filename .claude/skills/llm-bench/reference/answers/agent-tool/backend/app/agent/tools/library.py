# ============================================================
# Imports
# ============================================================

from __future__ import annotations

from app.agent.reads.tool import Tool, ValueSource
from app.dependencies.query import (
    LibraryHoldingSortQuery,
    LibraryTitleQuerySortQuery,
    RankSortQuery,
)
from app.engine.query import RankRow
from app.schemas.library.holding import (
    LibraryHoldingFacets,
    LibraryHoldingQueryFilter,
    LibraryHoldingRankFilter,
    LibraryHoldingReadResponse,
)
from app.schemas.library.title import (
    LibraryTitleAvailabilityReadResponse,
    LibraryTitleQueryFacets,
    LibraryTitleQueryFilter,
    LibraryTitleRankFilter,
    LibraryTitleReadResponse,
)


# ============================================================
# Constants
# ============================================================

# The row a path parameter names is one a search answered - an id is never
# guessed. One per entity an edge leaves from: an edge tool's path names it.
TITLE_ID = ValueSource("library_title_id", "library_search_titles", "id")

# An ISBN is matched whole on a holding: its values are the catalogue's.
ISBN = ValueSource("isbn", "library_search_titles", "isbn")

TITLE_FACETS = tuple(
    ValueSource(field, "library_list_title_facets", field)
    for field in LibraryTitleQueryFacets.model_fields
)
HOLDING_FACETS = tuple(
    ValueSource(field, "library_list_holding_facets", field)
    for field in LibraryHoldingFacets.model_fields
)

TITLE_SUMMARY = ("id", "isbn", "title", "author", "branch_count")
HOLDING_SUMMARY = ("id", "isbn", "branch_name", "title", "available_count")

#: Every tool the agent may call over the library's agent API - each the view of
#: one GET route of `routers/agent_library.py` (rule://backend-agent).
TOOLS: tuple[Tool, ...] = (
    # --- search: rows a screen lists, bound into /state -------------------
    Tool(
        name="library_search_titles",
        purpose=(
            "도서관 연합 서지 - 판(ISBN) 하나가 한 행, 서명·저자·출판사·발행연도·주제 분류·언어와 "
            "연합이 소장한 지점 수·사본 수·대출 가능 사본 수, 가장 최근 달의 대출·예약 수와 함께."
        ),
        kind="search",
        endpoint="GET /agent/library/title/",
        filter_model=LibraryTitleQueryFilter,
        item_model=LibraryTitleReadResponse,
        summary_fields=TITLE_SUMMARY,
        sort_query=LibraryTitleQuerySortQuery,
        sources=TITLE_FACETS,
    ),
    Tool(
        name="library_search_holdings",
        purpose=(
            "지점별 소장 - (ISBN, 지점) 한 쌍이 한 행, 지점명·청구기호·서명과 "
            "그 지점의 사본 수·대출 가능 사본 수."
        ),
        kind="search",
        endpoint="GET /agent/library/holding/",
        filter_model=LibraryHoldingQueryFilter,
        item_model=LibraryHoldingReadResponse,
        summary_fields=HOLDING_SUMMARY,
        sort_query=LibraryHoldingSortQuery,
        sources=(*HOLDING_FACETS, ISBN),
    ),
    Tool(
        name="library_list_title_holdings",
        purpose="한 서지의 소장 지점 - 그 판을 가진 지점마다 한 행.",
        kind="search",
        endpoint="GET /agent/library/title/{library_title_id}/holdings",
        filter_model=LibraryHoldingQueryFilter,
        item_model=LibraryHoldingReadResponse,
        summary_fields=HOLDING_SUMMARY,
        sort_query=LibraryHoldingSortQuery,
        sources=(TITLE_ID, *HOLDING_FACETS, ISBN),
    ),
    # --- rank: a ranking's groups, bound into /state --------------------
    Tool(
        name="library_rank_titles",
        purpose="주제 분류별·언어별·발행연도별·출판사별·저자별 서지 수와 집계.",
        kind="rank",
        endpoint="GET /agent/library/title/rank",
        filter_model=LibraryTitleRankFilter,
        item_model=RankRow,
        sort_query=RankSortQuery,
        sources=TITLE_FACETS,
    ),
    Tool(
        name="library_rank_holdings",
        purpose="지점별 소장 행 수와 사본 수 집계.",
        kind="rank",
        endpoint="GET /agent/library/holding/rank",
        filter_model=LibraryHoldingRankFilter,
        item_model=RankRow,
        sort_query=RankSortQuery,
        sources=(*HOLDING_FACETS, ISBN),
    ),
    # --- lookup: an exact filter's values, handed to the model ----------
    Tool(
        name="library_list_title_facets",
        purpose="서지 목록의 선택지 - 주제 분류 코드·언어 코드·발행연도.",
        kind="lookup",
        endpoint="GET /agent/library/title/facets",
        item_model=LibraryTitleQueryFacets,
        paged=False,
    ),
    Tool(
        name="library_list_holding_facets",
        purpose="소장 목록의 선택지 - 지점 코드·지점명.",
        kind="lookup",
        endpoint="GET /agent/library/holding/facets",
        item_model=LibraryHoldingFacets,
        paged=False,
    ),
    # --- detail: one object no row holds, handed to the model -----------
    Tool(
        name="library_get_title",
        purpose=(
            "한 서지의 대출 가능 현황 - 서지 한 행에 그 판을 가진 지점 전부"
            "(대출 가능한 지점 먼저)와 지금 빌려줄 수 있는 지점 수·지금 대출할 수 없는 "
            "사본 수를 한 객체로."
        ),
        kind="detail",
        endpoint="GET /agent/library/title/{library_title_id}",
        item_model=LibraryTitleAvailabilityReadResponse,
        paged=False,
        sources=(TITLE_ID,),
    ),
)
