"""The guards every role carries: each middleware on its own, on both paths."""

from __future__ import annotations

import asyncio
import json
from typing import Any

import pytest
from langchain.agents.middleware import ModelRequest, ModelResponse
from langchain.agents.middleware.types import ToolCallRequest
from langchain_core.messages import AIMessage, HumanMessage, SystemMessage, ToolMessage
from langgraph.types import Command
from openinference.instrumentation import get_attributes_from_context

from app.agent.harness.answer import (
    NOT_OFFERED_CODE,
    UNREAD_CLAIM,
    answered,
    dumps,
    hand_back,
    refused,
)
from app.agent.harness.guards import (
    ANSWER_REMINDER,
    ANSWER_STEP_MARK,
    ANSWER_STEP_NOTE,
    CLOSING_ANSWER_NOTE,
    CLOSING_KEY,
    CLOSING_MARK,
    CLOSING_NOTE,
    CLOSING_READ_KEY,
    CLOSING_REFUSAL,
    INSTRUCTION_KEY,
    INSTRUCTION_NAME,
    STEP_MARK,
    STEP_NOTE,
    STEP_TOOLS_KEY,
    AnswersThrough,
    ClosingCall,
    OfferedTools,
    PromptStamp,
    UniformAnswers,
    _decoded,
)
from app.agent.harness.role import Steps
from app.core.tracing import traced_llm
from tests.agent.prompts import prompt_row
from tests.agent.scripted import ScriptedModel
from tests.agent.stubs import ECHO, SHOW


def _everything(state: Any) -> frozenset[str]:
    """What every step of these guards offers: the tool and the answer."""
    return frozenset({"echo", "show"})


def _closing_request(calls: int, *messages: Any, answer: Any = None) -> ModelRequest:
    """The request of a run's call number `calls` with the thread so far."""
    state: Any = {"messages": list(messages), "run_model_call_count": calls}
    return ModelRequest(
        model=ScriptedModel(replies=[]),
        messages=list(messages),
        system_message=SystemMessage(content="s"),
        tools=[ECHO],
        response_format=answer,
        state=state,
    )


def _call_request(name: str, *messages: Any) -> ToolCallRequest:
    """The tool node's request to run `name` after the thread `messages`."""
    state: Any = {"messages": list(messages)}
    return ToolCallRequest(
        tool_call={"name": name, "args": {}, "id": "c1"},
        tool=None,
        state=state,
        runtime=None,  # type: ignore[arg-type]
    )


@pytest.mark.asyncio
async def test_the_closing_call_is_told_it_closes_and_its_calls_are_refused_on_both_paths() -> None:
    """The closing call is sent what every call was, told by a note, and its calls are refused.

    Measured on Claude Sonnet 5.5 (conversation 9ca9c4a4): a closing call
    with `tools` cut and the note in `system` was refused by the API, so the
    request is untouched and the note is a message of the run, added once.
    `invoke` and `ainvoke` share `_closing`.
    """
    closing = ClosingCall(model_calls=3, answer=None, offered=_everything)
    seen: list[ModelRequest] = []

    def handler(request: ModelRequest) -> ModelResponse:
        seen.append(request)
        call = {"name": "echo", "args": {}, "id": "c1"}
        return ModelResponse(result=[AIMessage(content="끝", tool_calls=[call])])

    async def ahandler(request: ModelRequest) -> ModelResponse:
        return handler(request)

    early = _closing_request(0)
    assert closing.before_model(early.state, None) is None  # type: ignore[arg-type]
    reply = closing.wrap_model_call(early, handler).result[0]
    assert CLOSING_KEY not in reply.additional_kwargs

    last = _closing_request(2)
    noted = closing.before_model(last.state, None)  # type: ignore[arg-type]
    assert noted is not None
    [note] = noted["messages"]
    assert isinstance(note, HumanMessage) and note.name == INSTRUCTION_NAME
    assert note.content == CLOSING_NOTE
    assert note.additional_kwargs == {INSTRUCTION_KEY: CLOSING_MARK}
    # Told once a run: the next closing call finds the note in the thread.
    assert await closing.abefore_model(_closing_request(3, note).state, None) is None  # type: ignore[arg-type]

    sync_reply = closing.wrap_model_call(last, handler).result[0]
    async_reply = (await closing.awrap_model_call(last, ahandler)).result[0]
    assert [r.tools for r in seen[1:]] == [[ECHO], [ECHO]]
    assert [r.system_message for r in seen[1:]] == [last.system_message] * 2
    assert sync_reply.additional_kwargs[CLOSING_KEY] is True
    assert async_reply.additional_kwargs[CLOSING_KEY] is True

    # Its call is refused in the tool node with the closing's reason, on both paths.
    thread = (note, sync_reply)
    for refusal in (
        closing.wrap_tool_call(_call_request("echo", *thread), lambda r: "ran"),  # type: ignore[arg-type,return-value]
        await closing.awrap_tool_call(_call_request("echo", *thread), _ran),  # type: ignore[arg-type]
    ):
        assert isinstance(refusal, ToolMessage) and refusal.status == "error"
        assert json.loads(str(refusal.content))["error"] == {
            "code": NOT_OFFERED_CODE,
            "problems": [CLOSING_REFUSAL],
            "options": [],
        }
    # A call after an ordinary reply runs.
    ordinary = AIMessage(content="", tool_calls=[])
    assert closing.wrap_tool_call(_call_request("echo", ordinary), lambda r: "ran") == "ran"  # type: ignore[arg-type,return-value,comparison-overlap]


