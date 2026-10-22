"""Executor: the envelope, the memo, refusals, and inspect's bound view - through the agent API."""

from __future__ import annotations

import json
from typing import Any

import pytest
from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.sdk.trace.export import SimpleSpanProcessor
from opentelemetry.sdk.trace.export.in_memory_span_exporter import InMemorySpanExporter

from app.agent.reads.api import AgentApi
from app.agent.reads.executor import (
    INSPECT_MAX_CHARS,
    Executor,
    TurnContext,
    _query,
    bound_answer,
    bounded,
    read_answer,
    state_value,
)
from app.agent.reads.store import ToolStore
from app.agent.tools.library import TOOLS
from app.core.exceptions import AgentApiError
from tests.agent.rows import seed, title_row


#: How the title filter refuses a year that is no year.
PROBLEM = "published_year.0: String should match pattern '^\\d{4}$'"


async def _seed(factory, count: int) -> None:
    await seed(
        factory, *(title_row(str(index), title=f"우리역사{index}") for index in range(count))
    )


def _executor(
    api: AgentApi, token: str, store: ToolStore, *, user: str = "u1"
) -> tuple[Executor, InMemorySpanExporter]:
    exporter = InMemorySpanExporter()
    provider = TracerProvider()
    provider.add_span_processor(SimpleSpanProcessor(exporter))
    context = TurnContext(user_id=user, conversation_id="conv", turn_id="t1", token=token)
    return Executor(TOOLS, store, api, provider.get_tracer("t"), context), exporter


@pytest.mark.asyncio
async def test_a_bound_call_gives_the_page_to_the_screen_and_only_a_summary_to_the_model(
    factory, agent_api, asker_token
) -> None:
    """The bind contract: `data` goes to state, the model's view has no rows beyond the summary.

    The TOOL span carries the model's view too - never the page, which lives in
    the store under the call id the span names.
    """
    await _seed(factory, 7)
    store = ToolStore(None)
    executor, exporter = _executor(agent_api, asker_token, store)

    envelope = await executor.call(
        "library_search_titles", {"title": "우리", "limit": 6}, mode="bind", ref="br"
    )

    assert (envelope["status"], envelope["count"], envelope["total"]) == ("ok", 6, 7)
    assert len(envelope["data"]["items"]) == 6
    assert len(envelope["summary"]) == 5
    assert set(envelope["summary"][0]) == {"id", "isbn", "title", "author", "branch_count"}
    # The model reads the one shape: counts, the row's fields, a few rows - no page.
    # Five of seven shown, so the answer says the other two may hold the value.
    partial = "전체 7건 중 앞 5건만 보였다. 보이지 않은 2건에"
    answer = bound_answer(envelope, "query_entity", ["id", "isbn"])
    [note] = answer["result"].pop("notes")
    assert note.startswith(partial)
    assert answer == {
        "status": "ok",
        "tool": "query_entity",
        "ref": "br",
        "result": {
            "total": 7,
            "count": 6,
            "fields": ["id", "isbn"],
            "summary": envelope["summary"],
        },
        "error": None,
    }
    # A tool's facts about its data ride with the result they qualify, before the partial note.
    noted = bound_answer(envelope, "query_entity", ["id"], ("생산량은 약 79%만 담긴다",))
    assert noted["result"]["notes"][0] == "생산량은 약 79%만 담긴다"
    assert noted["result"]["notes"][1].startswith(partial)
    # The page's state names the request it is one page of - without the size.
    assert state_value(envelope)["query"]["tool"] == "library_search_titles"
    assert state_value(envelope)["query"]["arguments"]["title"] == "우리"
    assert "limit" not in state_value(envelope)["query"]["arguments"]
    # And which entity's records its rows are, so a row on the screen opens its record.
    assert state_value(envelope)["query"]["record"] == "title"
    [span] = exporter.get_finished_spans()
    assert span.attributes is not None
    assert span.attributes["agent.tool.mode"] == "bind"
    assert span.attributes["agent.memo_hit"] is False
    assert "우리역사6" not in str(span.attributes["output.value"])


@pytest.mark.asyncio
async def test_the_same_question_is_answered_from_the_memo_even_for_another_user(
    factory, agent_api, asker_token
) -> None:
    """A global tool's memo is shared, and each user reads the result under their own call.

    The second user never runs the query - the memo hit - yet the ownership
    check still holds, because the memo resolves through the first call only
    when that call is readable. Here it is not, so the second user runs anew.
    """
    await _seed(factory, 2)
    store = ToolStore(None)
    first, _ = _executor(agent_api, asker_token, store)
    again, exporter = _executor(agent_api, asker_token, store)
    other, _ = _executor(agent_api, asker_token, store, user="u2")

    one = await first.call("library_search_titles", {"isbn": "1"}, mode="bind", ref="a")
    two = await again.call("library_search_titles", {"isbn": "1"}, mode="action", ref="b")
    three = await other.call("library_search_titles", {"isbn": "1"}, mode="bind", ref="c")

    assert two["call_id"] == one["call_id"]
    assert two["query"] == one["query"], "a memo hit names the same request"
    assert exporter.get_finished_spans()[0].attributes["agent.memo_hit"] is True  # type: ignore[index]
    assert three["call_id"] != one["call_id"]
    assert three["total"] == one["total"] == 1


