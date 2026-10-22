# ============================================================
# Imports
# ============================================================

from __future__ import annotations

from collections.abc import Awaitable, Callable, Mapping, Sequence
from dataclasses import dataclass
from typing import Any

from langchain.agents.structured_output import ToolStrategy


# ============================================================
# Constants
# ============================================================

#: The harness's tool that runs a subagent (`deepagents`' `SubAgentMiddleware`).
TASK_TOOL_NAME = "task"

#: The harness's tool that writes the plan (LangChain's `TodoListMiddleware`).
TODOS_TOOL_NAME = "write_todos"

#: What an agent is offered: the names, or a workflow's `Steps` - each step
#: offering only its own tools.
type Offer = Sequence[str] | Steps


# ============================================================
# Classes
# ============================================================


@dataclass(frozen=True, slots=True)
class Accepted:
    """An answer a role's check took: what the run ends with, and what the model is told of it.

    `value` is the run's `structured_response` - plain JSON, since a chat
    thread's checkpoint keeps it; `result` is the accepted answer's `result`
    in the one shape.
    """

    value: dict[str, Any]
    result: dict[str, Any]


@dataclass(frozen=True, slots=True)
class Steps:
    """A workflow whose steps offer their own tools: every tool any step offers, and the step's.

    `tools` is what every request of the run carries - the same in each step,
    since a replayed thinking block is accepted only under the `tools` it was
    made with and the prompt cache reads the unchanged prefix. `step` names
    what this state may call: the model is told when it changes, and a call
    outside it is refused (`OfferedTools`).
    """

    tools: Sequence[str]
    step: Callable[[Mapping[str, Any]], Sequence[str]]


@dataclass(frozen=True, slots=True)
class Answer:
    """A role's answer: the typed call it ends on, and the check that takes it or refuses it.

    The chat answers through `show_screen`, the report's planner through
    `submit_report` (rule://backend-agent-contract, clause 4); a role with no
    answer (the collector) answers in words. The call is LangChain's
    `response_format` - a `ToolStrategy` over `schema`, bound beside the
    tools and forced - and never reaches the tool node: `CheckedAnswer` holds
    its arguments to `schema`, runs `check` (the screen's placement), and
    either ends the run on `Accepted.value` or answers the call with the
    refusal `check` returned, in the one shape.
    """

    name: str
    description: str
    schema: dict[str, Any]
    check: Callable[[dict[str, Any]], Awaitable[Accepted | dict[str, Any]]]

    @property
    def strategy(self) -> ToolStrategy[dict[str, Any]]:
        """The answer as LangChain's tool strategy: its name and words on the schema."""
        spec = {**self.schema, "title": self.name, "description": self.description}
        return ToolStrategy(spec, handle_errors=True)