async def _ran(request: ToolCallRequest) -> str:
    return "ran"


def test_a_role_with_an_answer_is_told_to_close_through_it_and_refused_every_other_call() -> None:
    """The closing note names the answer, and the refusal names it as the one call left.

    Measured on oMLX Qwen3.6-35B: offered nothing on its last call, the chat
    wrote `<tool_call><function=show_screen>…` as prose five turns out of
    eighteen. A step that does not offer the answer closes in words.
    """
    offered = {"echo", "show"}
    closing = ClosingCall(model_calls=2, answer="show", offered=lambda state: frozenset(offered))
    last = _closing_request(1, answer=SHOW.strategy)

    noted = closing.before_model(last.state, None)  # type: ignore[arg-type]
    assert noted is not None
    assert noted["messages"][0].content == CLOSING_ANSWER_NOTE.format(tool="show")

    both = AIMessage(
        content="",
        tool_calls=[
            {"name": "echo", "args": {}, "id": "c1"},
            {"name": "show", "args": {}, "id": "c2"},
        ],
    )

    def handler(request: ModelRequest) -> ModelResponse:
        assert request.response_format is not None and request.tools == [ECHO]
        return ModelResponse(result=[both])

    reply = closing.wrap_model_call(last, handler).result[0]
    refusal = closing.wrap_tool_call(_call_request("echo", reply), lambda r: "ran")  # type: ignore[arg-type]
    assert isinstance(refusal, ToolMessage)
    assert json.loads(str(refusal.content))["error"]["options"] == ["show"]

    # The step does not offer the answer: closing in words, nothing to name.
    offered.discard("show")
    wordy = closing.before_model(last.state, None)  # type: ignore[arg-type]
    assert wordy is not None and wordy["messages"][0].content == CLOSING_NOTE
    refusal = closing.wrap_tool_call(_call_request("echo", reply), lambda r: "ran")  # type: ignore[arg-type]
    assert isinstance(refusal, ToolMessage)
    assert json.loads(str(refusal.content))["error"]["options"] == []


@pytest.mark.asyncio
async def test_a_role_with_an_answer_must_call_and_is_reminded_when_it_speaks() -> None:
    """Every call is made to call a tool; words alone are asked again, an accepted answer is not.

    Measured on oMLX Qwen3.6-35B: three chat turns ended in words before ever
    calling `show_screen`. Both paths answer alike.
    """
    guard = AnswersThrough("show", lambda state: frozenset({"echo", "show"}))
    seen: list[ModelRequest] = []

    def handler(request: ModelRequest) -> ModelResponse:
        seen.append(request)
        return ModelResponse(result=[AIMessage(content="")])

    async def ahandler(request: ModelRequest) -> ModelResponse:
        return handler(request)

    request = ModelRequest(
        model=ScriptedModel(replies=[]),
        messages=[],
        system_message=None,
        tools=[ECHO],
        state={},  # type: ignore[typeddict-item]
    )
    guard.wrap_model_call(request, handler)
    await guard.awrap_model_call(request, ahandler)
    assert [r.tool_choice for r in seen] == ["any", "any"]

    worded: Any = {"messages": [AIMessage(content="표로 보여드릴게요")]}
    call = {"name": "echo", "args": {}, "id": "c"}
    called: Any = {"messages": [AIMessage(content="", tool_calls=[call])]}
    reminded = guard.after_model(worded, None)  # type: ignore[arg-type]
    assert reminded is not None and reminded["jump_to"] == "model"
    [reminder] = reminded["messages"]
    assert reminder.content == ANSWER_REMINDER.format(tool="show")
    assert reminder.name == INSTRUCTION_NAME
    assert await guard.aafter_model(called, None) is None  # type: ignore[arg-type]
    settled: Any = {**worded, "structured_response": {"text": "답"}}
    assert guard.after_model(settled, None) is None, "an accepted answer needs no reminder"  # type: ignore[arg-type]


