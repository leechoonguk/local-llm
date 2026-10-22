"""Every model call of a run: the same tools and system prompt, a history only appended to.

A replayed thinking block is accepted only while the `system`, the `tools`
and every message before it are as they were when it was made (Claude Sonnet
5.5; measured on conversation 9ca9c4a4: a closing call cut to one tool with a
note appended to the system prompt was refused, and every later turn with
it). The prompt cache reads the same unchanged prefix. So each guard that
changes what a model may do - a step, the answer step, the closing call -
says so in a message of the run and holds it by refusing, never by editing
the request.
"""

from __future__ import annotations

import asyncio
import json
from collections.abc import Sequence
from typing import Any

import pytest
from langchain_core.messages import AIMessage, BaseMessage, HumanMessage, RemoveMessage, ToolMessage
from langchain_core.runnables import RunnableConfig
from langchain_core.tools import StructuredTool
from langchain_core.utils.function_calling import convert_to_openai_tool
from langgraph.checkpoint.memory import InMemorySaver
from pydantic import PrivateAttr

from app.agent.harness.build import deep_agent
from app.agent.harness.guards import (
    ANSWER_STEP_NOTE,
    CLOSING_ANSWER_NOTE,
    INSTRUCTION_NAME,
    STEP_NOTE,
    CallOrder,
)
from app.agent.harness.role import Steps
from tests.agent.prompts import prompt_row
from tests.agent.scripted import Reply, ScriptedModel
from tests.agent.stubs import ECHO, SHOW


class RecordingModel(ScriptedModel):
    """A scripted model that also records each call's whole tool definitions."""

    _tools: list[str] = PrivateAttr(default_factory=list)

    @property
    def tools(self) -> list[str]:
        """Each call's tool definitions as one JSON text, oldest call first."""
        return self._tools

    def bind_tools(self, tools: Sequence[Any], **kwargs: Any) -> RecordingModel:
        """Record the call's whole tool definitions beside their names."""
        self._tools.append(json.dumps([convert_to_openai_tool(t) for t in tools], sort_keys=True))
        super().bind_tools(tools, **kwargs)
        return self


async def plan(text: str) -> str:
    """A planning step's tool: answers what it was sent."""
    return text


PLAN = StructuredTool.from_function(coroutine=plan, name="plan", description="d")


async def slow(text: str) -> str:
    """A tool that answers after the others of its reply."""
    await asyncio.sleep(0.05)
    return text


SLOW = StructuredTool.from_function(coroutine=slow, name="slow", description="d")


def _sent(message: BaseMessage) -> tuple[Any, ...]:
    """What a provider is sent of a message - never the harness's own marks."""
    content = message.content if isinstance(message.content, str) else json.dumps(message.content)
    calls = json.dumps(getattr(message, "tool_calls", None) or [], sort_keys=True, default=str)
    return (message.type, content, calls, getattr(message, "tool_call_id", None), message.name)


def _assert_one_prefix(model: RecordingModel) -> None:
    """Every call: the same tools, the same system prompt, the last call's history and more."""
    assert len(set(model.tools)) == 1, "every call is sent the same tools"
    systems = {_sent(seen[0]) for seen in model.seen}
    assert len(systems) == 1, "every call is sent the same system prompt"
    for before, after in zip(model.seen, model.seen[1:], strict=False):
        sent, then = [_sent(m) for m in before], [_sent(m) for m in after]
        assert then[: len(sent)] == sent, "a call's history is the last call's, appended to"


def _notes(model: RecordingModel) -> list[str]:
    """The harness's notes in the last call's history, in order."""
    return [
        m.text for m in model.seen[-1] if isinstance(m, HumanMessage) and m.name == INSTRUCTION_NAME
    ]


@pytest.mark.asyncio
async def test_a_refused_answer_and_the_closing_call_change_no_request_prefix() -> None:
    """The answer step and the closing call are told and held by refusals, never by the request.

    A read, a refused screen (the answer step), the closing call's one read,
    a read the closing call may not make (refused), then the screen accepted:
    five calls over the same tools and system, each history the last one's
    and more, each note said once where it began.
    """
    model = RecordingModel(
        replies=[
            Reply(calls=[("echo", {"text": "a"})]),
            Reply(calls=[("show", {"text": "bad"})]),
            Reply(calls=[("echo", {"text": "b"})]),
            Reply(calls=[("echo", {"text": "c"})]),
            Reply(calls=[("show", {"text": "답"})]),
        ]
    )
    agent = deep_agent(
        model=model,
        tools=[ECHO],
        prompt=prompt_row(),
        system_prompt="s",
        name="t",
        offered=["echo", "show"],
        answer=SHOW,
        model_calls=3,
    )

    result = await agent.ainvoke({"messages": [{"role": "user", "content": "hi"}]})

    assert result["structured_response"] == {"text": "답"}
    assert len(model.seen) == 5
    _assert_one_prefix(model)
    assert _notes(model) == [
        ANSWER_STEP_NOTE.format(tool="show"),
        CLOSING_ANSWER_NOTE.format(tool="show"),
    ]
    answers = [json.loads(m.text) for m in result["messages"] if m.type == "tool"]
    ran, refused = answers[2], answers[3]
    assert ran["status"] == "ok", "the closing call's one read runs"
    assert (refused["status"], refused["error"]["options"]) == ("error", ["show"])


