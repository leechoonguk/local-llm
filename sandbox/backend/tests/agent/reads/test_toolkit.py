"""The toolkit without a stream: a report run keeps each page and each answer itself."""

from __future__ import annotations

import dataclasses
import json
from typing import Any
from uuid import uuid4

import pytest
from opentelemetry.sdk.trace import TracerProvider

import app.agent.reads.entity as entity_module
import app.agent.reads.executor as executor_module
import app.agent.reads.toolkit as toolkit_module
from app.agent.reads.executor import Executor, TurnContext
from app.agent.reads.store import ToolStore
from app.agent.reads.toolkit import Toolkit
from app.agent.tools.library import TOOLS
from app.engine.query import today_kst
from tests.agent.reads.sample import SAMPLE_DOMAIN, SAMPLE_TOOLS, SampleApi, sample_domain
from tests.agent.rows import holding_row, seed, title_row
from tests.engine.sample import SampleBase, SampleParent, SampleRow


TRACER = TracerProvider().get_tracer("t")


def _toolkit(api: Any, token: str, tools: Any = TOOLS, store: ToolStore | None = None) -> Toolkit:
    context = TurnContext(user_id="u", conversation_id="c", turn_id="t", token=token)
    executor = Executor(tools, store or ToolStore(None), api, TRACER, context)
    return Toolkit(executor, stream=False)


def _named(toolkit: Toolkit) -> dict[str, Any]:
    return {tool.name: tool for tool in toolkit.tools()}