@pytest.mark.asyncio
async def test_once_the_answer_refused_the_role_is_told_to_give_it_and_refused_the_rest() -> None:
    """After a refused answer the role is told once and refused the rest; the request is the same.

    Measured on oMLX Qwen3.6-35B: after a refused screen, five turns of
    eighteen spent their calls on more reads and ran out before answering.
    Before any answer - or after one an earlier turn of the thread refused, or
    while the step does not offer it - every tool runs as usual.
    """
    offered = {"echo", "show"}
    guard = AnswersThrough("show", lambda state: frozenset(offered))
    seen: list[ModelRequest] = []

    def handler(request: ModelRequest) -> ModelResponse:
        seen.append(request)
        return ModelResponse(result=[AIMessage(content="")])

    refusal = ToolMessage(content="{}", tool_call_id="c0", name="show", status="error")
    accepted = ToolMessage(content="{}", tool_call_id="c0", name="show")

    def request(messages: list[Any], run_from: int = 0) -> ModelRequest:
        state: Any = {"messages": messages, "run_from": run_from}
        return ModelRequest(
            model=ScriptedModel(replies=[]),
            messages=[],
            system_message=None,
            tools=[ECHO],
            response_format=SHOW.strategy,
            state=state,
        )

    stages = [
        request([]),
        request([refusal]),
        request([refusal, HumanMessage(content="다음 턴")], run_from=1),
        request([accepted]),
    ]
    for each in stages:
        guard.wrap_model_call(each, handler)
    # The answer's refusal changes what the model is told, never what it is sent.
    assert [r.tools for r in seen] == [[ECHO]] * 4
    assert [r.response_format for r in seen] == [SHOW.strategy] * 4

    noted = [await guard.abefore_model(each.state, None) for each in stages]  # type: ignore[arg-type]
    assert [n is not None for n in noted] == [False, True, False, False]
    [step] = (noted[1] or {})["messages"]
    assert step.content == ANSWER_STEP_NOTE.format(tool="show") and step.name == INSTRUCTION_NAME
    assert step.additional_kwargs == {INSTRUCTION_KEY: ANSWER_STEP_MARK}
    # Told once a run: with the note in the thread, the next call is told nothing.
    assert guard.before_model({"messages": [refusal, step]}, None) is None  # type: ignore[arg-type]

    ran: list[str] = []

    async def run(r: ToolCallRequest) -> ToolMessage:
        ran.append(r.tool_call["name"])
        return ToolMessage(content="ran", tool_call_id="c1")

    off = await guard.awrap_tool_call(_call_request("echo", refusal), run)
    assert isinstance(off, ToolMessage) and json.loads(str(off.content))["error"] == {
        "code": "tool_not_offered",
        "problems": [],
        "options": ["show"],
    }
    await guard.awrap_tool_call(_call_request("echo"), run)
    # A step that does not offer the answer is in no answer step.
    offered.discard("show")
    await guard.awrap_tool_call(_call_request("echo", refusal), run)
    assert ran == ["echo", "echo"]
    # The synchronous path, which `invoke` takes, refuses the same way.
    offered.add("show")
    sync_off = guard.wrap_tool_call(_call_request("echo", refusal), lambda r: r)  # type: ignore[arg-type,return-value]
    assert isinstance(sync_off, ToolMessage) and sync_off.status == "error"
    assert guard.wrap_tool_call(_call_request("echo"), lambda r: "ran") == "ran"  # type: ignore[arg-type,return-value,comparison-overlap]
    assert guard.before_model(stages[1].state, None) is not None  # type: ignore[arg-type]