@pytest.mark.asyncio
async def test_a_workflows_steps_are_told_and_refused_over_every_steps_tools() -> None:
    """A `Steps` offer sends every step's tools on every call; a step is told its own.

    The plan step refuses a read and takes the plan; the next step is told
    its tools as it begins, reads and answers.
    """

    def step(state: Any) -> list[str]:
        planned = any(
            m.type == "tool" and m.name == "plan" and json.loads(m.text)["status"] == "ok"
            for m in state["messages"]
        )
        return ["echo", "show"] if planned else ["plan"]

    model = RecordingModel(
        replies=[
            Reply(calls=[("echo", {"text": "early"})]),
            Reply(calls=[("plan", {"text": "p"})]),
            Reply(calls=[("echo", {"text": "a"})]),
            Reply(calls=[("show", {"text": "답"})]),
        ]
    )
    agent = deep_agent(
        model=model,
        tools=[ECHO, PLAN],
        prompt=prompt_row(),
        system_prompt="s",
        name="t",
        offered=Steps(tools=["echo", "plan", "show"], step=step),
        answer=SHOW,
        model_calls=6,
    )

    result = await agent.ainvoke({"messages": [{"role": "user", "content": "hi"}]})

    assert result["structured_response"] == {"text": "답"}
    _assert_one_prefix(model)
    assert [name for name in model.offers[0] if name != "show"] == ["echo", "plan"]
    assert _notes(model) == [
        STEP_NOTE.format(tools="plan"),
        STEP_NOTE.format(tools="echo, show"),
    ]
    early = json.loads(next(m.text for m in result["messages"] if m.type == "tool"))
    assert (early["status"], early["error"]["options"]) == ("error", ["plan"])


@pytest.mark.asyncio
async def test_a_conversations_next_turn_is_sent_the_last_turns_history_unchanged() -> None:
    """A thread's second run opens on the first run's history as it was sent, and more.

    The first reply's two calls finish out of their order - the slow one was
    called first - and the checkpointer keeps them as they finished; the next
    turn is still sent them in the order of the calls, as the first turn was.
    """
    model = RecordingModel(
        replies=[
            Reply(calls=[("slow", {"text": "s"}), ("echo", {"text": "a"})]),
            Reply(calls=[("show", {"text": "하나"})]),
            Reply(calls=[("echo", {"text": "b"})]),
            Reply(calls=[("show", {"text": "둘"})]),
        ]
    )
    agent = deep_agent(
        model=model,
        tools=[ECHO, SLOW],
        prompt=prompt_row(),
        system_prompt="s",
        name="t",
        offered=["echo", "slow", "show"],
        answer=SHOW,
        model_calls=4,
        checkpointer=InMemorySaver(),
    )
    thread: RunnableConfig = {"configurable": {"thread_id": "c"}}

    await agent.ainvoke({"messages": [{"role": "user", "content": "첫"}]}, thread)
    second = await agent.ainvoke({"messages": [{"role": "user", "content": "둘째"}]}, thread)

    assert second["structured_response"] == {"text": "둘"}
    assert len(model.seen) == 4
    _assert_one_prefix(model)


def test_a_thread_read_back_out_of_its_calls_order_is_put_back_in_it() -> None:
    """A reply's tool answers come back as they finished; a run begins on them in call order.

    The order every earlier call was sent them in - a thread already in it is
    left as it is.
    """
    reply = AIMessage(
        content="",
        tool_calls=[
            {"name": "slow", "args": {}, "id": "a"},
            {"name": "echo", "args": {}, "id": "b"},
        ],
    )
    first = ToolMessage(content="s", tool_call_id="a", name="slow")
    second = ToolMessage(content="e", tool_call_id="b", name="echo")
    asked = HumanMessage(content="q")

    put_back = CallOrder().before_agent({"messages": [asked, reply, second, first]}, None)  # type: ignore[arg-type]

    assert put_back is not None
    removed, *messages = put_back["messages"]
    assert isinstance(removed, RemoveMessage)
    assert messages == [asked, reply, first, second]
    in_order = {"messages": [asked, reply, first, second]}
    assert CallOrder().before_agent(in_order, None) is None  # type: ignore[arg-type]
