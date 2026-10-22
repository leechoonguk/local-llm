"""Tool: the schema a model is given, argument parsing, and a run through the agent API."""

from __future__ import annotations

import json
from typing import Annotated, Any, Literal, Optional
from uuid import uuid4

import pytest
from fastapi import Query
from pydantic import ValidationError, create_model

from app.agent.reads.tool import (
    COLUMN_NAME_SENTENCE,
    LABELLED_OPTIONS_MAX,
    TOOL_PAGE_DEFAULT,
    TOOL_PAGE_MAX,
    Tool,
)
from app.agent.tools.library import TOOLS
from app.core.exceptions import AgentApiError
from app.engine.glossary import LABELS
from app.engine.query import EXPORT_WINDOW, RankPage
from app.schemas.library.title import LibraryTitleReadResponse
from tests.agent.rows import holding_row, seed, title_row
from tests.engine.sample import ROW


def _tool(name: str) -> Tool:
    return next(tool for tool in TOOLS if tool.name == name)


TITLES = _tool("library_search_titles")
HOLDINGS = _tool("library_list_title_holdings")
FACETS = _tool("library_list_title_facets")
RANK = _tool("library_rank_titles")


def test_the_input_schema_is_the_list_filter_plus_a_bounded_limit_and_the_endpoints_sort() -> None:
    """The model is offered the list endpoint's own filter, its sort keys, and a bounded page.

    An edge tool is offered its source row's id beside the far end's filter; a
    lookup pages nothing.
    """
    schema = TITLES.input_schema()
    assert set(schema["properties"]) >= {"title", "author", "subject_code", "limit", "sort"}
    assert schema["properties"]["limit"]["maximum"] == TOOL_PAGE_MAX
    assert "title" in schema["properties"]["sort"]["enum"]
    assert "title" in TITLES.item_fields()
    assert "library_title_id" in HOLDINGS.input_schema()["required"], "the route's path"
    assert "limit" not in FACETS.input_schema()["properties"]


def test_the_schema_tells_the_model_what_each_field_means_how_it_matches_and_where_from() -> None:
    """Generated from the glossary and the declaration, never written per tool.

    A fragment field says so, an exact list names the lookup whose rows fill
    it, and `group_by`/`sort` options carry their glossary labels. A rank
    tool's description states its row's fields.
    """
    properties = RANK.input_schema()["properties"]
    assert properties["author"]["description"] == "저자 - 부분일치"
    assert "library_list_title_facets" in properties["subject_code"]["description"]
    assert "author(저자)" in properties["group_by"]["description"]
    assert "row_count(건수)" in properties["sort"]["description"]
    assert "copy_count(사본 수)" in properties["measure"]["description"]
    assert '"copy_count>=2"' in properties["where"]["description"]
    assert "{key, label, row_count, value}" in RANK.description()
    title_id = HOLDINGS.input_schema()["properties"]["library_title_id"]["description"]
    assert "library_search_titles" in title_id
    # Offered under another call, the source is named as the model makes it.
    aliased = HOLDINGS.input_schema({"library_search_titles": "query_entity(title)"})
    described = aliased["properties"]["library_title_id"]["description"]
    assert "query_entity(title)" in described


def test_a_range_bound_is_named_by_its_column_and_its_end(monkeypatch: pytest.MonkeyPatch) -> None:
    """A date range's ends are its column's label and which end - the regex never reaches."""
    monkeypatch.setitem(LABELS, "recorded_date", "기록일")
    sample = Tool(
        name="sample_search_rows",
        purpose="",
        kind="search",
        endpoint="GET /agent/sample/row/",
        filter_model=ROW.filter_model("SampleToolFilter"),
        item_model=LibraryTitleReadResponse,
    )
    properties = sample.input_schema()["properties"]
    assert properties["recorded_date_from"]["description"].startswith("기록일 ")
    assert '"pattern"' not in json.dumps(properties)
    assert "tagged" in properties and "부분일치" not in properties["tagged"]["description"]


