"""The scripted model's transcript - what a failing scripted test reads, not a hand count."""

from __future__ import annotations

from langchain_core.messages import AIMessage, HumanMessage, SystemMessage, ToolMessage

from tests.agent.scripted import Reply, ScriptedModel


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
        [SystemMessage(content="You plan the work."), HumanMessage(content="hi"), asked, refused]
    )
    await model.ainvoke([HumanMessage(content="again")])

    assert model.transcript().splitlines() == [
        "#0 role='You plan the work.' offers=[lookup, show] -> lookup",
        "#1 role='You plan the work.' offers=[lookup] -> (no tool call)"
        " | answering refusal: Error: q must be a string",
        "#2 role='(no system prompt)' offers=[lookup] -> (script exhausted -> empty)",
    ]
    assert len(model.seen) == 3, "the transcript does not change what the script consumes"
