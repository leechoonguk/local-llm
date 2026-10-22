"""One chat turn on the deep agent, with a scripted model: tools, state, repairs, its thread."""

from __future__ import annotations

import asyncio
import json
from typing import Any
from uuid import uuid4

import pytest
from langchain_core.exceptions import ModelAPIError, ModelRateLimitError
from langchain_core.messages import AIMessage, HumanMessage, SystemMessage, ToolMessage
from langchain_google_genai._common import GoogleGenerativeAIError
from langgraph.checkpoint.memory import InMemorySaver
from openinference.instrumentation.langchain import LangChainInstrumentor
from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.sdk.trace.export import SimpleSpanProcessor
from opentelemetry.sdk.trace.export.in_memory_span_exporter import InMemorySpanExporter
from opentelemetry.trace import Tracer
from sqlalchemy import select

from app.agent.harness.guards import ANSWER_STEP_NOTE, CLOSING_ANSWER_NOTE, CLOSING_REFUSAL
from app.agent.reads.entity import EntityCatalog
from app.agent.reads.executor import Executor, TurnContext
from app.agent.reads.store import ToolStore
from app.agent.roles import chat as chat_module
from app.agent.roles.chat import (
    MODEL_CALLS,
    SHOW_TOOL_NAME,
    UNANSWERED_RESULTS,
    UNANSWERED_SCREEN_NOTE,
    UNANSWERED_SCREEN_TITLE,
    ReportRequested,
    TurnSettled,
    TurnStep,
    run_turn,
)
from app.agent.roles.prompt import STOPPED_NOTE
from app.agent.roles.runner import AgentRunner
from app.agent.screen.place import tangled
from app.agent.screen.spec import Patch
from app.agent.tools.library import TOOLS
from app.core.exceptions import AgentAnswerMissingError, LlmUnavailableError
from app.core.llm import LlmModels
from app.models.agent.run import AgentRun
from app.models.component import Component
from tests.agent.prompts import prompt_row
from tests.agent.rows import holding_row, seed, title_row
from tests.agent.scripted import SAID_TITLE, Reply, ScriptedModel, said


LLM_ID = uuid4()

CATALOG = [
    Component(
        id=uuid4(),
        code="Table",
        kind="PRIMITIVE",
        description="표",
        props_schema={"type": "object"},
        slots=[],
    ),
    Component(
        id=uuid4(),
        code="Text",
        kind="PRIMITIVE",
        description="본문",
        props_schema={
            "type": "object",
            "properties": {"text": {"type": "string"}, "tone": {"type": "string"}},
            "required": ["text"],
        },
        slots=[],
    ),
    Component(
        id=uuid4(),
        code="Stack",
        kind="PRIMITIVE",
        description="묶음",
        props_schema={"type": "object", "properties": {"direction": {"type": "string"}}},
        slots=["default"],
    ),
    # The server's own elements: the answer's title and the footnote's divider.
    Component(
        id=uuid4(),
        code="Heading",
        kind="PRIMITIVE",
        description="제목",
        props_schema={
            "type": "object",
            "properties": {"text": {"type": "string"}, "level": {"type": "integer"}},
            "required": ["text"],
        },
        slots=[],
    ),
    Component(
        id=uuid4(),
        code="Divider",
        kind="PRIMITIVE",
        description="구분선",
        props_schema={"type": "object", "properties": {"label": {"type": "string"}}},
        slots=[],
    ),
    Component(
        id=uuid4(),
        code="Metric",
        kind="PRIMITIVE",
        description="지표",
        props_schema={"type": "object", "properties": {"label": {}}, "required": ["label"]},
        slots=[],
    ),
    Component(
        id=uuid4(),
        code="Titled",
        kind="COMPOSITE",
        description="제목 카드",
        props_schema={"type": "object", "required": ["title"]},
        slots=["default"],
        spec={
            "root": "card",
            "elements": {"card": {"type": "Card", "props": {"title": {"$param": "title"}}}},
        },
    ),
]


def _line(patch: dict[str, Any]) -> str:
    return json.dumps(patch, ensure_ascii=False) + "\n"


def _tracer() -> Tracer:
    tracer_provider = TracerProvider()
    tracer_provider.add_span_processor(SimpleSpanProcessor(InMemorySpanExporter()))
    return tracer_provider.get_tracer("t")


async def _turn(
    factory,
    agent_api,
    asker_token: str,
    model: ScriptedModel,
    store: ToolStore,
    runner: AgentRunner | None = None,
    thread: InMemorySaver | None = None,
    user_id: str = "u1",
    catalog: list[Component] = CATALOG,
) -> list[Patch | ReportRequested | TurnStep | TurnSettled]:
    tracer = _tracer()
    context = TurnContext(
        user_id=user_id, conversation_id="conv", turn_id=str(uuid4()), token=asker_token
    )
    executor = Executor(TOOLS, store, agent_api, tracer, context)
    return [
        piece
        async for piece in run_turn(
            model=model,
            llm_id=str(LLM_ID),
            executor=executor,
            agent_prompt=prompt_row("AGENT", rules="공통 규칙"),
            prompt=prompt_row(rules="채팅 규칙"),
            catalog=catalog,
            tracer=tracer,
            message="우리 책 보여줘",
            checkpointer=InMemorySaver() if thread is None else thread,
            runner=runner or AgentRunner(factory, LlmModels(), store, tracer, agent_api),
            actor="api-actor",
        )
    ]


def _patches(out: list[Patch | ReportRequested | TurnStep | TurnSettled]) -> list[Patch]:
    return [piece for piece in out if isinstance(piece, Patch)]


def _settled(out: list[Patch | ReportRequested | TurnStep | TurnSettled]) -> TurnSettled:
    settled = out[-1]
    assert isinstance(settled, TurnSettled)
    return settled


async def _seed_title(factory) -> None:
    await seed(factory, title_row(title="우리책"))


