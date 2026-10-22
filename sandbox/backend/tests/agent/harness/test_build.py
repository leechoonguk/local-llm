"""The deep agent builder: only the tools named reach the model, whatever the harness mounts."""

from __future__ import annotations

import json
from typing import Any

import pytest
from langchain_core.messages import ToolMessage

from app.agent.harness.build import deep_agent, settled_answer, subagent
from app.agent.harness.guards import (
    ANSWER_STEP_NOTE,
    CLOSING_NOTE,
    INSTRUCTION_KEY,
    STEP_MARK,
    STEP_TOOLS_KEY,
)
from app.agent.harness.role import Steps
from tests.agent.prompts import prompt_row
from tests.agent.scripted import Reply, ScriptedModel
from tests.agent.stubs import ECHO, SHOW


@pytest.mark.asyncio
async def test_the_model_is_offered_only_the_named_tools() -> None:
    """The harness's filesystem tools and `task` are mounted but never offered.

    deepagents 0.7.19 protects the middleware that mounts them; what the model
    sees is narrowed per call instead.
    """
    model = ScriptedModel(replies=[Reply(["안녕"])])
    agent = deep_agent(
        model=model,
        tools=[ECHO],
        prompt=prompt_row(),
        system_prompt="s",
        name="t",
        offered=["echo"],
        answer=None,
        model_calls=3,
    )

    await agent.ainvoke({"messages": [{"role": "user", "content": "hi"}]})

    assert model.offers == [["echo"]]


@pytest.mark.asyncio
async def test_a_model_that_keeps_calling_is_ended_at_its_limit_not_by_an_error() -> None:
    """The run ends quietly after its calls; the last is told it closes and its calls are refused.

    Without the limit a model that calls a tool every time loops until the
    graph's recursion limit raises - an error where the reader wanted an end.
    Every call is sent the same system prompt and tools, the closing call too
    (`ClosingCall`): it is told by a note appended to the run's messages, and
    the calls it made were answered by refusals, so the thread only grew.
    """
    model = ScriptedModel(replies=[Reply(calls=[("echo", {"text": "again"})])] * 10)
    agent = deep_agent(
        model=model,
        tools=[ECHO],
        prompt=prompt_row(),
        system_prompt="s",
        name="t",
        offered=["echo"],
        answer=None,
        model_calls=3,
    )

    await agent.ainvoke({"messages": [{"role": "user", "content": "hi"}]}, {"recursion_limit": 100})

    # Two ordinary calls, the closing call, and the one more a role in words is given.
    assert len(model.seen) == 4
    assert model.offers == [["echo"]] * 4
    assert {str(call[0].content) for call in model.seen} == {str(model.seen[0][0].content)}
    contents = [[str(m.content) for m in call] for call in model.seen]
    assert CLOSING_NOTE not in contents[1] and CLOSING_NOTE in contents[2]
    for earlier, later in zip(model.seen, model.seen[1:], strict=False):
        assert [m.id for m in later[: len(earlier)]] == [m.id for m in earlier]
    refusals = [m for m in model.seen[-1] if isinstance(m, ToolMessage) and m.status == "error"]
    assert [json.loads(m.text)["error"]["code"] for m in refusals] == ["tool_not_offered"]


