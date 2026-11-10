"""The scripted model's transcript - what a failing scripted test reads, not a hand count."""

from __future__ import annotations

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
        "#1 role='You plan the work.' offers=[lookup] -> (no tool call)"
        " | answering refusal: Error: q must be a string details",
        "#2 role='(no system prompt)' offers=[lookup]"
        " -> (script exhausted: no reply left, so the call got an empty answer)",
    ]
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

    assert (
        take_transcripts() == "model 0 (1 calls):\n#0 role='You plan.' offers=[] -> (no tool call)"
    )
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
        "#0 role='(no system prompt)' offers=[lookup] -> (no tool call)"
        " | answering results: lookup ok, lookup error tool_id_unknown, (unnamed tool)"
    )