@pytest.mark.asyncio
async def test_a_tool_result_goes_to_the_screen_and_only_its_envelope_to_the_model(
    factory, agent_api, asker_token
) -> None:
    """The page lands in `/state/r1` as the tool returns; the model is told the ref, not rows.

    Only the declared tools and the control tools are offered - the harness's
    filesystem tools and `task` never reach the model. The prompt indexes the
    catalog; the schema of the components it will place is asked for in the
    same round as the data, and a code the catalog lacks is named back.
    """
    await _seed_title(factory)
    store = ToolStore(None)
    table = {"id": "t", "type": "Table", "props": '{"rows": {"$state": "/state/r1/data/items"}}'}
    words = {"id": "p", "type": "Text", "props": '{"text": "책을 찾았습니다."}'}
    stack = {"id": "s", "type": "Stack", "props": "{}", "children": ["p", "t"]}
    screen = {"title": SAID_TITLE, "root": "s", "elements": [stack, words, table]}
    model = ScriptedModel(
        replies=[
            Reply(
                pieces=["찾아볼게요.\n"],
                calls=[
                    ("query_entity", {"continues": False, "entity": "title", "limit": 3}),
                    ("describe_components", {"codes": ["Table", "Ghost"]}),
                ],
            ),
            Reply(calls=[("show_screen", screen)]),
        ]
    )

    out = await _turn(factory, agent_api, asker_token, model, store)

    entities = EntityCatalog(TOOLS).concrete()
    offered = [
        *(tool.name for tool in TOOLS if tool.name not in entities),
        "query_entity",
        "query_related",
        "entity_facets",
        "describe_entities",
        "inspect_ref",
        "describe_components",
        "request_report",
        "show_screen",
    ]
    assert [sorted(offer) for offer in model.offers] == [sorted(offered)] * 2
    replies = [json.loads(m.text) for m in model.seen[1] if isinstance(m, ToolMessage)]
    # Every tool answer is one object of the one shape.
    assert all(tuple(reply) == ("status", "tool", "ref", "result", "error") for reply in replies)
    described = next(reply["result"] for reply in replies if reply["tool"] == "describe_components")
    assert [c["code"] for c in described["components"]] == ["Table"]
    assert (described["unknown"], "Table" in described["codes"]) == (["Ghost"], True)
    assert '"props"' not in model.seen[0][0].text
    patches = _patches(out)
    state = next(p for p in patches if p.path == "/state/r1")
    assert (state.value["status"], state.value["total"]) == ("ok", 1)
    assert state.value["data"]["items"][0]["title"] == "우리책"
    answer = json.loads(next(m for m in model.seen[1] if isinstance(m, ToolMessage)).text)
    assert (answer["ref"], answer["result"]["total"], "data" in answer["result"]) == (
        "r1",
        1,
        False,
    )
    assert "title" in answer["result"]["fields"], "the row's fields are said"
    table = next(p for p in patches if p.path == "/elements/t")
    assert table.value["props"]["rows"] == {"$state": "/r1/data/items"}, "the prefix is dropped"
    # The turn ends on its answer: the screen over the data it bound, in the server's Stack.
    settled = out[-1]
    assert isinstance(settled, TurnSettled)
    # Words the model wrote beside its calls are not the answer; the screen's Text is.
    assert settled.text == f"{SAID_TITLE}\n책을 찾았습니다."
    assert settled.spec is not None and settled.spec["root"] == "_turn"
    assert settled.spec["elements"]["_turn"]["children"] == ["_title", "s"], "no footnote here"
    assert settled.spec["state"]["r1"]["data"]["items"][0]["title"] == "우리책"


@pytest.mark.asyncio
async def test_a_title_detail_reaches_the_model_and_an_unknown_id_is_named(
    factory, agent_api, asker_token
) -> None:
    """`library_get_title` is offered by name, and its one object is handed to the model.

    A detail is no entity's own read, so `query_entity` never stands for it: the
    model calls it with a row's id and reads the values - the branches and the
    two counts - in the answer itself, nothing bound. An id no row has is
    refused as `tool_id_unknown`, never a blank success.
    """
    title, _ = await seed(
        factory,
        title_row(title="우리책", copy_count=3, available_count=1),
        holding_row(available_count=1),
    )
    model = ScriptedModel(
        replies=[
            Reply(
                calls=[
                    ("library_get_title", {"library_title_id": str(title.id)}),
                    ("library_get_title", {"library_title_id": str(uuid4())}),
                ]
            ),
            Reply(calls=[("show_screen", said("대출 현황을 확인했습니다."))]),
        ]
    )

    await _turn(factory, agent_api, asker_token, model, ToolStore(None))

    assert all("library_get_title" in offer for offer in model.offers)
    found, missing = [json.loads(m.text) for m in model.seen[1] if isinstance(m, ToolMessage)]
    assert (found["status"], found["tool"]) == ("ok", "library_get_title")
    [item] = found["result"]["items"]
    assert (item["title"], item["available_branch_count"], item["unavailable_count"]) == (
        "우리책",
        1,
        2,
    )
    assert [row["branch_name"] for row in item["holdings"]] == ["중앙도서관"]
    assert (missing["status"], missing["error"]["code"]) == ("error", "tool_id_unknown")


@pytest.mark.asyncio
async def test_the_screen_is_a_typed_tool_call_streamed_as_it_lands(
    factory, agent_api, asker_token
) -> None:
    """`show_screen` is the turn's answer: a screen taken whole or not at all.

    Measured: a model with the rows in hand said "표로 보여주겠습니다" and wrote
    no patch line; a tool a schema forces is what a weak model fills. A call
    without its elements is refused by the schema; a screen with any problem
    places nothing - its valid table does not reach the wire beside a refused
    metric - and every reason comes back at once. The accepted answer ends the
    turn: no further model call is made. A table alone is a legitimate answer
    whose words are empty.
    """
    await _seed_title(factory)
    store = ToolStore(None)
    table = {"id": "t", "type": "Table", "props": '{"rows": {"$state": "/state/r1/data/items"}}'}
    bad = {"id": "m", "type": "Metric", "props": '{"value": 1}'}
    cut = {"id": "c", "type": "Metric", "props": "{label:"}
    stack = {"id": "s", "type": "Stack", "props": "{}", "children": ["t", "m", "c"]}
    broken, whole = [stack, table, bad, cut], [table]
    model = ScriptedModel(
        replies=[
            Reply(calls=[("query_entity", {"continues": False, "entity": "title", "limit": 3})]),
            Reply(calls=[("show_screen", {"title": SAID_TITLE, "root": "t"})]),
            Reply(calls=[("show_screen", {"title": SAID_TITLE, "root": "s", "elements": broken})]),
            Reply(calls=[("show_screen", {"title": SAID_TITLE, "root": "t", "elements": whole})]),
            Reply(["이 문장은 불리지 않는다"]),
        ]
    )

    out = await _turn(factory, agent_api, asker_token, model, store)

    assert len(model.seen) == 4, "the accepted answer ended the turn"
    answers = [
        json.loads([m for m in model.seen[call] if isinstance(m, ToolMessage)][-1].text)
        for call in (2, 3)
    ]
    assert [(a["tool"], a["error"]["code"]) for a in answers] == [
        ("show_screen", "tool_arguments_invalid"),
        ("show_screen", "screen_invalid"),
    ]
    assert answers[0]["error"]["problems"] == ["$: 'elements' is a required property"]
    assert answers[1]["error"]["problems"] == [
        "c: props 가 JSON 이 아니다: {label:",
        "m (Metric): 'label' is a required property",
    ]
    element_paths = [p.path for p in _patches(out) if p.path.startswith("/elements/")]
    # The accepted screen's table, then the server's title and wrapper - none of the refused one.
    assert element_paths == ["/elements/t", "/elements/_title", "/elements/_turn"]
    placed = {p.path: p.value for p in _patches(out)}
    assert placed["/elements/t"]["props"]["rows"] == {"$state": "/r1/data/items"}
    assert placed["/elements/_turn"] == {
        "type": "Stack",
        "props": {"direction": "column"},
        "children": ["_title", "t"],
    }
    assert placed["/elements/_title"]["props"] == {"text": SAID_TITLE, "level": 2}
    assert [p.value for p in _patches(out) if p.path == "/root"] == ["t", "_turn"]
    settled = out[-1]
    assert isinstance(settled, TurnSettled)
    assert settled.spec is not None and settled.spec["root"] == "_turn"
    # A table alone says nothing but its title.
    assert settled.text == SAID_TITLE


