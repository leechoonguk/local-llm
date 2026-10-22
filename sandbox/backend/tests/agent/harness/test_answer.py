"""The one answer shape: what reads as an answer, and what a text becomes."""

from __future__ import annotations

import json

from app.agent.harness.answer import answered, dumps, of_text, parsed, refused


def test_only_an_object_of_the_five_keys_reads_as_an_answer() -> None:
    """An answer already in the shape is never wrapped again; anything else is wrapped.

    A tool's JSON that merely has a `status` - the envelope a refusal used to
    be - is not the shape, and neither is prose or an answer missing a key.
    """
    given = answered("query_entity", {"total": 1}, ref="r1")

    assert parsed(dumps(given)) == given
    assert parsed(json.dumps({"status": "error", "code": "tool_unknown"})) is None
    assert parsed(json.dumps({k: v for k, v in given.items() if k != "error"})) is None
    assert parsed("Updated todo list to [...]") is None
    assert parsed("[1, 2]") is None


def test_a_text_is_a_result_and_a_failed_text_a_refusal() -> None:
    """A harness tool's sentence is its result; a failed message's text is what to change."""
    assert of_text("write_todos", "Updated", failed=False) == answered(
        "write_todos", {"text": "Updated"}
    )
    assert of_text("task", "recursion limit", failed=True) == refused(
        "task", "tool_failed", problems=["recursion limit"]
    )
    assert refused("x", "tool_unknown")["error"] == {
        "code": "tool_unknown",
        "problems": [],
        "options": [],
    }