@pytest.mark.asyncio
async def test_a_model_call_is_stamped_with_its_prompt_row_beside_the_llm_row() -> None:
    """Both paths add the row and version to the metadata; the `llm_id` already there stays.

    `using_metadata` replaces the whole dict: set rather than added, the stamp
    dropped `llm_id`, and the model row's own call log lost every agent call.
    """
    row = prompt_row("REPORT", version=4)
    stamp = PromptStamp(row)
    seen: list[dict[str, Any]] = []

    def handler(request: Any) -> str:
        seen.append(dict(get_attributes_from_context()))
        return "answered"

    async def ahandler(request: Any) -> str:
        return handler(request)

    with traced_llm("llm-1"):
        assert stamp.wrap_model_call(object(), handler) == "answered"  # type: ignore[arg-type]
        assert await stamp.awrap_model_call(object(), ahandler) == "answered"  # type: ignore[arg-type]

    expected = {"llm_id": "llm-1", "agent_prompt_id": str(row.id), "agent_prompt_version": 4}
    assert [json.loads(context["metadata"]) for context in seen] == [expected, expected]


@pytest.mark.asyncio
async def test_a_tool_mounted_as_a_provider_dict_is_filtered_by_its_name() -> None:
    """A provider-native tool arrives as a dict, not a tool object; its name still decides."""
    seen: list[list[Any]] = []

    class _Request:
        tools: list[Any] = [ECHO, {"name": "web_search"}, {"name": "echo_dict"}]
        state: dict[str, Any] = {}
        response_format: Any = None

        def override(self, *, tools: list[Any]) -> _Request:
            seen.append(tools)
            return self

    async def handler(request: Any) -> str:
        return "answered"

    offer = OfferedTools(["echo", "echo_dict"])
    assert await offer.awrap_model_call(_Request(), handler) == "answered"  # type: ignore[arg-type]
    # The synchronous path, which `invoke` takes, narrows the same way.
    assert offer.wrap_model_call(_Request(), lambda request: "sync") == "sync"  # type: ignore[arg-type]
    assert seen == [[ECHO, {"name": "echo_dict"}]] * 2


@pytest.mark.asyncio
async def test_a_steps_offer_carries_every_steps_tools_and_tells_the_model_its_own() -> None:
    """Every request has the tools of every step; the step is told its names as it changes.

    A request cut per step changed the prefix every replayed thinking block
    is bound to (measured on conversation 9ca9c4a4), so the cut is the note's
    and the refusal's, never the request's. A static offer has no step to tell.
    """
    seen: list[list[Any]] = []

    class _Request:
        tools: list[Any] = [ECHO, {"name": "echo_dict"}, {"name": "web_search"}]
        state: dict[str, Any] = {}
        response_format: Any = object()

        def override(self, *, tools: list[Any]) -> _Request:
            seen.append(tools)
            return self

    async def handler(request: Any) -> str:
        return "answered"

    def step(state: Any) -> list[str]:
        return ["echo_dict"] if state.get("planned") else ["echo"]

    stepped = OfferedTools(Steps(tools=["echo", "echo_dict"], step=step))
    first, planned = _Request(), _Request()
    planned.state = {"planned": True}
    await stepped.awrap_model_call(first, handler)  # type: ignore[arg-type]
    await stepped.awrap_model_call(planned, handler)  # type: ignore[arg-type]
    assert seen == [[ECHO, {"name": "echo_dict"}]] * 2
    assert stepped.names({}) == frozenset({"echo"})
    assert stepped.names({"planned": True}) == frozenset({"echo_dict"})

    # The model is told the step's tools when they change, once, as a message of the run.
    begun: Any = {"messages": []}
    note = stepped.before_model(begun, None)  # type: ignore[arg-type]
    assert note is not None
    [told] = note["messages"]
    assert isinstance(told, HumanMessage) and told.name == INSTRUCTION_NAME
    assert told.content == STEP_NOTE.format(tools="echo")
    assert told.additional_kwargs == {INSTRUCTION_KEY: STEP_MARK, STEP_TOOLS_KEY: ["echo"]}
    assert await stepped.abefore_model({"messages": [told]}, None) is None  # type: ignore[arg-type]
    changed: Any = {"messages": [told], "planned": True}
    again = await stepped.abefore_model(changed, None)  # type: ignore[arg-type]
    assert again is not None
    assert again["messages"][0].additional_kwargs[STEP_TOOLS_KEY] == ["echo_dict"]
    assert OfferedTools(["echo"]).before_model(begun, None) is None  # type: ignore[arg-type]

    # A call outside the step is refused, naming the step's tools.
    call = ToolCallRequest(
        tool_call={"name": "echo_dict", "args": {}, "id": "c1"},
        tool=None,
        state={"messages": []},  # type: ignore[arg-type]
        runtime=None,  # type: ignore[arg-type]
    )
    off = await stepped.awrap_tool_call(call, lambda r: "ran")  # type: ignore[arg-type,return-value]
    assert isinstance(off, ToolMessage)
    assert json.loads(str(off.content))["error"]["options"] == ["echo"]