@pytest.mark.asyncio
async def test_a_stack_listing_itself_is_framed_as_the_tree_it_was_meant_to_be(
    factory, agent_api, asker_token
) -> None:
    """The measured freeze, as Qwen3.6-35B sent it: `root: "root"`, a Stack listing itself, a Table.

    The placement settled its root on the Table, but the frame listed the
    call's `root` - the self-listing Stack - and left the Table under nothing:
    the stored answer rendered down forever in the reader's tab. The frame
    lists what was placed, and what is stored is a tree holding the table.
    """
    await _seed_title(factory)
    table = {
        "id": "t1",
        "type": "Table",
        "props": json.dumps(
            {
                "columns": [{"key": "title", "label": "서명"}],
                "rows": {"$state": "/r1/data/items"},
                "total": {"$state": "/r1/total"},
            }
        ),
    }
    looped = {"children": ["root"], "id": "root", "type": "Stack"}
    model = ScriptedModel(
        replies=[
            Reply(calls=[("query_entity", {"continues": False, "entity": "title", "limit": 3})]),
            Reply(
                calls=[
                    (
                        "show_screen",
                        {"title": SAID_TITLE, "root": "root", "elements": [looped, table]},
                    )
                ]
            ),
        ]
    )

    out = await _turn(factory, agent_api, asker_token, model, ToolStore(None))

    spec = _settled(out).spec
    assert spec is not None and spec["root"] == "_turn"
    elements = spec["elements"]
    assert elements["_turn"]["children"][:2] == ["_title", "root"]
    assert elements["root"]["children"] == ["t1"]
    assert elements["t1"]["type"] == "Table"
    children = {key: element.get("children") or [] for key, element in elements.items()}
    assert tangled("_turn", children) == []
    # A `root` the placement settled elsewhere is framed where it settled, never as sent.
    ghost = {"title": SAID_TITLE, "root": "ghost", "elements": [table]}
    renamed = ScriptedModel(
        replies=[
            Reply(calls=[("query_entity", {"continues": False, "entity": "title", "limit": 3})]),
            Reply(calls=[("show_screen", ghost)]),
        ]
    )
    out = await _turn(factory, agent_api, asker_token, renamed, ToolStore(None))
    spec = _settled(out).spec
    assert spec is not None and spec["elements"]["_turn"]["children"][:2] == ["_title", "t1"]


@pytest.mark.asyncio
async def test_every_span_of_a_turn_is_filed_under_the_conversation(
    factory, agent_api, asker_token
) -> None:
    """Phoenix files a trace under its spans' `session.id`; the chat URL's `?c=` must find it.

    The LangChain instrumentor reads `session.id` off the run's metadata, and
    LangGraph puts the checkpointer's `thread_id` there - `chat:<user>:<conv>`.
    Measured: a turn's graph and model spans carried the thread, Phoenix filed
    the trace under it, and `make agent-trace c=<conv>` found no session.
    """
    await _seed_title(factory)
    exporter = InMemorySpanExporter()
    provider = TracerProvider()
    provider.add_span_processor(SimpleSpanProcessor(exporter))
    instrumentor = LangChainInstrumentor()
    instrumentor.instrument(tracer_provider=provider)
    try:
        model = ScriptedModel(replies=[Reply(calls=[("show_screen", said("안녕하세요"))])])
        await _turn(factory, agent_api, asker_token, model, ToolStore(None))
    finally:
        instrumentor.uninstrument()

    sessions = {
        str((span.attributes or {}).get("session.id"))
        for span in exporter.get_finished_spans()
        if "session.id" in (span.attributes or {})
    }
    assert sessions == {"conv"}


