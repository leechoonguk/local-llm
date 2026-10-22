"""System prompt: the catalog and tools from their sources, and the earlier results by ref."""

from __future__ import annotations

import json
from datetime import date

import pytest

from app.agent.reads.tool import KIND_MEANINGS
from app.agent.roles.prompt import (
    STOPPED_NOTE,
    TURN_CONTEXT_HEADING,
    assembled_prompt,
    check_rules,
    collector_prompt,
    report_prompt,
    summary_prompt,
    system_prompt,
    turn_context,
)
from app.agent.tools.library import TOOLS
from app.core.exceptions import AgentPromptError
from app.engine.query import today_kst
from app.models.component import Component
from tests.agent.prompts import prompt_row


# The catalog codes a rule may not name - a seeded row's code and a newer one.
CATALOG_CODES = ["Progress", "Table"]


TODAY = date(2026, 9, 27)


def test_the_prompt_is_built_from_the_catalog_rows_and_the_tool_declarations() -> None:
    """An operator's edit and a new tool reach the next turn without a code change here.

    A composite's `accepts` must survive into the prompt: it is what makes the
    model reach for one element instead of assembling a table by hand. The
    prompt is static - no date, no earlier ref, no subject - so every turn of
    every conversation sends the same `system`.
    """
    catalog = [
        Component(
            code="Table",
            kind="PRIMITIVE",
            description="표",
            props_schema={"type": "object", "properties": {"rows": {}}, "required": ["rows"]},
            slots=[],
            accepts=None,
        ),
        Component(
            code="RecordTable",
            kind="COMPOSITE",
            description="소장 표",
            props_schema={"type": "object", "properties": {"source": {"type": "string"}}},
            slots=[],
            accepts="LibraryHoldingReadResponse",
        ),
    ]

    prompt = system_prompt("규칙", catalog, TOOLS)
    lines = [json.loads(line) for line in prompt.splitlines() if line.startswith("{")]

    table = next(line for line in lines if line.get("code") == "Table")
    # The index says what a component is for; its schema is the describe tool's.
    assert table == {
        "code": "Table",
        "kind": "PRIMITIVE",
        "description": "표",
        "required": ["rows"],
    }
    composite = next(line for line in lines if line.get("code") == "RecordTable")
    assert composite["accepts"] == "LibraryHoldingReadResponse"
    # No tool is listed: each describes itself, and a bound answer names its fields.
    assert "## 툴 종류" not in prompt and "library_search_holdings" not in prompt
    # An entity is one index line; its own tools are reached through query_entity.
    assert any(line.startswith("- title: ") for line in prompt.splitlines())
    assert not any(line.get("tool") == "library_search_titles" for line in lines)
    # What a turn knows is its own message's, never the prompt's.
    assert "오늘은" not in prompt and "앞선 턴" not in prompt and "지금 주제" not in prompt
    assert TURN_CONTEXT_HEADING not in prompt


def test_a_turn_context_carries_today_the_earlier_calls_and_a_stopped_question() -> None:
    """What one turn knows is sent as that turn's message, and the system prompt stays static.

    Measured on conversation 9ca9c4a4: the subject line written into the prompt
    changed it between two turns and every later turn was refused. A day
    after today is the source's typo: measured, 2103-dated reports led every
    "newest" table and were called the latest.
    """
    earlier = {"sr": {"tool": "library_search_holdings", "args": {"limit": 5}, "total": 9}}

    fresh = turn_context({}, {}, TODAY, TOOLS, None)
    carrying = turn_context(earlier, {}, TODAY, TOOLS, None)
    stopped = turn_context({}, {}, TODAY, TOOLS, "지점별 소장 수")

    assert fresh.startswith(TURN_CONTEXT_HEADING)
    assert "오늘은 2026-09-27" in fresh
    assert "오늘보다 뒤의 날짜는 원천 자료의 오기다" in fresh
    assert "앞선 턴" not in fresh and "중지" not in fresh
    lines = [json.loads(line) for line in carrying.splitlines() if line.startswith("{")]
    tool_called = 'query_entity(entity="holding")'
    assert lines == [{"ref": "sr", "tool": tool_called, "args": {"limit": 5}, "total": 9}]
    assert STOPPED_NOTE.format(question="지점별 소장 수") in stopped.splitlines()
    assert STOPPED_NOTE.format(question="지점별 소장 수") not in carrying


def test_a_follow_up_is_told_the_conditions_earlier_calls_set_and_the_subjects() -> None:
    """The measured conversation: a list by one owner and one kind, then "거기서 제일 많이".

    The follow-up ranked the owner's every row, the kind dropped. Each
    earlier call shows only the conditions it set, in ref order (`r10` after
    `r9`), and the subject's conditions - what a continuing call is run with.
    """
    subject = {"author": "김작가", "subject_code": ["911"]}
    earlier = {
        "r10": {"tool": "library_list_title_facets", "args": {}, "total": 1},
        "r9": {
            "tool": "library_search_titles",
            "args": {
                "author": "김작가",
                "subject_code": ["911"],
                "publisher": None,
                "language_code": [],
                "isbn": None,
                "limit": 50,
            },
            "total": 36,
        },
        "r2": {"tool": "library_rank_titles", "args": {"group_by": "author"}, "total": 10},
    }

    lines = turn_context(earlier, subject, TODAY, TOOLS, None).splitlines()

    listed = [json.loads(line) for line in lines if line.startswith('{"ref"')]
    assert [entry["ref"] for entry in listed] == ["r2", "r9", "r10"]
    assert listed[1]["args"] == {
        "author": "김작가",
        "subject_code": ["911"],
        "limit": 50,
    }
    assert json.loads(lines[-1].removeprefix("지금 주제의 조건: ")) == subject
    # The section no longer says an earlier ref is off the screen: it is recalled.
    assert not any("화면 state 에 없다" in line for line in lines)