def test_a_call_outside_the_offer_is_answered_with_an_error_on_both_paths() -> None:
    """The refusal never reaches the handler; an offered call passes through untouched."""

    class _Call:
        state: dict[str, Any] = {}

        def __init__(self, name: str) -> None:
            self.tool_call = {"name": name, "id": "c1", "args": {}}

    offer = OfferedTools(["echo"])
    ran: list[str] = []

    def handler(request: Any) -> str:
        ran.append(request.tool_call["name"])
        return "ran"

    refused = offer.wrap_tool_call(_Call("task"), handler)  # type: ignore[arg-type]
    passed = offer.wrap_tool_call(_Call("echo"), handler)  # type: ignore[arg-type]

    assert (getattr(refused, "status", None), passed, ran) == ("error", "ran", ["echo"])
    # The refusal names what there is: the model picks from it on its next call.
    assert json.loads(str(getattr(refused, "content", ""))) == {
        "status": "error",
        "tool": "task",
        "ref": None,
        "result": None,
        "error": {"code": "tool_not_offered", "problems": [], "options": ["echo"]},
    }


class _Named:
    """A tool call request as a middleware reads it: the call's name and id."""

    def __init__(self, name: str) -> None:
        self.tool_call = {"name": name, "id": "c1", "args": {}}


@pytest.mark.asyncio
async def test_every_tool_answer_the_model_reads_is_the_one_shape() -> None:
    """A harness tool's sentence, a failed message and a plan update all read as one shape.

    The name is the call's - `task`'s message carries none. `write_todos`
    answers a sentence beside the plan it stored: the model reads the plan
    under `result.todos`. A framework's failed text is a `tool_failed`
    refusal. An answer already in the shape is left as it is, and a command
    that carries no update of its own passes through.
    """
    uniform = UniformAnswers()
    shaped = '{"status": "ok", "tool": "echo", "ref": null, "result": {}, "error": null}'
    todos = [{"content": "업체 찾기", "status": "pending"}]
    plan = Command(
        update={
            "todos": todos,
            "messages": [ToolMessage("Updated todo list", tool_call_id="c1")],
        }
    )
    outcomes: list[tuple[str, Any]] = [
        ("echo", ToolMessage("done", tool_call_id="c2")),
        ("echo", ToolMessage("boom", tool_call_id="c3", status="error")),
        ("echo", ToolMessage(shaped, tool_call_id="c4")),
        ("write_todos", plan),
        ("echo", Command(goto="__end__")),
    ]

    async def answer(outcome: Any) -> Any:
        return outcome

    results: list[Any] = [
        uniform.wrap_tool_call(_Named(name), lambda _, o=o: o)  # type: ignore[arg-type]
        for name, o in outcomes
    ]
    assert [
        await uniform.awrap_tool_call(_Named(name), lambda _, o=o: answer(o))  # type: ignore[arg-type]
        for name, o in outcomes
    ] == results
    text, failed, kept, planned, passed = results
    assert json.loads(text.text) == {
        "status": "ok",
        "tool": "echo",
        "ref": None,
        "result": {"text": "done"},
        "error": None,
    }
    assert json.loads(failed.text)["error"] == {
        "code": "tool_failed",
        "problems": ["boom"],
        "options": [],
    }
    assert kept.text == shaped
    [message] = planned.update["messages"]
    assert (message.name, json.loads(message.text)["result"]) == ("write_todos", {"todos": todos})
    assert planned.update["todos"] == todos
    assert passed is outcomes[-1][1]