@pytest.mark.asyncio
async def test_an_answer_is_checked_refused_until_whole_and_ends_the_run_once_accepted() -> None:
    """The answer never reaches the tool node: its schema and its check answer it in the graph.

    A call the schema does not admit and a screen the check refuses are both
    answered in the one shape and run nothing else beside them; the role is
    then told it is in its answer step; an accepted answer is the run's
    `structured_response`, and no call follows it.
    """
    model = ScriptedModel(
        replies=[
            Reply(calls=[("echo", {"text": "a"}), ("show", {"text": 1})]),
            Reply(calls=[("show", {"text": "bad"})]),
            Reply(calls=[("show", {"text": "끝"})]),
            Reply(["never asked"]),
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
        model_calls=4,
    )
    updates: list[Any] = []
    async for part in agent.astream(
        {"messages": [{"role": "user", "content": "hi"}]}, stream_mode="updates"
    ):
        updates.append(part)

    assert model.offers == [["echo", "show"]] * 3
    assert [settled_answer(update) for update in updates].count({"text": "끝"}) == 1
    told = [m for m in model.seen[-1] if isinstance(m, ToolMessage)]
    codes = [json.loads(m.text)["error"]["code"] for m in told]
    assert codes == ["tool_arguments_invalid", "screen_invalid"], "echo never ran beside them"
    assert json.loads(told[0].text)["error"]["problems"] == [
        "$.text: string 이어야 한다 - integer 를 보냈다"
    ]
    stepped = [str(m.content) for m in model.seen[-1]].count(ANSWER_STEP_NOTE.format(tool="show"))
    assert stepped == 1, "told once, after the first refusal"


@pytest.mark.asyncio
async def test_an_answer_sent_twice_or_where_its_step_does_not_offer_it_is_refused() -> None:
    """Two answers in one reply are `answer_repeated`; a step without the answer refuses it.

    LangChain's own retry for two structured answers is a sentence; here it
    is the one shape, with a registered code. A planner's plan step offers
    no `submit_report`, yet its request still carries it (the tools never
    change within a run) - a call to it from memory is refused with what the
    step offers.
    """
    model = ScriptedModel(
        replies=[
            Reply(calls=[("show", {"text": "기억에서"})]),
            Reply(calls=[("show", {"text": "가"}), ("show", {"text": "나"})]),
            Reply(calls=[("show", {"text": "끝"})]),
        ]
    )
    agent = deep_agent(
        model=model,
        tools=[ECHO],
        prompt=prompt_row(),
        system_prompt="s",
        name="t",
        offered=Steps(
            tools=["echo", "show"],
            step=lambda state: (
                ["echo", "show"]
                if any(isinstance(m, ToolMessage) for m in state["messages"])
                else ["echo"]
            ),
        ),
        answer=SHOW,
        model_calls=6,
    )
    result = await agent.ainvoke({"messages": [{"role": "user", "content": "hi"}]})

    assert model.offers == [["echo", "show"]] * 3, "no step cuts the request's tools"
    told = [m for m in result["messages"] if isinstance(m, ToolMessage)]
    errors = [json.loads(m.text)["error"] for m in told if m.status == "error"]
    assert errors[0] == {"code": "tool_not_offered", "problems": [], "options": ["echo"]}
    assert [e["code"] for e in errors[1:]] == ["answer_repeated", "answer_repeated"]
    assert result["structured_response"] == {"text": "끝"}
    # The model was told its step's tools as the step changed, in the run's own messages.
    notes = [
        m.additional_kwargs[STEP_TOOLS_KEY]
        for m in result["messages"]
        if m.additional_kwargs.get(INSTRUCTION_KEY) == STEP_MARK
    ]
    assert notes == [["echo"], ["echo", "show"]]


def test_a_subagent_carries_its_own_guards() -> None:
    """A subagent is its own graph; the parent's narrowing does not reach it."""
    spec = subagent(
        name="collector",
        description="d",
        prompt=prompt_row("COLLECTOR"),
        system_prompt="s",
        tools=[ECHO],
        offered=["echo"],
        answer=None,
        model_calls=2,
    )

    guards = [type(middleware).__name__ for middleware in spec.get("middleware", [])]
    assert guards == [
        "CallOrder",
        "UniformAnswers",
        "ModelCallLimitMiddleware",
        "OfferedTools",
        "TypedArguments",
        "ClosingCall",
        "PromptStamp",
    ]


@pytest.mark.asyncio
async def test_a_subagent_with_an_answer_hands_back_what_it_accepted() -> None:
    """A subagent's answer ends its run, and the parent's `task` is told what was accepted.

    deepagents hands a subagent's `structured_response` back as the `task`
    answer's text; the guards around `task` keep it in the one shape.
    """
    model = ScriptedModel(
        replies=[
            Reply(calls=[("task", {"description": "모아라", "subagent_type": "collector"})]),
            Reply(calls=[("show", {"text": "수집"})]),
            Reply(["끝"]),
        ]
    )
    collector = subagent(
        name="collector",
        description="d",
        prompt=prompt_row("COLLECTOR"),
        system_prompt="s",
        tools=[ECHO],
        offered=["echo", "show"],
        answer=SHOW,
        model_calls=2,
    )
    agent = deep_agent(
        model=model,
        tools=[],
        prompt=prompt_row(),
        system_prompt="s",
        name="t",
        offered=["task"],
        answer=None,
        model_calls=3,
        subagents=[collector],
    )

    result = await agent.ainvoke({"messages": [{"role": "user", "content": "hi"}]})

    [handed] = [m for m in result["messages"] if isinstance(m, ToolMessage)]
    answer = json.loads(handed.text)
    assert (answer["tool"], answer["status"]) == ("task", "ok")
    assert json.loads(answer["result"]["note"]) == {"text": "수집"}
