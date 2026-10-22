"""The report agent's subagents, and the desk: what `submit_report` accepts, refuses, and stores."""

from __future__ import annotations

from typing import Any
from uuid import uuid4

import pytest
from opentelemetry.sdk.trace import TracerProvider

from app.agent.harness.role import Accepted
from app.agent.reads.api import AgentApi
from app.agent.reads.executor import Executor, TurnContext
from app.agent.reads.store import ToolStore
from app.agent.reads.toolkit import Toolkit
from app.agent.roles import report as report_module
from app.agent.roles.report import (
    COLLECTOR,
    SUBMIT_TOOL_NAME,
    SUMMARIZER,
    Report,
    ReportDesk,
    report_agent,
)
from app.agent.tools.library import TOOLS
from app.main import app
from app.models.component import Component
from tests.agent.prompts import prompt_row
from tests.agent.scripted import ScriptedModel


CATALOG = [
    Component(
        id=uuid4(), code="Table", kind="PRIMITIVE", description="표", props_schema={}, slots=[]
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


def _desk(factory) -> ReportDesk:
    tracer = TracerProvider().get_tracer("t")
    context = TurnContext(user_id="u", conversation_id="c", turn_id="t", token="")
    executor = Executor(TOOLS, ToolStore(None), AgentApi(app), tracer, context)
    toolkit = Toolkit(executor, stream=False)
    toolkit.state["r1"] = {"status": "ok", "total": 3}
    return ReportDesk(CATALOG, tracer, toolkit)


def test_the_writer_mounts_the_collector_and_the_summarizer(
    factory, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Two subagents: the collector reads with the declared tools, the summarizer only looks.

    Each opens with the common rules and then its own role's row; the
    summarizer is offered `inspect_ref` alone - reading anew is the collector's.
    """
    built: dict[str, Any] = {}
    real = report_module.deep_agent

    def recorded(**kwargs: Any) -> Any:
        built.update(kwargs)
        return real(**kwargs)

    monkeypatch.setattr(report_module, "deep_agent", recorded)
    desk = _desk(factory)
    report_agent(
        model=ScriptedModel(replies=[]),
        toolkit=desk.toolkit,
        desk=desk,
        catalog=CATALOG,
        agent_prompt=prompt_row("AGENT", rules="공통"),
        planner=prompt_row("REPORT", rules="작성"),
        collector=prompt_row("COLLECTOR", rules="수집"),
        summarizer=prompt_row("SUMMARY", rules="요약"),
    )

    reader, interpreter = built["subagents"]
    assert (reader["name"], interpreter["name"]) == (COLLECTOR, SUMMARIZER)
    assert reader["system_prompt"].startswith("공통\n\n수집")
    assert interpreter["system_prompt"].startswith("공통\n\n요약")
    assert "query_entity" in [tool.name for tool in reader["tools"]]
    assert [tool.name for tool in interpreter["tools"]] == ["inspect_ref"]


@pytest.mark.asyncio
async def test_a_submitted_screen_is_repaired_and_stored_with_the_runs_data(factory) -> None:
    """A composite becomes primitives and its slot children stay; the title is bounded."""
    desk = _desk(factory)
    # `props` arrives as the JSON text the model wrote; an object is taken as it is.
    elements = [
        {"id": "c", "type": "Titled", "props": '{"title": "요약"}', "children": ["t"]},
        {"id": "t", "type": "Table", "props": {}},
    ]
    asked = {"title": "t" * 300, "root": "c", "elements": elements}

    accepted = await desk.answer().check(asked)

    assert isinstance(accepted, Accepted)
    assert accepted.result == {"title": "t" * 200, "elements": 2}
    report = Report.of_answer(accepted.value)
    assert len(report.title) == 200
    assert report.spec == {
        "root": "c",
        "elements": {
            "c": {"type": "Card", "props": {"title": "요약"}, "children": ["t"]},
            "t": {"type": "Table", "props": {}},
        },
        "state": {"r1": {"status": "ok", "total": 3}},
    }


@pytest.mark.asyncio
async def test_a_screen_is_taken_whole_or_refused_with_every_reason(factory) -> None:
    """Nothing is kept from a screen that is not whole; the writer is told each reason at once.

    Measured on oMLX Qwen3.6-35B: a report of eight containers whose sixteen
    children were never sent was accepted and stored as SUCCEEDED. A child
    never sent, a root that is no element, a type the catalog lacks, props
    that are no JSON or no object, a composite its props do not fit - each is
    named back, and no report is kept. A second element under an id is placed
    under one of its own (`h-2`), and refused for what it is.
    """
    desk = _desk(factory)
    check = desk.answer().check
    empty = await check({"title": "t", "root": "g", "elements": []})
    skeleton = [
        {"id": "s", "type": "Titled", "props": '{"title": "개요"}', "children": ["h", "t"]},
        {"id": "g", "type": "Ghost"},
        {"id": "b", "type": "Titled"},
        {"id": "h", "type": "Table", "props": "{columns:[{key:"},
        {"id": "h", "type": "Table", "props": "[1]"},
    ]
    broken = await check({"title": "t", "root": "top", "elements": skeleton})

    assert not isinstance(empty, Accepted) and not isinstance(broken, Accepted)
    assert (empty["status"], empty["error"]["code"]) == ("error", "screen_empty")
    assert broken["error"]["code"] == "screen_invalid"
    assert broken["error"]["problems"] == [
        "g: type 'Ghost' 는 카탈로그에 없다 - 색인의 code 를 쓴다",
        "h: props 가 JSON 이 아니다: {columns:[{key:",
        "h: props 가 객체가 아니다",
        "root 'top' 가 elements 에 없다 - root 는 맨 바깥 요소의 id 다",
        "s: children t 가 elements 에 없다 - 자식 요소도 같은 호출에 모두 보낸다",
        "s: 어느 요소의 children 에도 없다 - 그리려면 root 아래 요소의 children 에 넣는다",
        "g: 어느 요소의 children 에도 없다 - 그리려면 root 아래 요소의 children 에 넣는다",
        "b: 어느 요소의 children 에도 없다 - 그리려면 root 아래 요소의 children 에 넣는다",
        "h-2: 어느 요소의 children 에도 없다 - 그리려면 root 아래 요소의 children 에 넣는다",
        "b (Titled): props for Titled do not fit its schema: 'title' is a required property",
    ]
    assert desk.answer().name == SUBMIT_TOOL_NAME