@pytest.mark.asyncio
async def test_a_subagents_hand_back_is_the_answers_it_was_given_beside_its_note() -> None:
    """`task` answers the refs its subagent bound, in order, and its last words as `note`.

    Two collectors run at once, as a planner's parallel `task` calls do: each
    hand-back holds only its own subagent's answers. An answer naming no ref -
    a description of what may be asked - stays the subagent's.
    """
    uniform = UniformAnswers()

    async def collector(refs: list[str], note: str) -> Command[Any]:
        for ref in refs:
            await asyncio.sleep(0)
            # The subagent's tool calls run in tasks of their own under the `task` call.
            await asyncio.create_task(_given(answered("query_entity", {"total": 1}, ref=ref)))
        hand_back(answered("describe_entities", {"entities": {}}))
        return Command(update={"messages": [ToolMessage(note, tool_call_id="t")]})

    task: Any = _Named("task")
    outcomes: tuple[Any, ...] = await asyncio.gather(
        uniform.awrap_tool_call(task, lambda _: collector(["r1", "r3"], "A")),
        uniform.awrap_tool_call(task, lambda _: collector(["r2"], "B")),
    )

    handed = [json.loads(outcome.update["messages"][0].text) for outcome in outcomes]
    assert [(h["tool"], h["status"], h["result"]["note"]) for h in handed] == [
        ("task", "ok", "A"),
        ("task", "ok", "B"),
    ]
    assert [[r["ref"] for r in h["result"]["results"]] for h in handed] == [["r1", "r3"], ["r2"]]
    # The synchronous path hands back the same shape.

    def bound_once(_: Any) -> Command[Any]:
        hand_back(answered("query_entity", {"total": 2}, ref="r4"))
        return Command(update={"messages": [ToolMessage("C", tool_call_id="t")]})

    synced: Any = uniform.wrap_tool_call(task, bound_once)
    [message] = synced.update["messages"]
    result = json.loads(message.text)["result"]
    assert ([r["ref"] for r in result["results"]], result["note"]) == (["r4"], "C")


async def _given(answer: dict[str, Any]) -> None:
    hand_back(answer)


def test_a_screen_refused_for_claims_alone_does_not_put_the_run_in_its_answer_step() -> None:
    """Measured: "영업 중인 곳 2,979개" was a total read without the status it named.

    Its fix is a read - so a refusal whose every problem is a claim no result
    holds is not told the answer step's note and its reads still run; one with
    any other problem is.
    """
    guard = AnswersThrough("show", lambda state: frozenset({"echo", "show"}))

    def refusal(*problems: str) -> ToolMessage:
        content = dumps(refused("show", "screen_invalid", problems=list(problems)))
        return ToolMessage(content=content, tool_call_id="c0", name="show", status="error")

    claim = f"{UNREAD_CLAIM} - x: '영업중' 라고 썼지만"
    claims_only: Any = {"messages": [refusal(claim)]}
    with_more: Any = {"messages": [refusal(claim, "t: id 가 두 번 쓰였다")]}

    assert guard.before_model(claims_only, None) is None
    assert guard.before_model(with_more, None) is not None
    read = ToolCallRequest(
        tool_call={"name": "echo", "args": {}, "id": "c1"},
        tool=None,
        state=claims_only,
        runtime=None,  # type: ignore[arg-type]
    )
    assert guard.wrap_tool_call(read, lambda r: "ran") == "ran"  # type: ignore[arg-type,return-value,comparison-overlap]


def test_the_closing_call_gives_its_place_to_one_read_when_the_last_reads_found_nothing() -> None:
    """Measured: the closing call wrote `status=ACTIVE` five times as calls nothing ran.

    The last reads all empty or refused, the last allowed call is an ordinary
    one, and the one after it closes; a found row, a refused answer, or a
    role that answers in words keeps the close where it was.
    """

    def handler(request: ModelRequest) -> ModelResponse:
        return ModelResponse(result=[AIMessage(content="", tool_calls=[_show_call()])])

    def told(name: str, total: int | None) -> ToolMessage:
        answer = (
            refused(name, "tool_arguments_invalid")
            if total is None
            else answered(name, {"total": total})
        )
        return ToolMessage(content=dumps(answer), tool_call_id="c", name=name)

    def request(calls: int, *messages: Any) -> ModelRequest:
        state: Any = {"messages": list(messages), "run_model_call_count": calls}
        return ModelRequest(
            model=ScriptedModel(replies=[]),
            messages=[],
            system_message=SystemMessage(content="s"),
            tools=[ECHO],
            response_format=SHOW.strategy,
            state=state,
        )

    def closed(guard: ClosingCall, each: ModelRequest) -> bool:
        reply = guard.wrap_model_call(each, handler).result[0]
        return bool(reply.additional_kwargs.get(CLOSING_KEY))

    empty = (AIMessage(content=""), told("echo", 0), told("echo", None), HumanMessage(content="."))
    guard = ClosingCall(model_calls=3, answer="show", offered=_everything)
    marks = [
        closed(guard, each)
        for each in (
            request(2, *empty),
            request(3, *empty),
            request(2, told("echo", 4)),
            request(2, told("show", None)),
        )
    ]
    wordy = ClosingCall(model_calls=3, answer=None, offered=_everything)
    marks.append(closed(wordy, request(2, *empty)))

    # The role that answers in words closed at once; the empty reads deferred only the answer's.
    assert marks == [False, True, True, True, True]