def test_the_report_prompts_count_periods_from_today_and_only_the_writer_gets_the_catalog() -> None:
    """A relative period is read from the run's date; the collector reads data, draws nothing.

    Measured on gemini-3.1-flash-lite: without the date a 2026 run read the
    last three years as 2022-2024 and reported a subject's 2026 rows as
    none.
    """
    catalog = [
        Component(code="Table", kind="PRIMITIVE", description="표", props_schema={}, slots=[])
    ]

    writer = report_prompt("작성 규칙", catalog, TOOLS, TODAY)
    collector = collector_prompt("수집 규칙", TOOLS, TODAY)
    summarizer = summary_prompt("요약 규칙", TOOLS, TODAY)

    assert all("오늘은 2026-09-27" in prompt for prompt in (writer, collector, summarizer))
    assert '"code": "Table"' in writer and '"code": "Table"' not in collector
    assert '"code": "Table"' not in summarizer
    # The summarizer reads results by ref, so it is told what each entity's result holds.
    assert any(line.startswith("- holding: ") for line in collector.splitlines())
    assert any(line.startswith("- holding: ") for line in summarizer.splitlines())
    assert writer.startswith("작성 규칙") and collector.startswith("수집 규칙")
    assert summarizer.startswith("요약 규칙")


def test_a_preview_assembles_the_prompt_the_rows_agent_is_given() -> None:
    """A role's preview opens with the AGENT rules; only the chat and the writer get the catalog.

    The AGENT row's own preview is its draft alone, read as the chat's prompt,
    and the chat's ends with the turn context a turn sends beside its question.
    """
    catalog = [
        Component(code="Table", kind="PRIMITIVE", description="표", props_schema={}, slots=[])
    ]
    agent = prompt_row("AGENT", rules="공통")

    shapes = {
        code: assembled_prompt(prompt_row(code), "초안", agent, catalog, TOOLS)
        for code in ("AGENT", "CHAT", "REPORT", "COLLECTOR", "SUMMARY")
    }
    roles = ("CHAT", "REPORT", "COLLECTOR", "SUMMARY")

    assert shapes["AGENT"].startswith("초안\n")
    assert all(shapes[code].startswith("공통\n\n초안") for code in roles)
    assert ['"code": "Table"' in shapes[code] for code in roles] == [True, True, False, False]
    assert TURN_CONTEXT_HEADING in shapes["CHAT"] and TURN_CONTEXT_HEADING in shapes["AGENT"]
    assert TURN_CONTEXT_HEADING not in shapes["REPORT"]
    # The summarizer's preview is the prompt its agent is given: the common rules, then its own.
    assert shapes["SUMMARY"] == summary_prompt("공통\n\n초안", TOOLS, today_kst())


@pytest.mark.parametrize(
    ("rules", "code"),
    [
        ("library_search_everything 을 부른다", "agent_prompt_unknown_tool"),
        ('목록은 {"$state":"/<ref>/rows"}', "agent_prompt_state_path"),
        ('목록은 {"$state":"/<ref>/data/rows"}', "agent_prompt_state_path"),
        ('BarChart 의 xKey 는 "nothing"', "agent_prompt_chart_key"),
        ("library_search_titles 로 서지를 찾는다", "agent_prompt_tool_named"),
        ("비율은 Progress 로 그린다", "agent_prompt_component_named"),
    ],
)
def test_rules_naming_what_nothing_declares_are_refused(rules: str, code: str) -> None:
    """A tool nothing answers, a path a result lacks, a key no item has - each its own code.

    A declared tool is refused too: a rule speaks of a kind, and the prompt
    lists each kind's tools - a name written here misses the next tool.
    """
    with pytest.raises(AgentPromptError) as refused:
        check_rules(rules, TOOLS, CATALOG_CODES)

    assert refused.value.code == code


def test_rules_naming_only_what_is_declared_pass() -> None:
    """A tool kind, the state a call leaves, its page and an item field are all fine.

    A code inside another word (`Progressive`) is not the component's name.
    """
    check_rules(
        'rank 툴로 센다. 목록 {"$state":"/<ref>/data/items"}, '
        '건수 {"$state":"/<ref>/total"}. xKey 는 "key". Progressive 한 설명',
        TOOLS,
        CATALOG_CODES,
    )


def test_a_tool_describes_its_own_kind_and_the_prompt_lists_no_tool() -> None:
    """The prompt says what there is; how a tool is used is the tool's own description.

    Each declared tool's description opens with its purpose and carries its
    kind's meaning (where the result goes, what the model sees), so no list of
    tools by kind is kept in the prompt. An entity's own tools are reached as
    one `query_entity`, and the entity section says what search and rank are there.
    """
    prompt = assembled_prompt(prompt_row("CHAT"), "규칙", prompt_row("AGENT"), [], TOOLS)
    lines = prompt.splitlines()
    assert not any(tool.name in prompt for tool in TOOLS)
    assert any(line.startswith("- rank 는 group_by 를 주고:") for line in lines)
    for tool in TOOLS:
        assert tool.description().startswith(tool.purpose)
        assert KIND_MEANINGS[tool.kind] in tool.description()