async def _ask(tool: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    return json.loads(await tool.ainvoke(arguments))


@pytest.fixture()
async def sampled(engine, factory, agent_api, monkeypatch: pytest.MonkeyPatch) -> SampleApi:
    """The sample tables beside the library's, their tools in the catalog, their routes answered."""
    async with engine.begin() as conn:
        await conn.run_sync(SampleBase.metadata.create_all)
    domain = sample_domain(monkeypatch, entity_module)
    monkeypatch.setattr(executor_module, "RANK_RECORDS", domain.rank_records)
    return SampleApi(factory, agent_api)


@pytest.mark.asyncio
async def test_a_call_is_kept_by_ref_in_order_and_answered_with_its_envelope(
    factory, agent_api, asker_token
) -> None:
    """Refs continue from what the conversation already named; the model gets no rows.

    Without a stream there is no graph writer to call - a report run reads
    `state` and `answers` instead, so nothing may reach for one.
    """
    await seed(factory, title_row("1", title="우리 역사"))
    toolkit = _toolkit(agent_api, asker_token)
    toolkit.resume({"r1": "c1", "r2": "c2"}, {})
    answer = await _ask(
        _named(toolkit)["query_entity"], {"entity": "title", "where": ["title~우리"]}
    )

    result = answer["result"]
    assert (answer["ref"], result["total"], "data" in result) == ("r3", 1, False)
    # The model is told the name it called; the step log keeps the declared tool that ran.
    assert (answer["tool"], toolkit.answers[0]["tool"]) == ("query_entity", "library_search_titles")
    assert toolkit.state["r3"]["data"]["items"][0]["title"] == "우리 역사"
    assert toolkit.refs == {"r1": "c1", "r2": "c2", "r3": toolkit.answers[0]["call_id"]}
    assert toolkit.names()[-1] == "inspect_ref"
    assert "library_search_titles" not in toolkit.names()


@pytest.mark.asyncio
async def test_a_lookup_answers_the_model_its_values_and_binds_only_an_entitys_rows(
    factory, sampled, asker_token
) -> None:
    """A lookup is for the next call's exact filter: its rows go to the model.

    A facets answer cuts a long list and says how long it was; a detail call
    naming an id no row has is refused with a code, not raised. Neither is on
    a screen - but a lookup whose page is an entity's own rows may be drawn
    too (measured: a registry's codes had five screens refused, a table could
    neither type the codes nor bind them).
    """
    await seed(
        factory, *(title_row(str(index), subject_code=f"{index:03d}") for index in range(45))
    )
    await seed(factory, SampleParent(code="P1", name="뿌리"))
    toolkit = _toolkit(sampled, asker_token, (*TOOLS, *SAMPLE_TOOLS))
    tools = _named(toolkit)

    found = await _ask(tools["library_find_parents"], {"name": "뿌"})
    facets = await _ask(tools["entity_facets"], {"entity": "title"})
    missing = await _ask(tools["library_list_parent_detail"], {"library_parent_id": str(uuid4())})

    assert found["result"]["items"][0]["code"] == "P1"
    assert (found["ref"], found["result"]["total"]) == ("r1", 1)
    subjects = facets["result"]["items"][0]
    assert (len(subjects["subject_code"]), subjects["subject_code__total"]) == (40, 45)
    assert (missing["status"], missing["error"]["code"]) == ("error", "tool_id_unknown")
    assert list(toolkit.state) == ["r1"], "only the entity's rows are drawable"
    assert toolkit.read == {"r2", "r3"}
    assert [answer["ref"] for answer in toolkit.answers] == ["r1", "r2", "r3"]


@pytest.mark.asyncio
async def test_a_related_read_walks_an_edge_from_one_row_and_binds_the_far_rows(
    factory, agent_api, asker_token
) -> None:
    """`query_related` is the edge tool: the target's page from one row, bound under a ref.

    An edge the entity lacks is refused with the edges it has, as names to send;
    an entity nothing declares is refused as `query_entity` refuses it.
    """
    await seed(
        factory,
        title_row("1", title="찐빵의 역사"),
        title_row("2", title="단팥빵"),
        holding_row("1", "B01", branch_name="중앙"),
        holding_row("1", "B02", branch_name="분관"),
        holding_row("2", "B01", branch_name="중앙"),
    )
    toolkit = _toolkit(agent_api, asker_token)
    tools = _named(toolkit)
    related = tools["query_related"]

    products = await _ask(
        tools["query_entity"], {"entity": "title", "where": ["title~찐빵"], "continues": False}
    )
    [title] = products["result"]["summary"]
    lines = await _ask(related, {"entity": "title", "id": title["id"], "edge": "holdings"})
    central = await _ask(
        related,
        {"entity": "title", "id": title["id"], "edge": "holdings", "where": ["branch_name=중앙"]},
    )
    no_edge = await _ask(related, {"entity": "title", "id": title["id"], "edge": "friends"})
    no_entity = await _ask(related, {"entity": "nope", "id": title["id"], "edge": "x"})
    no_column = await _ask(
        related,
        {"entity": "title", "id": title["id"], "edge": "holdings", "where": ["flavour~sweet"]},
    )

    assert (lines["tool"], lines["ref"], lines["result"]["total"]) == ("query_related", "r2", 2)
    assert {item["branch_name"] for item in lines["result"]["summary"]} == {"중앙", "분관"}
    assert toolkit.state["r2"]["query"]["tool"] == "library_list_title_holdings"
    assert central["result"]["total"] == 1
    assert no_edge["error"]["code"] == "tool_arguments_invalid"
    assert no_edge["error"]["options"] == ["holdings"]
    assert no_entity["error"]["code"] == "tool_entity_unknown"
    assert no_column["error"]["code"] == "tool_arguments_invalid"
    assert no_column["error"]["problems"][0].startswith("flavour")


@pytest.mark.asyncio
async def test_an_earlier_turns_ref_is_recalled_as_it_was_bound(
    factory, agent_api, asker_token
) -> None:
    """A later turn reads an earlier turn's ref back as that turn had it.

    A bound page joins the state with its request; a lookup's ref joins
    `read`, whose values were never a screen's; a ref the store no longer
    keeps, or the conversation never named, stays out - and the screen
    refuses its binding.
    """
    await seed(factory, title_row("1", title="우리 역사"))
    store = ToolStore(None)
    first = _toolkit(agent_api, asker_token, store=store)
    tools = _named(first)
    await tools["entity_facets"].ainvoke({"entity": "title"})
    await tools["query_entity"].ainvoke({"entity": "title"})

    later = _toolkit(agent_api, asker_token, store=store)
    later.resume({**first.refs, "r3": str(uuid4())}, {})
    await later.recall(["r1", "r2", "r3", "r9"])

    assert later.read == {"r1"}
    assert list(later.state) == ["r2"]
    assert later.state["r2"]["data"]["items"][0]["title"] == "우리 역사"
    assert later.state["r2"]["query"]["tool"] == "library_search_titles"


@pytest.mark.asyncio
async def test_a_turns_footnote_says_the_span_of_every_result_it_holds(
    factory, sampled, asker_token
) -> None:
    """The server says what the model was handed and did not repeat.

    Measured on oMLX Qwen3.6-35B-A3B: a ranking's `years` were in the answer
    the model read, and it wrote "총 308톤" alone. One year reads as that
    year; a turn holding nothing with a span says nothing; a tool's notes
    about its rows are said too.
    """
    await seed(
        factory,
        title_row("1", published_year="2016", subject_code="911"),
        title_row("2", published_year="2025", subject_code="911"),
        title_row("3", published_year="2025", subject_code="813"),
    )
    toolkit = _toolkit(sampled, asker_token, (*TOOLS, *SAMPLE_TOOLS))
    query = _named(toolkit)["query_entity"]
    ranked = {"entity": "title", "group_by": "subject_code", "measure": "copy_count"}
    await query.ainvoke({"entity": "holding"})
    assert toolkit.footnote() is None

    await query.ainvoke(ranked)
    assert toolkit.footnote() == "※ 집계 기간 2016~2025년 누적"

    await query.ainvoke({**ranked, "where": ["subject_code=813"]})
    assert toolkit.footnote() == "※ 집계 기간 2016~2025년 누적 · 집계 기간 2025년"

    await query.ainvoke({"entity": "row"})
    assert toolkit.footnote() == (
        "※ 집계 기간 2016~2025년 누적 · 집계 기간 2025년 · 일부 행은 수량이 비어 있다."
    )


@pytest.mark.asyncio
async def test_a_page_read_in_part_says_how_the_whole_splits_by_kind(
    factory, agent_api, asker_token
) -> None:
    """Five rows of eight read, the answer still counts every row by its subject.

    Measured on a beer question: the two beers among 28 products were never in
    the five rows the model read, and it answered that none existed - twice.
    A result read whole needs no breakdown and gets none.
    """
    await seed(
        factory,
        *(
            title_row(
                str(number), title=f"꿀꺽 {number}", subject_code="911" if number < 2 else "813"
            )
            for number in range(8)
        ),
    )
    toolkit = _toolkit(agent_api, asker_token)
    query = _named(toolkit)["query_entity"]

    partial = (await _ask(query, {"entity": "title", "where": ["title~꿀꺽"]}))["result"]
    assert (partial["total"], len(partial["summary"])) == (8, 5)
    assert partial["breakdown"] == {"by": "subject_code", "rows": {"813": 6, "911": 2}, "kinds": 2}
    # Kept with the page, so a sentence saying its counts says what a result holds.
    assert toolkit.state["r1"]["breakdown"] == partial["breakdown"]

    whole = (await _ask(query, {"entity": "title", "where": ["title~꿀꺽 1"]}))["result"]
    assert whole["total"] == 1
    assert "breakdown" not in whole


@pytest.mark.asyncio
async def test_a_title_read_says_how_few_rows_carry_the_count_it_sorts_by(
    factory, agent_api, asker_token
) -> None:
    """A count measured on few rows is said with its share, under the read's own conditions.

    A title no month counted has no loan count: "대출이 적은 책" answered off the
    counted sliver would read as if it were the whole. A count every row
    carries says nothing, and an entity whose numbers are whole says nothing.
    """
    await seed(
        factory,
        *(
            title_row(
                str(number), title=f"책 {number}", latest_loan_count=40 if number == 0 else None
            )
            for number in range(4)
        ),
    )
    toolkit = _toolkit(agent_api, asker_token)
    query = _named(toolkit)["query_entity"]

    low = (await _ask(query, {"entity": "title", "sort": "latest_loan_count", "order": "asc"}))[
        "result"
    ]
    said = "최근 달 대출 수 값은 이 조건의 4행 중 1행(25.0%)에만 측정됐다"
    assert any(note.startswith(said) for note in low["notes"])
    assert toolkit.state["r1"]["measured"] == {"latest_loan_count": {"rows": 4, "measured": 1}}

    # Narrowed by the count itself, the share is still of the rows the other conditions hold.
    narrowed = (await _ask(query, {"entity": "title", "where": ["latest_loan_count<=100"]}))[
        "result"
    ]
    assert any(note.startswith(said) for note in narrowed["notes"])

    whole = (await _ask(query, {"entity": "title", "sort": "copy_count", "order": "asc"}))["result"]
    assert not any("측정됐다" in note for note in whole.get("notes", ()))
    holdings = (await _ask(query, {"entity": "holding", "sort": "copy_count"}))["result"]
    assert "notes" not in holdings


@pytest.mark.asyncio
async def test_an_edges_page_of_a_measured_entity_says_nothing_of_its_coverage(
    sampled, asker_token, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The coverage is the entity's own page's to say: an edge's rows are one row's."""
    measured = dataclasses.replace(SAMPLE_DOMAIN, measured_entities=frozenset({"row"}))
    monkeypatch.setattr(toolkit_module, "DOMAIN", measured)
    parent, *_ = await seed(
        sampled.sessions,
        SampleParent(code="P1"),
        SampleRow(code="1", parent_code="P1", amount=1),
        SampleRow(code="2", parent_code="P1"),
    )
    toolkit = _toolkit(sampled, asker_token, (*TOOLS, *SAMPLE_TOOLS))
    tools = _named(toolkit)

    edge = await _ask(
        tools["query_related"],
        {"entity": "parent", "id": str(parent.id), "edge": "rows", "sort": "amount"},
    )
    own = await _ask(tools["query_entity"], {"entity": "row", "sort": "amount"})

    assert edge["result"]["total"] == 2 and "notes" not in edge["result"]
    assert any("측정됐다" in note for note in own["result"]["notes"])


@pytest.mark.asyncio
async def test_a_failed_count_leaves_the_column_unsaid(
    factory, agent_api, asker_token, monkeypatch: pytest.MonkeyPatch
) -> None:
    """A coverage count the route refused says nothing - the page is answered as it was."""
    await seed(factory, title_row("1", latest_loan_count=None), title_row("2"))
    toolkit = _toolkit(agent_api, asker_token)
    real = toolkit.executor.call

    async def failing(name: str, arguments: dict[str, Any], *, mode: Any, ref: str) -> Any:
        if ".measured." in ref:
            return {"status": "error", "tool": name, "ref": ref, "code": "tool_failed"}
        return await real(name, arguments, mode=mode, ref=ref)

    monkeypatch.setattr(toolkit.executor, "call", failing)
    query = _named(toolkit)["query_entity"]
    answer = (await _ask(query, {"entity": "title", "sort": "latest_loan_count", "order": "asc"}))[
        "result"
    ]
    assert "notes" not in answer


@pytest.mark.asyncio
async def test_a_page_shows_the_model_the_columns_it_was_sorted_and_compared_by(
    factory, agent_api, asker_token
) -> None:
    """A summary row carries what the read asked by.

    Measured on QA: two products read sorted by sodium, the summary held only
    their energy and protein, and the answer named no number.
    """
    await seed(factory, title_row("1", latest_loan_count=12))
    toolkit = _toolkit(agent_api, asker_token)
    query = _named(toolkit)["query_entity"]

    sorted_by = {"entity": "title", "sort": "latest_loan_count", "order": "desc"}
    title = (await _ask(query, sorted_by))["result"]["summary"][0]
    assert title["latest_loan_count"] == 12
    plain = (await _ask(query, {"entity": "title"}))["result"]["summary"][0]
    assert "latest_loan_count" not in plain


@pytest.mark.asyncio
async def test_a_follow_up_that_continues_is_run_with_the_subjects_conditions(
    factory, agent_api, asker_token
) -> None:
    """The measured conversation: a kind, then a name from the list, then "거기서".

    The model re-wrote the name and dropped the kind in three of four local
    runs. It now says only whether a question continues; each condition of
    the subject the next entity takes and the call did not set is carried,
    and said back. A question that opens a new subject starts it over.
    """
    await seed(
        factory,
        title_row("1", title="대평의 역사", author="김", subject_code="911"),
        title_row("2", title="대평 연대기", author="김", subject_code="813"),
        holding_row("1", "B01", title="대평의 역사"),
    )
    store = ToolStore(None)
    # What the conversation's thread holds between turns (`ConversationMemory`).
    left: dict[str, Any] = {}

    async def turn() -> tuple[Toolkit, Any]:
        """A turn's toolkit, come in with the subject the last turn left."""
        toolkit = _toolkit(agent_api, asker_token, store=store)
        toolkit.resume({}, left)
        query = _named(toolkit)["query_entity"]

        async def ask(continues: bool, entity: str, *where: str) -> dict[str, Any]:
            call = {"entity": entity, "where": list(where), "continues": continues}
            answer = json.loads(await query.ainvoke(call))
            left.clear()
            left.update(toolkit.next_subject)
            return answer

        return toolkit, ask

    _, ask = await turn()
    await ask(False, "title", "subject_code=911")

    # "대평이 있는 지점의 책": the lookup that finds the shelf says it opens a new
    # subject, the next call says it continues - the turn continues, and the
    # holding, which has no subject, is given none.
    picking, ask = await turn()
    picked = await ask(False, "holding", "title~대평")
    listed = await ask(True, "title", "author~김")
    assert "carried" not in picked["result"]
    assert listed["result"]["carried"] == {"subject_code": ["911"], "title": "대평"}
    assert listed["result"]["total"] == 1
    assert left == picking.subject
    # The server carried them, and the footnote says so in the reader's words.
    carried = "주제 분류 코드 (KDC) 911, 제목 대평"
    assert picking.footnote() == f"※ 앞 질문의 조건을 이어 걸었다: {carried}"

    # "거기서": the next turn is run with all of it.
    _, ask = await turn()
    narrowed = await ask(True, "title")
    assert narrowed["result"]["carried"]["author"] == "김"
    assert narrowed["result"]["total"] == 1

    # A turn that never continues starts the subject over.
    fresh, ask = await turn()
    whole = await ask(False, "title", "author~김")
    assert "carried" not in whole["result"] and whole["result"]["total"] == 2
    assert fresh.subject == {"author": "김"}


@pytest.mark.asyncio
async def test_an_entity_is_one_call_whose_group_by_makes_it_a_ranking(
    factory, agent_api, asker_token
) -> None:
    """`query_entity` is the list, or with `group_by` the ranking, of any entity by name.

    Every condition is one `where` entry sorted by its column's role: a select
    repeats its column, a condition no column takes is refused. An entity
    nothing declares is refused with the names there are, and
    `describe_entities` answers what an entity can be asked by.
    """
    await seed(
        factory,
        title_row("1", subject_code="a"),
        title_row("2", subject_code="b"),
        title_row("3", subject_code="b"),
    )
    toolkit = _toolkit(agent_api, asker_token)
    tools = _named(toolkit)
    query = tools["query_entity"]
    both = ["subject_code=a", "subject_code = b"]

    listed = await _ask(query, {"entity": "title", "where": both})
    wrong = await _ask(query, {"entity": "title", "where": ["nothing>=1"]})
    ranked = await _ask(query, {"entity": "title", "group_by": "subject_code"})
    ghost = await _ask(query, {"entity": "ghost"})
    no_facets = await _ask(tools["entity_facets"], {"entity": "ghost"})
    described = await _ask(tools["describe_entities"], {"entities": ["title"]})

    assert listed["result"]["total"] == 3
    assert (wrong["status"], wrong["error"]["code"]) == ("error", "tool_arguments_invalid")
    assert [(g["key"], g["row_count"]) for g in toolkit.state[ranked["ref"]]["data"]["items"]] == [
        ("b", 2),
        ("a", 1),
    ]
    assert (ghost["error"]["code"], "title" in ghost["error"]["options"]) == (
        "tool_entity_unknown",
        True,
    )
    assert (no_facets["tool"], no_facets["error"]["code"]) == (
        "entity_facets",
        "tool_entity_unknown",
    )
    title = described["result"]["entities"]["title"]
    assert "=" in title["conditions"]["subject_code"]
    assert "subject_code" in title["group_by"]
    assert "isbn" in title["row_fields"]
    # A report's subject is checked as a query is: an entity there is, conditions it takes.
    assert toolkit.refused_subject("request_report", "title", ["subject_code=a"]) is None
    ghostly = json.loads(toolkit.refused_subject("request_report", "ghost", []) or "{}")
    assert (ghostly["tool"], ghostly["error"]["code"]) == ("request_report", "tool_entity_unknown")
    assert "title" in ghostly["error"]["options"]
    bad = json.loads(toolkit.refused_subject("request_report", "title", ["ghost>=1"]) or "{}")
    assert bad["error"]["code"] == "tool_arguments_invalid"


@pytest.mark.asyncio
async def test_inspect_reads_a_ref_the_conversation_named_and_names_the_others(
    factory, agent_api, asker_token
) -> None:
    """`inspect_ref` shows a bound result's rows; a ref nothing named is refused with the refs."""
    await seed(factory, title_row("1"), title_row("2"))
    toolkit = _toolkit(agent_api, asker_token)
    tools = _named(toolkit)
    await tools["query_entity"].ainvoke({"entity": "title"})

    seen = await _ask(tools["inspect_ref"], {"ref": "r1", "limit": 1})
    unknown = await _ask(tools["inspect_ref"], {"ref": "r9"})

    assert (seen["status"], seen["result"]["total"], len(seen["result"]["items"])) == ("ok", 2, 1)
    assert (unknown["error"]["code"], unknown["error"]["options"]) == ("tool_ref_unknown", ["r1"])


@pytest.mark.asyncio
async def test_a_newest_first_page_opening_on_a_day_after_today_is_read_again_up_to_today(
    sampled, asker_token
) -> None:
    """Measured: seven reports dated 21030618 led every "가장 최근에 보고된 제품" answer.

    A page asked newest first that opens on such a row is read again bounded
    to today, and the footnote counts what was left out; a page in its default
    order (a count), an order other than newest-first, or a call that set its
    own upper day, is the page asked for. The server's bound is no condition
    the subject keeps.
    """
    await seed(
        sampled.sessions,
        *(
            SampleRow(code=code, name="라면", recorded_date=day)
            for code, day in (("1", "21030618"), ("2", "20260916"), ("3", "20250101"))
        ),
    )
    toolkit = _toolkit(sampled, asker_token, (*TOOLS, *SAMPLE_TOOLS))
    query = _named(toolkit)["query_entity"]

    counted = await _ask(query, {"entity": "row"})
    newest = await _ask(query, {"entity": "row", "sort": "recorded_date"})
    assert "recorded_date_to" not in toolkit.asked
    oldest = await _ask(query, {"entity": "row", "sort": "recorded_date", "order": "asc"})
    own = await _ask(query, {"entity": "row", "where": ["recorded_date<=21991231"]})
    ranked = await _ask(query, {"entity": "row", "group_by": "category", "sort": "key"})

    believable = await _ask(
        query, {"entity": "row", "sort": "recorded_date", "where": ["name~라면", "amount>=0"]}
    )
    assert believable["result"]["total"] == 0, "nothing found, nothing read again"
    one = await _ask(query, {"entity": "row", "sort": "recorded_date", "where": ["code~2"]})
    assert one["result"]["total"] == 1, "a page opening on a believable day is kept"
    assert (counted["result"]["total"], newest["result"]["total"]) == (3, 2)
    assert toolkit.state["r2"]["data"]["items"][0]["recorded_date"] == "20260916"
    assert (oldest["result"]["total"], own["result"]["total"]) == (3, 3)
    assert ranked["result"]["total"] == 1
    today = today_kst().isoformat()
    left_out = (
        f"recorded_date가 오늘({today}) 이후이거나 비어 있는 1건은 원천 자료의 오기로 보고 뺐다"
    )
    assert left_out in (toolkit.footnote() or "")
    assert toolkit.asked["recorded_date_to"] == "21991231", "a day the call set is the subject's"


@pytest.mark.asyncio
async def test_the_newest_results_are_drawn_with_their_shown_columns_and_conditions(
    factory, agent_api, asker_token
) -> None:
    """A turn that ended with no answer shows its newest results: their columns and conditions.

    A ranking shows its whole row, a page its summary and what it was sorted
    by; the conditions are said in the reader's words; a result with no rows
    is not drawn.
    """
    await seed(factory, title_row("1", language_code="eng"), title_row("2"))
    toolkit = _toolkit(agent_api, asker_token)
    query = _named(toolkit)["query_entity"]
    await query.ainvoke({"entity": "title", "where": ["title~없음"]})
    await query.ainvoke({"entity": "title", "where": ["language_code=eng"], "sort": "copy_count"})
    await query.ainvoke({"entity": "title", "group_by": "language_code"})

    drawn = toolkit.last_drawn(5)

    assert [ref for ref, _, _ in drawn] == ["r2", "r3"]
    _, columns, said = drawn[0]
    assert [column["key"] for column in columns] == [
        "isbn",
        "title",
        "author",
        "branch_count",
        "copy_count",
    ]
    assert said == "본문 언어 코드 (ISO 639-2) 영어"
    _, ranked, _ = drawn[1]
    assert [column["label"] for column in ranked] == ["이름", "건수", "값"]
    assert len(toolkit.last_drawn(1)) == 1


@pytest.mark.asyncio
async def test_a_read_that_found_nothing_sets_no_subject(factory, agent_api, asker_token) -> None:
    """Measured: a condition that matched nothing was carried into the follow-up.

    A dead end is no condition of the conversation's subject; the read after
    it that found rows is.
    """
    await seed(factory, title_row("1", title="우리 역사"))
    toolkit = _toolkit(agent_api, asker_token)
    query = _named(toolkit)["query_entity"]

    await query.ainvoke({"entity": "title", "where": ["publisher~경기도"]})
    assert (toolkit.moved, toolkit.next_subject) == (False, {})
    await query.ainvoke({"entity": "title", "where": ["title~우리"]})
    assert toolkit.next_subject == {"title": "우리"}


@pytest.mark.asyncio
async def test_a_streaming_turn_sends_each_bound_page_as_it_lands(
    factory, agent_api, asker_token, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The chat's screen fills as the reads land: each bound page is a `/state/<ref>` patch."""
    await seed(factory, title_row("1"))
    sent: list[Any] = []
    monkeypatch.setattr(toolkit_module, "get_stream_writer", lambda: sent.append)
    context = TurnContext(user_id="u", conversation_id="c", turn_id="t", token=asker_token)
    executor = Executor(TOOLS, ToolStore(None), agent_api, TRACER, context)
    toolkit = Toolkit(executor, stream=True)

    await _named(toolkit)["query_entity"].ainvoke({"entity": "title"})

    [patch] = sent
    assert (patch.op, patch.path, patch.value["total"]) == ("add", "/state/r1", 1)