@pytest.mark.asyncio
async def test_unknown_tools_and_refused_arguments_come_back_as_codes(
    factory, agent_api, asker_token
) -> None:
    """The model's mistakes are answers it can read, not exceptions that end the turn."""
    executor, _ = _executor(agent_api, asker_token, ToolStore(None))

    unknown = await executor.call("library_drop_tables", {}, mode="bind", ref="x")
    refused = await executor.call(
        "library_search_titles", {"published_year": ["nonsense"]}, mode="bind", ref="y"
    )

    assert unknown == {
        "status": "error",
        "tool": "library_drop_tables",
        "ref": "x",
        "code": "tool_unknown",
    }
    assert refused["code"] == "tool_arguments_invalid"
    assert refused["problems"] == [
        PROBLEM,
    ]
    # A refusal reads the same whichever kind of call it was: code and problems under `error`.
    for answer in (bound_answer(refused, "query_entity", []), read_answer(refused, "x")):
        assert (answer["status"], answer["ref"], answer["result"]) == ("error", "y", None)
        assert answer["error"] == {
            "code": "tool_arguments_invalid",
            "problems": [PROBLEM],
            "options": [],
        }
    # An id from the wrong place is told where the right one is.
    misplaced = await executor.call(
        "library_list_title_holdings", {"library_title_id": "9788900000001"}, mode="bind", ref="z"
    )
    assert misplaced["problems"] == [
        "library_title_id: Input should be a valid UUID, invalid length: expected length 32 "
        'for simple format, found 13 - query_entity(entity="title") 결과의 id 값을 넣는다'
    ]


@pytest.mark.asyncio
async def test_inspect_reads_a_bound_ref_within_its_bounds_and_nothing_else(
    factory, agent_api, asker_token
) -> None:
    """Inspect shows a few values of a call's own result, and says when it cut."""
    await _seed(factory, 4)
    store = ToolStore(None)
    executor, _ = _executor(agent_api, asker_token, store)
    envelope = await executor.call("library_search_titles", {}, mode="bind", ref="br")

    seen = await executor.inspect(envelope["call_id"], limit=2)
    missing = await executor.inspect("nope", limit=2)

    assert seen is not None
    assert (seen["total"], len(seen["items"]), seen["truncated"]) == (4, 2, True)
    assert missing is None


@pytest.mark.asyncio
async def test_a_call_is_one_request_on_the_agent_api_as_the_asker(
    factory, agent_api, asker_token
) -> None:
    """The tool reaches its route over the app's own ASGI with the turn's bearer.

    A page's `total` is the route's; a turn with no bearer is refused by the
    route (401) and the model is told the tool failed - never a page read as
    nobody. An id no row has is the route's 404, said as the id's refusal.
    """
    await _seed(factory, 3)
    executor, _ = _executor(agent_api, asker_token, ToolStore(None))
    nobody, _ = _executor(agent_api, "", ToolStore(None))

    page = await executor.call("library_search_titles", {}, mode="bind", ref="r1")
    refused = await nobody.call("library_search_titles", {}, mode="bind", ref="r2")
    missing = await executor.call(
        "library_list_title_holdings",
        {"library_title_id": "00000000-0000-0000-0000-000000000000"},
        mode="inspect",
        ref="r3",
    )

    assert (page["status"], page["total"]) == ("ok", 3)
    assert (refused["status"], refused["code"]) == ("error", "tool_failed")
    assert (missing["status"], missing["code"]) == ("error", "tool_id_unknown")


@pytest.mark.asyncio
async def test_a_route_refusing_the_arguments_is_the_arguments_refusal(
    agent_api, asker_token, monkeypatch: pytest.MonkeyPatch
) -> None:
    """A 422 the route answers reaches the model as `tool_arguments_invalid` with its problems."""

    async def refusing(token: str, path: str, params: dict[str, Any]) -> Any:
        raise AgentApiError(422, {"detail": [{"loc": ["query", "limit"], "msg": "too big"}]})

    monkeypatch.setattr(agent_api, "get", refusing)
    executor, _ = _executor(agent_api, asker_token, ToolStore(None))

    answer = await executor.call("library_search_titles", {}, mode="bind", ref="r1")

    assert (answer["code"], answer["problems"]) == ("tool_arguments_invalid", ["limit: too big"])


