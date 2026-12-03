"""The scripted model's transcript - what a failing scripted test reads, not a hand count."""

from __future__ import annotations

import json

from langchain_core.messages import AIMessage, HumanMessage, SystemMessage, ToolMessage

from tests.agent.scripted import Reply, ScriptedModel, take_transcripts


async def test_transcript_has_one_line_per_call_with_role_offers_reply_and_refusal() -> None:
    """Each call reads as its role, its offer, the reply it used and the refusal it answered."""
    model = ScriptedModel(replies=[Reply(calls=[("lookup", {"q": "x"})]), Reply(pieces=["done"])])
    asked = AIMessage(
        content="",
        tool_calls=[{"name": "lookup", "args": {"q": 1}, "id": "call-0", "type": "tool_call"}],
    )
    refused = ToolMessage(
        content="Error: q must be a string\ndetails", tool_call_id="call-0", status="error"
    )

    model.bind_tools([{"name": "lookup"}, {"name": "show"}])
    await model.ainvoke(
        [SystemMessage(content="You plan the work.\nMore rules."), HumanMessage(content="hi")]
    )
    model.bind_tools([{"name": "lookup"}])
    await model.ainvoke(
        [
            SystemMessage(content="You plan the work.\nMore rules."),
            HumanMessage(content="hi"),
            asked,
            refused,
        ]
    )
    await model.ainvoke([HumanMessage(content="again")])

    assert model.transcript().splitlines() == [
        "#0 role='You plan the work.' offers=[lookup, show] -> lookup",
        "#1 role='You plan the work.' offers=[lookup] -> says 'done'"
        " | answering refusal: Error: q must be a string details",
        "#2 role='(no system prompt)' offers=[]"
        " -> (script exhausted: no reply left, so the call got an empty answer)",
    ]
    # The third call bound nothing: it reads as offered none, not as the call before it.
    assert model.offers == [["lookup", "show"], ["lookup"], []]
    assert len(model.seen) == 3, "the transcript does not change what the script consumes"


async def test_transcript_folds_the_calls_after_the_script_ran_out_into_one_line() -> None:
    """A run still asking after the last reply reads as one line naming what ends it."""
    model = ScriptedModel(replies=[Reply(calls=[("lookup", {})])])
    model.bind_tools([{"name": "lookup"}, {"name": "show"}])
    for _ in range(4):
        await model.ainvoke([HumanMessage(content="x")])

    used, first, rest = model.transcript().splitlines()
    assert used.endswith("-> lookup")
    assert first.startswith("#1 ") and "script exhausted" in first
    assert rest.startswith("#2-#3 the same, 2 more calls: the run kept asking")
    assert "End the script with the reply that ends the run" in rest


async def test_transcript_names_each_role_past_the_head_all_prompts_share() -> None:
    """Roles whose prompts open with the same lines read as the first line that differs."""
    model = ScriptedModel(replies=[Reply(pieces=["a"]), Reply(pieces=["b"])])
    model.bind_tools([])
    for role in ("You plan.", "You summarize."):
        await model.ainvoke([SystemMessage(content=f"Shared rules.\n\n{role}"), HumanMessage("x")])

    assert [line.split(" offers=")[0] for line in model.transcript().splitlines()] == [
        "#0 role='You plan.'",
        "#1 role='You summarize.'",
    ]


async def test_take_transcripts_reports_each_model_that_ran_once() -> None:
    """The failure report's section names every model the test ran, then starts over."""
    take_transcripts()
    unused = ScriptedModel(replies=[])
    model = ScriptedModel(replies=[Reply(pieces=["a"])])
    model.bind_tools([])
    await model.ainvoke([SystemMessage(content="You plan."), HumanMessage("x")])

    assert take_transcripts() == "model 0 (1 calls):\n#0 role='You plan.' offers=[] -> says 'a'"
    assert take_transcripts() == ""
    assert unused.seen == []


async def test_transcript_names_each_result_a_call_answers_not_the_runs_first() -> None:
    """A call reads as the results after the last answer: name, envelope status, error code."""
    model = ScriptedModel(replies=[Reply(pieces=["a"])])
    asked = AIMessage(
        content="",
        tool_calls=[
            {"name": "lookup", "args": {}, "id": f"call-{n}", "type": "tool_call"}
            for n in (0, 1, 2)
        ],
    )
    earlier = ToolMessage(content='{"status": "ok"}', tool_call_id="call-9", name="lookup")
    found = ToolMessage(content='{"status": "ok"}', tool_call_id="call-0", name="lookup")
    missing = ToolMessage(
        content='{"status": "error", "error": {"code": "tool_id_unknown"}}',
        tool_call_id="call-1",
        name="lookup",
    )
    plain = ToolMessage(content="plain text", tool_call_id="call-2")

    model.bind_tools([{"name": "lookup"}])
    await model.ainvoke([HumanMessage("x"), asked, earlier, asked, found, missing, plain])

    assert model.transcript() == (
        "#0 role='(no system prompt)' offers=[lookup] -> says 'a'"
        " | answering results: lookup ok, lookup error tool_id_unknown, (unnamed tool)"
    )


async def test_transcript_tells_same_tool_results_apart_and_shows_the_reply_text() -> None:
    """A result reads as its ref and its keys in short; a reply as its text, then its calls."""
    long = "가" * 50
    model = ScriptedModel(
        replies=[Reply(pieces=["r1: ", long], calls=[("task", {})]), Reply(), Reply(pieces=["끝"])]
    )
    asked = AIMessage(
        content="",
        tool_calls=[
            {"name": "task", "args": {}, "id": f"call-{n}", "type": "tool_call"} for n in (0, 1)
        ],
    )
    read = json.dumps(
        {
            "status": "ok",
            "tool": "lookup",
            "ref": "r1",
            "result": {"total": 1, "rows": [{"a": 1}], "page": {"n": 1, "of": 3}, "next": None},
            "error": None,
        }
    )
    first = json.dumps(
        {"status": "ok", "ref": None, "result": {"results": [1, 2], "note": "r1: 서지 1건"}}
    )
    second = json.dumps({"status": "ok", "result": {"results": [], "note": long}})
    wide = json.dumps({"status": "ok", "result": {key: 0 for key in "abcdefgh"}})

    model.bind_tools([{"name": "task"}])
    await model.ainvoke([HumanMessage("x")])
    model.bind_tools([{"name": "task"}])
    await model.ainvoke(
        [
            HumanMessage("x"),
            asked,
            ToolMessage(content=read, tool_call_id="call-0", name="lookup"),
            ToolMessage(content=first, tool_call_id="call-0", name="task"),
            ToolMessage(content=second, tool_call_id="call-1", name="task"),
        ]
    )
    model.bind_tools([{"name": "task"}])
    await model.ainvoke(
        [HumanMessage("x"), asked, ToolMessage(content=wide, tool_call_id="call-0", name="task")]
    )

    head = "가" * 40 + "…"
    assert model.transcript().splitlines() == [
        f"#0 role='(no system prompt)' offers=[task] -> says 'r1: {'가' * 36}…', task",
        "#1 role='(no system prompt)' offers=[task] -> (no text, no tool call)"
        " | answering results:"
        " lookup ok r1 {total: 1, rows: [1 item], page: {2 keys}, next: null},"
        " task ok {results: [2 items], note: 'r1: 서지 1건'},"
        f" task ok {{results: [0 items], note: '{head}'}}",
        "#2 role='(no system prompt)' offers=[task] -> says '끝'"
        " | answering results: task ok {a: 0, b: 0, c: 0, d: 0, e: 0, f: 0, +2 more}",
    ]