def _show_call() -> Any:
    return {"name": "show", "args": {}, "id": "s1"}


def test_a_closing_reply_of_reads_has_them_run_once_a_run() -> None:
    """Measured: a closing call sent the read that answers the question on every closing call.

    Once a run its reads run, marked, and the answer step lets them through;
    the next closing reply of reads is refused in the tool node, naming the
    answer as the one call left.
    """
    closing = ClosingCall(model_calls=1, answer="show", offered=_everything)
    guard = AnswersThrough("show", _everything)
    read = {"name": "echo", "args": {}, "id": "e1"}

    def request(*messages: Any) -> ModelRequest:
        state: Any = {"messages": list(messages), "run_model_call_count": 1}
        return ModelRequest(
            model=ScriptedModel(replies=[]),
            messages=[],
            system_message=SystemMessage(content="s"),
            tools=[ECHO],
            response_format=SHOW.strategy,
            state=state,
        )

    def reading(request: ModelRequest) -> ModelResponse:
        return ModelResponse(result=[AIMessage(content="", tool_calls=[dict(read)])])

    def call(*messages: Any) -> ToolCallRequest:
        return ToolCallRequest(
            tool_call=dict(read),  # type: ignore[arg-type]
            tool=None,
            state={"messages": list(messages)},  # type: ignore[arg-type]
            runtime=None,  # type: ignore[arg-type]
        )

    first = closing.wrap_model_call(request(), reading)
    granted = first.result[0]
    assert isinstance(granted, AIMessage)
    assert [(c["name"], c["id"]) for c in granted.tool_calls] == [("echo", "e1")]
    refusal = ToolMessage(content="{}", tool_call_id="c0", name="show", status="error")
    assert guard.wrap_tool_call(call(refusal, granted), lambda r: "ran") == "ran"  # type: ignore[arg-type,return-value,comparison-overlap]
    assert closing.wrap_tool_call(call(refusal, granted), lambda r: "ran") == "ran"  # type: ignore[arg-type,return-value,comparison-overlap]

    second = closing.wrap_model_call(request(granted), reading)
    ended = second.result[0]
    assert isinstance(ended, AIMessage) and ended.additional_kwargs[CLOSING_KEY] is True
    assert CLOSING_READ_KEY not in ended.additional_kwargs
    off = closing.wrap_tool_call(call(ended), lambda r: "ran")  # type: ignore[arg-type]
    assert isinstance(off, ToolMessage) and off.status == "error"


def test_a_value_sent_as_the_json_text_of_its_type_is_read_as_it() -> None:
    """Measured: `where` sent as the text of its array, eight times in one turn.

    The text of an array, an object or a number is the value it spells; a
    text that spells another type, or nothing, stays a string for the schema
    to refuse.
    """
    schema = {
        "type": "object",
        "properties": {
            "where": {"type": "array"},
            "limit": {"type": "integer"},
            "ratio": {"type": "number"},
            "name": {"type": "string"},
        },
    }
    sent = {"where": '["a=1"]', "limit": "50", "ratio": "2", "name": "[1]", "other": "x"}

    assert _decoded(schema, sent) == {
        "where": ["a=1"],
        "limit": 50,
        "ratio": 2,
        "name": "[1]",
        "other": "x",
    }
    assert _decoded(schema, {"where": "[cut", "limit": "[1]"}) == {"where": "[cut", "limit": "[1]"}