@pytest.mark.asyncio
async def test_refusals_and_inspect_answer_the_model(factory, agent_api, asker_token) -> None:
    """Bad arguments and an unknown ref are codes for the model; `/state` is the server's.

    `inspect_ref` hands the model a bounded look at a result it was given by
    ref, and adds nothing to the screen.
    """
    await _seed_title(factory)
    model = ScriptedModel(
        replies=[
            Reply(calls=[("query_entity", {"continues": False, "entity": "title"})]),
            Reply(
                calls=[
                    ("inspect_ref", {"ref": "r1", "limit": 1}),
                    ("inspect_ref", {"ref": "zz"}),
                    (
                        "query_entity",
                        {"continues": False, "entity": "title", "sort": "nope"},
                    ),
                    (
                        "query_entity",
                        {"continues": False, "entity": "title", "group_by": "subject_code"},
                    ),
                ]
            ),
            Reply(calls=[("show_screen", said("책입니다"))]),
        ]
    )

    out = await _turn(factory, agent_api, asker_token, model, ToolStore(None))

    answers = [json.loads(m.text) for m in model.seen[2] if isinstance(m, ToolMessage)]
    assert answers[0]["status"] == "ok" and "summary" in answers[0]["result"]
    look, unknown, refused, ranked = answers[1:]
    assert (look["result"]["total"], look["result"]["items"][0]["title"]) == (1, "우리책")
    # An unknown ref is refused with the refs there are, so the next look names one.
    assert unknown == {
        "status": "error",
        "tool": "inspect_ref",
        "ref": "zz",
        "result": None,
        "error": {"code": "tool_ref_unknown", "problems": [], "options": ["r1"]},
    }
    # Two bound calls in one reply take r2 and r3 in the order they finish.
    assert refused["error"]["code"] == "tool_arguments_invalid" and refused["ref"] in ("r2", "r3")
    assert sorted(p.path for p in _patches(out) if p.path.startswith("/state/")) == [
        "/state/r1",
        "/state/r2",
        "/state/r3",
    ]
    placed = {p.path: p.value for p in _patches(out)}
    assert placed[f"/state/{refused['ref']}"] == {
        "status": "error",
        "code": "tool_arguments_invalid",
    }
    # A ranking's whole is where the envelope showed it - beside `total`, in the state too.
    assert (ranked["result"]["total"], ranked["result"]["row_total"]) == (1, 1)
    assert ranked["result"]["fields"] == ["key", "label", "row_count", "value"]
    ranked_state = placed[f"/state/{ranked['ref']}"]
    assert (ranked_state["total"], ranked_state["row_total"]) == (1, 1)


@pytest.mark.asyncio
async def test_a_later_turn_is_told_what_earlier_turns_called_and_numbers_on(
    factory, agent_api, asker_token
) -> None:
    """The second message can say "그 중에": its thread replays the first turn, its prompt the refs.

    The conversation is the checkpointer's thread: the second turn sends its
    question alone and is given the first turn's messages before it, its call
    is `r2` - a ref the first turn already named is never reused - and the
    thread keeps both refs and the subject the bound calls set. Another
    reader's thread under the same conversation id holds none of it.
    """
    await _seed_title(factory)
    store, thread = ToolStore(None), InMemorySaver()
    await _turn(
        factory,
        agent_api,
        asker_token,
        ScriptedModel(
            replies=[
                Reply(
                    calls=[
                        (
                            "query_entity",
                            {
                                "continues": False,
                                "entity": "title",
                                "where": ["title~우리"],
                            },
                        )
                    ]
                ),
                Reply(calls=[("show_screen", said("네"))]),
            ]
        ),
        store,
        thread=thread,
    )
    later = ScriptedModel(
        replies=[
            Reply(calls=[("query_entity", {"continues": True, "entity": "title", "limit": 2})]),
            Reply(calls=[("show_screen", said("두 곳입니다"))]),
        ]
    )

    out = await _turn(factory, agent_api, asker_token, later, store, thread=thread)

    system, *rest = later.seen[0]
    assert isinstance(system, SystemMessage)
    # The common rules open the prompt, then the role's; the code appends the rest after them.
    assert system.text.startswith("공통 규칙\n\n채팅 규칙\n")
    # The earlier call is named as the model can make it again - the entity, not its tool.
    assert '"ref": "r1"' not in system.text, "the refs are the turn's context, not the prompt's"
    context = _blocks(rest[-1])[0]
    assert '"ref": "r1"' in context and 'query_entity(entity=\\"title\\"' in context
    assert _blocks(rest[-1])[1] == "우리 책 보여줘"
    assert [type(m) for m in rest] == [
        HumanMessage,
        AIMessage,
        ToolMessage,
        AIMessage,
        ToolMessage,
        HumanMessage,
    ]
    shown = json.loads(rest[4].text)
    assert (shown["tool"], shown["status"]) == ("show_screen", "ok")
    assert [p.path for p in _patches(out) if p.path.startswith("/state/")] == ["/state/r2"]
    # "그 중에": the subject the first turn set is carried by the thread into the second.
    carried = json.loads([m for m in later.seen[1] if isinstance(m, ToolMessage)][-1].text)
    assert carried["result"]["carried"] == {"title": "우리"}
    held = await thread.aget_tuple({"configurable": {"thread_id": "chat:u1:conv"}})
    assert held is not None
    assert sorted(held.checkpoint["channel_values"]["refs"]) == ["r1", "r2"]
    assert held.checkpoint["channel_values"]["subject"] == {"title": "우리"}

    stranger = ScriptedModel(replies=[Reply(calls=[("show_screen", said("처음 뵙네요"))])])
    await _turn(factory, agent_api, asker_token, stranger, store, thread=thread, user_id="u2")
    system, *rest = stranger.seen[0]
    assert '"ref": "r1"' not in "".join(_blocks(rest[-1]))
    assert [type(m) for m in rest] == [HumanMessage], "another reader's thread is their own"


@pytest.mark.asyncio
async def test_two_reads_of_one_reply_are_both_kept_in_the_thread(
    factory, agent_api, asker_token
) -> None:
    """Parallel calls of one model answer land in one superstep; neither ref is lost.

    Measured on a report when the refs were one Redis value: `r1` and `r2` were
    filed at once, the map kept `r2`, and the planner's `inspect_ref r1`
    answered `tool_ref_unknown`.
    """
    await _seed_title(factory)
    thread = InMemorySaver()
    read = ("query_entity", {"continues": False, "entity": "title"})
    model = ScriptedModel(
        replies=[
            Reply(calls=[read, read]),
            Reply(calls=[("inspect_ref", {"ref": "r1"}), ("inspect_ref", {"ref": "r2"})]),
            Reply(calls=[("show_screen", said("두 번 찾았습니다"))]),
        ]
    )

    await _turn(factory, agent_api, asker_token, model, ToolStore(None), thread=thread)

    looks = [json.loads(m.text) for m in model.seen[2][-2:]]
    assert [(look["ref"], look["status"]) for look in looks] == [("r1", "ok"), ("r2", "ok")]
    held = await thread.aget_tuple({"configurable": {"thread_id": "chat:u1:conv"}})
    assert held is not None and sorted(held.checkpoint["channel_values"]["refs"]) == ["r1", "r2"]