def test_bounded_drops_items_until_the_view_fits_the_prompt() -> None:
    """A page of wide rows must not flood the model's context, but at least one item stays."""
    wide = [{"text": "가" * INSPECT_MAX_CHARS} for _ in range(3)]
    view = bounded({"items": wide, "total": 3}, limit=3)
    assert (len(view["items"]), view["truncated"]) == (1, True)
    small = bounded({"items": [{"a": 1}], "total": 1}, limit=5)
    assert (small["items"], small["truncated"]) == ([{"a": 1}], False)


def test_a_detail_too_large_for_the_budget_is_answered_with_its_lists_cut_until_it_fits() -> None:
    """One product's standards: types of clauses, nested - cut until the item fits, totals beside.

    Measured on oMLX Qwen3.6-35B: three detail reads at a 40-entry cut answered
    ~37k tokens, and every later model call of the turn took minutes.
    """
    clause = {"name": "조항", "text": "가" * 40}
    detail = {"types": [{"name": f"유형{n}", "clauses": [clause] * 160} for n in range(30)]}
    envelope = {"status": "ok", "ref": "r1", "data": {"items": [detail], "total": 1}}

    answer = read_answer(envelope, "library_get_title_detail")

    [item] = answer["result"]["items"]
    assert len(json.dumps(item, ensure_ascii=False)) <= INSPECT_MAX_CHARS
    assert item["types__total"] == 30 and item["types"][0]["clauses__total"] == 160
    assert len(item["types"]) == len(item["types"][0]["clauses"]) < 40
    small = {"status": "ok", "ref": "r2", "data": {"items": [{"a": [1, 2]}], "total": 1}}
    whole = read_answer(small, "x")["result"]
    assert whole["items"] == [{"a": [1, 2]}], "a fitting item is whole"
    assert "notes" not in whole, "a result shown whole says nothing about unseen rows"
    rows = [{"a": n} for n in range(12)]
    cut = {"status": "ok", "ref": "r3", "data": {"items": rows, "total": 28}}
    seen = read_answer(cut, "x")["result"]["notes"][0]
    assert seen.startswith("전체 28건 중 앞 10건만 보였다")


def test_a_list_names_the_records_its_rows_are_and_a_ranking_names_its_groups_key(
    agent_api, asker_token
) -> None:
    """An entity's list and an edge to it name the entity; a ranking names a record by its group.

    A ranking's rows are groups with no `id`, so one grouped by a record's own
    key (an ISBN) names that record with the key, and one grouped by a branch
    names none.
    """
    store = ToolStore(None)
    executor, _ = _executor(agent_api, asker_token, store)
    rank = executor.tools["library_rank_holdings"]

    assert executor.records["library_search_titles"] == "title"
    assert executor.records["library_search_holdings"] == "holding"
    assert executor.records["library_list_title_holdings"] == "holding"
    assert "library_rank_titles" not in executor.records
    assert "library_list_title_facets" not in executor.records
    by_isbn = _query(rank, {"group_by": "isbn", "limit": 5}, None)
    assert (by_isbn["record"], by_isbn["record_key"]) == ("title", "isbn")
    by_branch = _query(rank, {"group_by": "branch_name"}, None)
    assert "record" not in by_branch and "record_key" not in by_branch


@pytest.mark.asyncio
async def test_a_ref_an_earlier_turn_bound_is_read_back_while_the_store_keeps_it(
    factory, agent_api, asker_token
) -> None:
    """A screen may bind a result an earlier turn bound: its page comes back under its ref.

    A ranking's envelope says the rows its groups folded beside its total; a
    refusal's state is its code; a call the store no longer holds reads as none.
    """
    await _seed(factory, 3)
    store = ToolStore(None)
    executor, _ = _executor(agent_api, asker_token, store)
    ranked = await executor.call(
        "library_rank_titles", {"group_by": "subject_code"}, mode="bind", ref="r1"
    )
    answer = bound_answer(ranked, "query_entity", ["key"])
    assert (answer["result"]["total"], answer["result"]["row_total"]) == (1, 3)
    later, _ = _executor(agent_api, asker_token, store)
    recalled = await later.recall("r9", ranked["call_id"])
    assert recalled is not None
    assert (recalled["ref"], recalled["total"]) == ("r9", 1)
    assert recalled["query"]["tool"] == "library_rank_titles"
    facets = await executor.call("library_list_title_facets", {}, mode="inspect", ref="r2")
    looked = await later.recall("r8", facets["call_id"])
    assert looked is not None and "query" not in looked
    assert await later.recall("r7", "gone") is None
    refused = await executor.call("library_drop_tables", {}, mode="bind", ref="x")
    assert state_value(refused) == {"status": "error", "code": "tool_unknown"}