def test_a_wide_option_list_is_offered_in_words_and_still_held_by_parse() -> None:
    """No regex and no enum past `LABELLED_OPTIONS_MAX` reach the provider's function schema.

    Measured on gemini-3.1-flash-lite: a 157-option `sort` enum and a grouped
    `where` pattern each ended a turn with MALFORMED_FUNCTION_CALL and nothing
    said. The values are named in words instead; `parse` holds them to the same
    filter model, so an unknown column is still refused.
    """
    columns = tuple(f"c{n}" for n in range(LABELLED_OPTIONS_MAX + 1))
    options: Any = Literal[columns]  # pyright: ignore[reportInvalidTypeArguments]
    wide = create_model("WideFilter", column=(Optional[options], None))  # noqa: UP045
    sort = Annotated[Optional[options], Query()]  # noqa: UP045
    tool = Tool(
        name="sample_search_wide",
        purpose="",
        kind="search",
        endpoint="GET /agent/sample/wide/",
        filter_model=wide,
        item_model=LibraryTitleReadResponse,
        sort_query=sort,
    )
    properties = tool.input_schema()["properties"]
    assert properties["column"] == {
        "type": "string",
        "description": f"column - {COLUMN_NAME_SENTENCE}",
    }
    for prop in RANK.input_schema()["properties"].values():
        options = prop.get("enum") or prop.get("items", {}).get("enum") or []
        assert len(options) <= LABELLED_OPTIONS_MAX
    assert tool.parse({"column": "c30"})[0].model_dump()["column"] == "c30"
    with pytest.raises(ValidationError):
        tool.parse({"column": "nope"})
    parsed, _ = RANK.parse({"group_by": "subject_code", "measure": "copy_count"})
    assert parsed.model_dump()["measure"] == "copy_count"
    with pytest.raises(ValidationError):
        RANK.parse({"group_by": "subject_code", "measure": "title"})
    with pytest.raises(ValidationError):
        RANK.parse({"group_by": "subject_code", "where": ["copy_count=>1"]})


def test_parse_clamps_the_limit_and_refuses_what_the_endpoint_does_not_read() -> None:
    """A model that asks for 10,000 rows gets a page; an invented filter or sort is refused.

    With no sort named the tool's default applies; a named sort defaults to descending.
    """
    filters, paging = TITLES.parse({"title": "역사", "limit": 10_000})
    assert (filters.model_dump()["title"], paging) == ("역사", {"limit": TOOL_PAGE_MAX})
    assert TITLES.parse({})[1] == {"limit": TOOL_PAGE_DEFAULT}
    assert TITLES.parse({"sort": "title"})[1]["order"] == "desc"
    defaulted = Tool(
        name="library_search_defaulted",
        purpose="",
        kind="search",
        endpoint=TITLES.endpoint,
        filter_model=TITLES.filter_model,
        item_model=LibraryTitleReadResponse,
        sort_query=TITLES.sort_query,
        default_sort=("latest_loan_count", "desc"),
    )
    assert defaulted.parse({})[1] == {
        "limit": TOOL_PAGE_DEFAULT,
        "sort": "latest_loan_count",
        "order": "desc",
    }
    with pytest.raises(ValidationError):
        TITLES.parse({"published_year": ["nonsense"]})
    with pytest.raises(ValidationError):
        TITLES.parse({"sort": "title; drop"})
    with pytest.raises(ValidationError):
        TITLES.parse({"sort": "title", "order": "sideways"})
    assert FACETS.parse({})[1] == {}
    one = TITLES.parse({"subject_code": "911"})[0]
    assert one.model_dump()["subject_code"] == ["911"], "one value is a list of one"


def test_a_page_shows_its_summary_and_the_columns_it_was_sorted_and_compared_by() -> None:
    """A read sorted by a number shows that number beside the summary; a rank row shows whole."""
    asked = {"sort": "latest_loan_count", "where": ["copy_count>=2", "nonsense"]}
    assert TITLES.shown_fields(asked) == (
        *TITLES.summary_fields,
        "latest_loan_count",
        "copy_count",
    )
    assert RANK.shown_fields() == ("key", "label", "row_count", "value")


def test_a_tool_with_no_sort_alias_offers_no_sort() -> None:
    """A list whose endpoint sorts nothing gives the model no `sort` to send."""
    unsorted = Tool(
        name="library_search_unsorted",
        purpose="",
        kind="search",
        endpoint="GET /agent/library/title/",
        filter_model=TITLES.filter_model,
        item_model=LibraryTitleReadResponse,
    )
    assert "sort" not in unsorted.input_schema()["properties"]
    assert unsorted.sort_keys() == []


