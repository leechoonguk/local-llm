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
        "#2 role='(no system prompt)' offers=[lookup] -> (script exhausted -> empty)",
    ]
    assert len(model.seen) == 3, "the transcript does not change what the script consumes"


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
