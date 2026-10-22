"""The tool and the answer the harness tests build their agents on."""

from __future__ import annotations

from typing import Any

from langchain_core.tools import StructuredTool

from app.agent.harness.answer import refused
from app.agent.harness.role import Accepted, Answer


async def echo(text: str) -> str:
    """A tool that answers what it was sent."""
    return text


ECHO = StructuredTool.from_function(coroutine=echo, name="echo", description="d")


async def show(arguments: dict[str, Any]) -> Accepted | dict[str, Any]:
    """A screen's check: `bad` text is refused, anything else accepted as said."""
    if arguments["text"] == "bad":
        return refused("show", "screen_invalid", problems=["화면이 비었다"])
    return Accepted(value={"text": arguments["text"]}, result={"elements": 0})


SHOW = Answer(
    name="show",
    description="답을 낸다",
    schema={
        "type": "object",
        "properties": {"text": {"type": "string", "description": "답"}},
        "required": ["text"],
    },
    check=show,
)