@pytest.mark.asyncio
async def test_an_earlier_turns_refused_answer_puts_no_later_turn_in_its_answer_step(
    factory, agent_api, asker_token
) -> None:
    """The answer step is this turn's: a screen the first turn had refused binds nothing later.

    A checkpointer thread holds every earlier turn's messages, the refused
    answer and the answer step's note among them; the next turn runs every
    tool until its own answer is refused, and is not told the note again.
    """
    await _seed_title(factory)
    thread = InMemorySaver()
    first = ScriptedModel(
        replies=[
            Reply(calls=[("show_screen", {"title": SAID_TITLE, "root": "t"})]),
            Reply(calls=[("show_screen", said("네"))]),
        ]
    )
    await _turn(factory, agent_api, asker_token, first, ToolStore(None), thread=thread)
    read = ("query_entity", {"continues": False, "entity": "title"})
    later = ScriptedModel(
        replies=[Reply(calls=[read]), Reply(calls=[("show_screen", said("또 네"))])]
    )

    await _turn(factory, agent_api, asker_token, later, ToolStore(None), thread=thread)

    note = ANSWER_STEP_NOTE.format(tool=SHOW_TOOL_NAME)
    assert note in [str(m.content) for m in first.seen[1]], "the first turn was told its step"
    ran = [m for m in later.seen[1] if isinstance(m, ToolMessage)][-1]
    assert ran.name == "query_entity" and ran.status == "success", "the later read was not refused"
    assert [str(m.content) for m in later.seen[1]].count(note) == 1, "the later turn is not told it"


@pytest.mark.asyncio
async def test_continues_is_never_required_and_carries_the_subject_only_when_said(
    factory, agent_api, asker_token
) -> None:
    """`continues` is the model's to say, never required - and false unsaid.

    Measured on conversation agent-eval-1791176299965: a first question sent no
    `continues` and its refusal cost a model call; required once a subject was
    held, it cost five more over the chat's twenty-question set. A new question
    is the common case, and its call omits it.
    """
    await _seed_title(factory)
    store, thread = ToolStore(None), InMemorySaver()
    bare = ("query_entity", {"entity": "title", "where": ["title~우리"]})
    first = ScriptedModel(replies=[Reply(calls=[bare]), Reply(calls=[("show_screen", said("네"))])])
    await _turn(factory, agent_api, asker_token, first, store, thread=thread)
    later = ScriptedModel(
        replies=[
            Reply(calls=[bare]),
            Reply(calls=[("query_entity", {"continues": True, "entity": "title"})]),
            Reply(calls=[("show_screen", said("네"))]),
        ]
    )
    await _turn(factory, agent_api, asker_token, later, store, thread=thread)

    taken, unsaid, said_on = first.seen[1][-1], later.seen[1][-1], later.seen[2][-1]
    for message in (taken, unsaid, said_on):
        assert isinstance(message, ToolMessage) and '"status": "ok"' in str(message.content)
    assert '"carried"' in str(said_on.content) and '"carried"' not in str(unsaid.content)


@pytest.mark.asyncio
async def test_a_screen_binding_an_earlier_turns_ref_carries_its_page(
    factory, agent_api, asker_token
) -> None:
    """A later turn may bind `r1`; its page is read back into this turn's state.

    Measured on conversation fc972aed: the turn that inspected an earlier
    turn's `r7` and bound it filed `state: {}`, and the reopened screen read
    "—" under 1위 제품 and an empty list. A ref no turn filed is refused, so
    the model is told before the reader sees blanks.
    """
    await _seed_title(factory)
    store, thread = ToolStore(None), InMemorySaver()
    first = ScriptedModel(
        replies=[
            Reply(calls=[("query_entity", {"continues": False, "entity": "title"})]),
            Reply(calls=[("show_screen", said("네"))]),
        ]
    )
    await _turn(factory, agent_api, asker_token, first, store, thread=thread)

    def table(ref: str) -> dict[str, Any]:
        rows = json.dumps({"rows": {"$state": f"/{ref}/data/items"}})
        element = {"id": "t", "type": "Table", "props": rows}
        return {"title": SAID_TITLE, "root": "t", "elements": [element]}

    later = ScriptedModel(
        replies=[
            Reply(calls=[("show_screen", table("r9"))]),
            Reply(calls=[("show_screen", table("r1"))]),
        ]
    )
    out = await _turn(factory, agent_api, asker_token, later, store, thread=thread)

    refusal = [m for m in later.seen[1] if isinstance(m, ToolMessage)][-1]
    assert isinstance(refusal, ToolMessage)
    assert "r9 is no result this conversation still holds" in str(refusal.content)
    assert [p.path for p in _patches(out) if p.path.startswith("/state/")] == ["/state/r1"]
    settled = out[-1]
    assert isinstance(settled, TurnSettled) and settled.spec is not None
    assert settled.spec["state"]["r1"]["data"]["items"][0]["title"] == "우리책"
    assert settled.spec["state"]["r1"]["query"]["arguments"]["publisher"] is None


@pytest.mark.asyncio
async def test_each_model_call_says_what_it_turned_to_when_that_changes(
    factory, agent_api, asker_token
) -> None:
    """A `TurnStep` per change of phase: a read, the screen composed, a refused screen resent.

    Measured (oMLX Qwen3.6-35B, 107s): after the last read at 28s the model
    wrote words, asked the catalog and sent three refused screens - 76s with
    nothing on the wire. The read's step lands before its page; the words and
    the catalog are one phase, said once; after a refused screen a read the
    answer step drops is still `revising`; the accepted screen ends the turn
    with no step of its own.
    """
    await _seed_title(factory)
    table = {"id": "t", "type": "Table", "props": '{"rows": {"$state": "/state/r1/data/items"}}'}
    bad = {"id": "m", "type": "Metric", "props": '{"value": 1}'}
    model = ScriptedModel(
        replies=[
            Reply(calls=[("query_entity", {"continues": False, "entity": "title", "limit": 3})]),
            Reply(calls=[("describe_components", {"codes": ["Table"]})]),
            Reply(["표로 보여드리겠습니다."]),
            Reply(calls=[("show_screen", {"title": SAID_TITLE, "root": "m", "elements": [bad]})]),
            Reply(calls=[("query_entity", {"continues": False, "entity": "title"})]),
            Reply(calls=[("show_screen", {"title": SAID_TITLE, "root": "t", "elements": [table]})]),
        ]
    )

    out = await _turn(factory, agent_api, asker_token, model, ToolStore(None))

    steps = [piece.phase for piece in out if isinstance(piece, TurnStep)]
    assert steps == ["reading", "answering", "revising"]
    first_page = next(
        i for i, p in enumerate(out) if isinstance(p, Patch) and p.path == "/state/r1"
    )
    assert out.index(TurnStep("reading")) < first_page, "said before the read's page lands"
    assert isinstance(out[-1], TurnSettled) and out[-1].text == SAID_TITLE