@pytest.mark.asyncio
async def test_run_reads_one_page_and_its_total_through_the_agent_api(
    factory, agent_api, asker_token
) -> None:
    """The tool answers what the route answers: the same rows, total, order and an edge's rows.

    Each run is one GET on the app's own ASGI with the asker's bearer; an id
    no row has is the route's 404, raised as the API's refusal.
    """
    first, *_ = await seed(
        factory,
        title_row("1", title="한국사", subject_code="911"),
        title_row("2", title="세계사", subject_code="909"),
        title_row("3", title="한국사 연표", subject_code="911"),
        holding_row("1", "B01"),
        holding_row("1", "B02", branch_name="분관"),
    )
    api, token = agent_api, asker_token
    filters, paging = TITLES.parse({"title": "한국사", "limit": 1})
    page = await TITLES.run(api, token, filters, paging)
    filters, paging = TITLES.parse({"title": "한국사", "sort": "isbn"})
    newest = await TITLES.run(api, token, filters, paging)
    held = await HOLDINGS.run(api, token, *HOLDINGS.parse({"library_title_id": str(first.id)}))
    facets = await FACETS.run(api, token, *FACETS.parse({}))
    ranked = await RANK.run(api, token, *RANK.parse({"group_by": "subject_code", "title": "사"}))
    with pytest.raises(AgentApiError) as missing:
        await HOLDINGS.run(api, token, *HOLDINGS.parse({"library_title_id": str(uuid4())}))
    assert missing.value.status_code == 404
    assert missing.value.problems() == ["Resource not found"], "a sentence is one problem"
    with pytest.raises(AgentApiError) as unauthorised:
        await TITLES.run(api, "", filters, paging)
    assert unauthorised.value.status_code == 401
    # A window past the route's cap is the route's 422, each problem a line the model reads.
    with pytest.raises(AgentApiError) as past:
        await TITLES.page(api, token, filters, paging, 0, EXPORT_WINDOW + 1)
    assert (past.value.status_code, past.value.problems()) == (
        422,
        [f"limit: Input should be less than or equal to {EXPORT_WINDOW}"],
    )
    window = await TITLES.page(api, token, filters, paging, 1, 1)

    assert (page.total, len(page.items)) == (2, 1)
    assert [item.isbn for item in newest.items] == ["3", "1"]
    assert [item.isbn for item in window] == ["1"]
    assert [item.branch_code for item in held.items] == ["B01", "B02"]
    assert facets.items[0].subject_code == ["909", "911"]
    # Two groups of three rows: the page counts groups, `row_total` the rows the whole folded.
    assert isinstance(ranked, RankPage)
    assert (ranked.total, ranked.row_total, ranked.items[0].row_count) == (2, 3, 2)


@pytest.mark.asyncio
async def test_a_ranking_no_year_bounds_says_the_years_it_folded(
    factory, agent_api, asker_token
) -> None:
    """The measured answer: a ten years' sum read as one year's.

    A ranking by subject with no year condition carries the first and last
    year its rows hold; one narrowed to a year, or a series by year, says its
    own period and carries none.
    """
    await seed(
        factory,
        *(title_row(year, published_year=year, copy_count=10) for year in ("2016", "2020", "2025")),
    )
    by_subject = {"group_by": "subject_code", "measure": "copy_count"}
    api, token = agent_api, asker_token
    spanned = await RANK.run(api, token, *RANK.parse(by_subject))
    one_year = await RANK.run(api, token, *RANK.parse({**by_subject, "published_year": "2025"}))
    bounded = {**by_subject, "where": ["published_year>=2020"]}
    from_2020 = await RANK.run(api, token, *RANK.parse(bounded))
    series = await RANK.run(api, token, *RANK.parse({"group_by": "published_year"}))

    assert isinstance(spanned, RankPage)
    assert (spanned.years, spanned.items[0].value) == (["2016", "2025"], 30.0)
    for page in (one_year, from_2020, series):
        assert isinstance(page, RankPage) and page.years is None