@pytest.mark.asyncio
async def test_a_read_that_leaves_only_the_closing_call_says_the_answer_is_next(
    factory, agent_api, asker_token
) -> None:
    """The last call the limit allows can only answer: the read before it says `answering`.

    Measured: the closing call wrote its screen for 48s while the line still
    said a read was running.
    """
    await _seed_title(factory)
    read = ("query_entity", {"continues": False, "entity": "title", "limit": 3})
    table = {"id": "t", "type": "Table", "props": '{"rows": {"$state": "/state/r1/data/items"}}'}
    model = ScriptedModel(
        replies=[
            *[Reply(calls=[read])] * (MODEL_CALLS - 1),
            Reply(calls=[("show_screen", {"title": SAID_TITLE, "root": "t", "elements": [table]})]),
        ]
    )

    out = await _turn(factory, agent_api, asker_token, model, ToolStore(None))

    assert [piece.phase for piece in out if isinstance(piece, TurnStep)] == [
        "reading",
        "answering",
    ]


@pytest.mark.asyncio
async def test_a_stopped_turns_question_is_named_in_the_next_turns_context_not_rewritten(
    factory, agent_api, asker_token
) -> None:
    """A turn stopped mid-run is left in the thread as asked; the next turn's context names it.

    Measured before: the next turn's model was sent the stopped question, its
    read and no answer, as a question still to answer - beside the new one.
    Marking it in place changed a message every later thinking block was made
    after (conversation 9ca9c4a4, every turn after a failed one was refused).
    A turn that ended is not named: the third turn finds the second answered.
    """
    thread = InMemorySaver()
    reached = asyncio.Event()

    async def hang() -> None:
        reached.set()
        await asyncio.Event().wait()

    read = ("query_entity", {"continues": False, "entity": "title"})
    stopped = ScriptedModel(replies=[Reply(calls=[read]), Reply(hook=hang)])
    task = asyncio.create_task(
        _turn(factory, agent_api, asker_token, stopped, ToolStore(None), thread=thread)
    )
    await reached.wait()
    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task

    later = ScriptedModel(replies=[Reply(calls=[("show_screen", said("네"))])])
    await _turn(factory, agent_api, asker_token, later, ToolStore(None), thread=thread)
    _system, *rest = later.seen[0]
    assert [type(m) for m in rest] == [HumanMessage, AIMessage, ToolMessage, HumanMessage]
    note = STOPPED_NOTE.format(question="우리 책 보여줘")
    # The stopped question is in the thread as it was asked, its context unmarked.
    assert _blocks(rest[0])[1] == "우리 책 보여줘" and note not in _blocks(rest[0])[0]
    # Not answered, but still what a follow-up's "그럼 …만" is read against:
    # measured, with the stopped question's note alone the follow-up lost its
    # 영업 중 and counted every status. This turn's context names it; the question is last.
    assert note in _blocks(rest[-1])[0].splitlines()
    assert _blocks(rest[-1])[1] == "우리 책 보여줘"

    third = ScriptedModel(replies=[Reply(calls=[("show_screen", said("또 네"))])])
    await _turn(factory, agent_api, asker_token, third, ToolStore(None), thread=thread)
    sent = [m.content for m in later.seen[0]]
    assert [m.content for m in third.seen[0]][: len(sent)] == sent, "a thread is only appended to"
    assert note not in _blocks(third.seen[0][-1])[0], "an answered turn is never named"


def _blocks(message: Any) -> list[str]:
    """The text blocks of a turn's input message: its context, then its question."""
    return [block["text"] for block in message.content]


@pytest.mark.asyncio
async def test_a_provider_failure_mid_answer_is_the_domain_error(
    factory, agent_api, asker_token, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The router turns `LlmUnavailableError` into the stream's `error` event, not a 500."""
    down = ScriptedModel(replies=[Reply(["답"], error=GoogleGenerativeAIError("quota"))])
    with pytest.raises(LlmUnavailableError):
        await _turn(factory, agent_api, asker_token, down, ToolStore(None))

    # A momentary outage is retried after a short pause, a rate limit after a
    # window's worth (the second wait); a refusal that outlasts both is the error.
    monkeypatch.setattr(chat_module, "PROVIDER_RETRY_WAIT_SECONDS", 0.001)
    answer = Reply(calls=[("show_screen", said("답"))])
    flicker = ScriptedModel(replies=[Reply(error=ModelAPIError("503")), answer])
    out = await _turn(factory, agent_api, asker_token, flicker, ToolStore(None))
    assert _settled(out).text == f"{SAID_TITLE}\n답"
    limited = ScriptedModel(replies=[Reply(error=ModelRateLimitError("429"))] * 2 + [answer])
    out = await _turn(factory, agent_api, asker_token, limited, ToolStore(None))
    assert _settled(out).text == f"{SAID_TITLE}\n답"
    outage = ScriptedModel(replies=[Reply(error=ModelAPIError("503"))] * 4)
    with pytest.raises(LlmUnavailableError):
        await _turn(factory, agent_api, asker_token, outage, ToolStore(None))

    broken = ScriptedModel(replies=[Reply(["답"], error=RuntimeError("a bug"))])
    with pytest.raises(RuntimeError):
        await _turn(factory, agent_api, asker_token, broken, ToolStore(None))

    # Measured: a MALFORMED_FUNCTION_CALL ends the turn with no content. A turn
    # its answer tool accepted nothing from is no answer, whatever it bound.
    silent = ScriptedModel(replies=[Reply([])])
    with pytest.raises(AgentAnswerMissingError):
        await _turn(factory, agent_api, asker_token, silent, ToolStore(None))


@pytest.mark.asyncio
async def test_a_long_analysis_is_filed_as_a_queued_report_and_the_turn_says_so(
    factory, agent_api, asker_token
) -> None:
    """`request_report` files the ask with its subject, and the stream names the run to follow.

    The turn does not wait for the report: the run is `QUEUED` when the turn
    ends, and the runner's queue holds its id.
    """
    store = ToolStore(None)
    runner = AgentRunner(factory, LlmModels(), store, _tracer(), agent_api)
    ask = "우리책 3년치 대출 추이를 분석한 보고서"
    subject = {"entity": "title", "where": ["title~우리책"]}
    model = ScriptedModel(
        replies=[
            Reply(calls=[("request_report", {"question": ask, "subject": subject})]),
            Reply(["보고서 작성을 시작했습니다.\n"]),
        ]
    )

    out = await _turn(factory, agent_api, asker_token, model, store, runner)

    requested = [piece for piece in out if isinstance(piece, ReportRequested)]
    assert len(requested) == 1
    async with factory() as session:
        run = (await session.execute(select(AgentRun))).scalar_one()
    assert str(run.id) == requested[0].agent_run_id
    assert (run.status, run.question, run.created_by) == ("QUEUED", ask, "api-actor")
    assert run.subject == subject
    assert (run.conversation_id, run.llm_id) == ("conv", LLM_ID)
    assert runner.queue.get_nowait() == run.id


async def test_the_last_allowed_call_is_told_it_closes_and_its_other_calls_are_refused(
    factory, agent_api, asker_token
) -> None:
    """The last call is told so by a note in the thread; any call but the screen is refused.

    Measured: a lookup that took four searches spent its fifth call on one
    more, and the reader got a blank bubble over four bound results. Measured
    on Claude Sonnet 5.5: a closing call sent fewer tools and a longer system
    prompt was refused by the API - so the request is what every call's was,
    and the note is a message of the run. Words are still asked again at the
    last call, a screen placed there ends the turn on it, and a turn that
    showed nothing is the domain error, not a success.
    """
    await _seed_title(factory)
    search = Reply(calls=[("query_entity", {"continues": False, "entity": "title", "limit": 3})])
    searches = [search] * (MODEL_CALLS - 1)
    words = Reply(["찾은 것은 이렇습니다"])
    answer = Reply(calls=[("show_screen", said("찾은 것은 이렇습니다"))])
    closing = ScriptedModel(replies=[*searches, words, answer])

    out = await _turn(factory, agent_api, asker_token, closing, ToolStore(None))

    assert len(closing.seen) == MODEL_CALLS + 1, "words alone at the close are asked again"
    assert len({tuple(offer) for offer in closing.offers}) == 1, "every call is offered the same"
    assert len({str(call[0].content) for call in closing.seen}) == 1, "and the same system prompt"
    told = CLOSING_ANSWER_NOTE.format(tool=SHOW_TOOL_NAME)
    sent = [[str(m.content) for m in call] for call in closing.seen]
    assert told in sent[MODEL_CALLS - 1] and told not in sent[MODEL_CALLS - 2]
    assert sent[-1].count(told) == 1, "told once a run"
    assert _settled(out).text == f"{SAID_TITLE}\n찾은 것은 이렇습니다"

    table = {"id": "t", "type": "Table", "props": '{"rows": {"$state": "/r1/data/items"}}'}
    show = Reply(calls=[("show_screen", {"title": SAID_TITLE, "root": "t", "elements": [table]})])
    drawn = ScriptedModel(replies=[*searches, show])
    out = await _turn(factory, agent_api, asker_token, drawn, ToolStore(None))
    settled = out[-1]
    assert isinstance(settled, TurnSettled)
    assert settled.spec is not None
    assert settled.spec["elements"]["_turn"]["children"] == ["_title", "t"]

    # Measured on gemini: the closing call answered with another tool call anyway.
    # Once a run its reads are run; after that a call runs nothing and is told
    # so, and the model is asked again as any call - that is the turn.
    last = Reply(calls=[("show_screen", said("여기까지 찾았습니다"))])
    stubborn = ScriptedModel(replies=[*([search] * (MODEL_CALLS + 1)), last])
    out = await _turn(factory, agent_api, asker_token, stubborn, ToolStore(None))
    assert len(stubborn.seen) == MODEL_CALLS + 2
    ran = [m for m in stubborn.seen[MODEL_CALLS] if isinstance(m, ToolMessage)][-1]
    assert ran.status == "success", "the closing call's one read ran"
    refusal = [m for m in stubborn.seen[-1] if isinstance(m, ToolMessage)][-1]
    assert refusal.status == "error" and CLOSING_REFUSAL in refusal.text
    assert _settled(out).text == f"{SAID_TITLE}\n여기까지 찾았습니다"

    looping = ScriptedModel(replies=[Reply(calls=[("inspect_ref", {"ref": "r1"})])] * 20)
    with pytest.raises(AgentAnswerMissingError):
        await _turn(factory, agent_api, asker_token, looping, ToolStore(None))
    # Every read was refused, so the closing call's place first went to one
    # read more; the closing call's reads ran once; the closing calls after
    # it were refused until the run's limit. Nothing was read, so nothing is
    # shown in the answer's place.
    assert len(looping.seen) == MODEL_CALLS + 3

    # A turn that read rows and closed with no answer shows the newest of them.
    reading = ScriptedModel(replies=[search] * 20)
    out = await _turn(factory, agent_api, asker_token, reading, ToolStore(None))
    assert len(reading.seen) == MODEL_CALLS + 3
    shown = _settled(out)
    assert shown.text.startswith(f"{UNANSWERED_SCREEN_TITLE}\n{UNANSWERED_SCREEN_NOTE}")
    assert shown.spec is not None
    placed = shown.spec["elements"]["unanswered"]["children"]
    assert placed[0] == "unanswered-note" and len(placed) == 1 + 2 * UNANSWERED_RESULTS
    rows = shown.spec["elements"][placed[-1]]["props"]
    assert rows["rows"] == {"$state": f"/r{MODEL_CALLS}/data/items"}
    assert "key" not in [column["key"] for column in rows["columns"]]


def test_rows_the_catalog_cannot_draw_leave_the_turn_unanswered() -> None:
    """A screen of the rows read is placed whole or not at all: with no Table, nothing is shown."""

    class Read:
        def last_drawn(self, count: int) -> list[tuple[str, list[dict[str, str]], str]]:
            return [("r1", [{"key": "title", "label": "서명"}], "")][:count]

    state = {"r1": {"status": "ok", "total": 1, "data": {"items": [{"title": "a"}]}}}
    turn = chat_module.Screen({}, TracerProvider().get_tracer("t"), state)

    assert chat_module._unanswered_screen(turn, Read()) is None  # type: ignore[arg-type]


@pytest.mark.asyncio
async def test_a_call_to_a_tool_never_offered_is_refused_not_run(
    factory, agent_api, asker_token
) -> None:
    """Hiding a harness tool from the model is not enough: its call must not run.

    The harness mounts `task` (a general-purpose subagent with every tool) and
    the filesystem tools on every deep agent. A model that names one anyway -
    from memory of other agents - would reach them through the tool node; it
    is answered with a refusal instead, and no subagent ever starts.
    """
    model = ScriptedModel(
        replies=[
            Reply(
                calls=[
                    ("task", {"description": "x", "subagent_type": "general-purpose"}),
                    ("write_file", {"file_path": "/a.txt", "content": "x"}),
                ]
            ),
            Reply(calls=[("show_screen", said("끝"))]),
        ]
    )

    await _turn(factory, agent_api, asker_token, model, ToolStore(None))

    answers = [m for m in model.seen[1] if isinstance(m, ToolMessage)]
    assert [(m.name, m.status) for m in answers] == [("task", "error"), ("write_file", "error")]
    assert len(model.seen) == 2, "no subagent model call was made"


@pytest.mark.asyncio
async def test_a_turn_files_one_report_however_often_the_model_asks(
    factory, agent_api, asker_token
) -> None:
    """A turn queues one run; an ask refused for its subject files nothing and does not count.

    The subject is checked as a `query_entity` call is: an ask without one, or
    with a condition no column of its entity takes, is refused with what to
    change - measured: an ask whose question had lost its registry entry counted
    the whole ledger. The corrected ask files the run; one more is refused.
    """
    store = ToolStore(None)
    runner = AgentRunner(factory, LlmModels(), store, _tracer(), agent_api)
    question = "우리책 분석"
    good = {"entity": "title", "where": ["title~우리책"]}
    model = ScriptedModel(
        replies=[
            Reply(calls=[("request_report", {"question": question})]),
            Reply(
                calls=[
                    (
                        "request_report",
                        {"question": question, "subject": {"entity": "title", "where": ["x=1"]}},
                    )
                ]
            ),
            Reply(calls=[("request_report", {"question": question, "subject": good})]),
            Reply(calls=[("request_report", {"question": question, "subject": good})]),
            Reply(["시작했습니다."]),
        ]
    )

    out = await _turn(factory, agent_api, asker_token, model, store, runner)

    assert len([piece for piece in out if isinstance(piece, ReportRequested)]) == 1
    answers = [
        json.loads(message.text) for message in model.seen[4] if isinstance(message, ToolMessage)
    ]
    assert [(a["status"], (a["error"] or {}).get("code")) for a in answers] == [
        ("error", "tool_arguments_invalid"),
        ("error", "tool_arguments_invalid"),
        ("ok", None),
        ("error", "agent_report_filed"),
    ]
    assert "x" in answers[1]["error"]["problems"][0]
    async with factory() as session:
        [run] = (await session.execute(select(AgentRun))).scalars().all()
    assert run.subject == good


@pytest.mark.asyncio
async def test_a_screen_that_binds_nothing_still_carries_the_footnote(
    factory, agent_api, asker_token
) -> None:
    """The footnote follows the results the turn read, not what the screen binds.

    Measured on a ranking follow-up, one of two runs: the model answered a
    ranking's total in one sentence and bound nothing, so the screen said
    neither the years it summed - and `end.text` failed the
    eval's `says`. The server's Stack holds the model's tree first and the
    footnote last, and the words of both are the transcript's text.
    """
    await seed(factory, title_row(published_year="2025", copy_count=10))
    ranked = {"entity": "title", "group_by": "subject_code", "measure": "copy_count"}
    model = ScriptedModel(
        replies=[
            Reply(calls=[("query_entity", {"continues": False, **ranked})]),
            Reply(calls=[("show_screen", said("총 10권 입니다"))]),
        ]
    )

    out = await _turn(factory, agent_api, asker_token, model, ToolStore(None))

    settled = _settled(out)
    assert settled.spec is not None
    assert settled.spec["elements"]["_turn"]["children"] == ["_title", "t", "_rule", "_footnote"]
    footnote = settled.spec["elements"]["_footnote"]
    assert footnote["type"] == "Text" and footnote["props"]["tone"] == "secondary"
    assert footnote["props"]["text"] == "※ 집계 기간 2025년"
    words = f"{SAID_TITLE}\n총 10권 입니다\n{footnote['props']['text']}"
    assert settled.text == words


@pytest.mark.asyncio
async def test_the_servers_element_ids_are_refused_to_the_model(
    factory, agent_api, asker_token
) -> None:
    """The Stack and the footnote are the server's ids: a model's element under one is refused.

    Were it placed, the server's own element would overwrite it (or be
    overwritten) and the screen would lose the model's tree or the footnote.
    """
    taken = {"id": "_turn", "type": "Text", "props": '{"text":"x"}'}
    model = ScriptedModel(
        replies=[
            Reply(
                calls=[("show_screen", {"title": SAID_TITLE, "root": "_turn", "elements": [taken]})]
            ),
            Reply(calls=[("show_screen", said("네"))]),
        ]
    )

    out = await _turn(factory, agent_api, asker_token, model, ToolStore(None))

    refusal = json.loads([m for m in model.seen[1] if isinstance(m, ToolMessage)][-1].text)
    assert refusal["error"]["code"] == "screen_invalid"
    assert refusal["error"]["problems"] == ["_turn: 서버가 쓰는 id 다 - 다른 id 를 쓴다"]
    assert _settled(out).text == f"{SAID_TITLE}\n네"


@pytest.mark.asyncio
async def test_a_server_element_the_catalog_lacks_is_refused_not_dropped(
    factory, agent_api, asker_token
) -> None:
    """A disabled Stack row would leave the screen rootless; the answer is refused instead.

    `Screen` drops a type the catalog lacks without a word, so without this
    the turn would be accepted and filed with no screen at all. The operator
    is told which row to enable through the problem the model is sent.
    """
    without_stack = [component for component in CATALOG if component.code != "Stack"]
    model = ScriptedModel(replies=[Reply(calls=[("show_screen", said("네"))])] * 2)

    with pytest.raises(AgentAnswerMissingError):
        await _turn(factory, agent_api, asker_token, model, ToolStore(None), catalog=without_stack)

    refusal = json.loads([m for m in model.seen[1] if isinstance(m, ToolMessage)][-1].text)
    assert refusal["error"]["code"] == "screen_invalid"
    assert refusal["error"]["problems"] == [
        "_turn: 서버 요소의 컴포넌트가 카탈로그에 없다 - 운영자가 켜야 한다"
    ]
