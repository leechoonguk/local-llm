# ============================================================
# Imports
# ============================================================

from __future__ import annotations

import json
from collections.abc import Iterator, Sequence
from contextlib import contextmanager
from contextvars import ContextVar
from typing import Any


# ============================================================
# Constants
# ============================================================

# Every answer a model reads from a tool is one object of these five keys
# (rule://backend-agent, One Answer Shape): a data read, a control tool, a
# harness tool, a refusal and a subagent's hand-back alike. Measured before:
# eleven tools answered in seven shapes, and the planner guessed from prose
# which ref held what.

#: The keys of an answer, in the order it is written.
ANSWER_KEYS = ("status", "tool", "ref", "result", "error")

# What a text answer from a tool this app did not write is filed under -
# a harness tool's sentence, a framework's refusal - so it too is one shape.
TEXT_FIELD = "text"

# Every refusal a tool answers, by code - declared here once with what its
# `problems` and `options` carry, so a model (and a reader of the trace) reads
# every refusal the same way: `problems` says what was wrong, one line each;
# `options` is what may be sent instead, each a value to use as it is. A code
# nothing declares cannot be answered (`refused` refuses it), so a new refusal
# is a row here first, and the screen's locale has a sentence for it
# (`check-backend-agent-contract`). Measured before the registry: eleven codes
# in six modules, `options` meaning a different thing at each.
REFUSALS: dict[str, tuple[str, str]] = {
    "tool_arguments_invalid": (
        "each argument refused and why",
        "the condition rewritten as the column takes it, or the columns there are",
    ),
    "tool_unknown": ("the name nothing declares", ""),
    "tool_not_offered": ("", "the tools this role is offered"),
    "tool_ref_unknown": ("", "the refs this conversation holds"),
    "tool_id_unknown": ("the id no row has", ""),
    "tool_entity_unknown": ("the entity nothing declares", "the entities there are"),
    "tool_failed": ("the framework's own message", ""),
    "agent_report_filed": ("this turn already filed a report", ""),
    "answer_repeated": ("the answer is one call, sent alone", ""),
    "screen_empty": ("why nothing was placed", ""),
    "screen_invalid": (
        "each element refused and why, a child never sent, a root that is no element",
        "",
    ),
}

#: What a screen's problem opens with when the screen says what no result it
#: read holds - a number, a status, a year (`place.py`, `_unread_claims`).
#: Fixing it may take another read, so a refusal of such problems alone does
#: not hold the run to its answer (`AnswersThrough`): measured on the chat,
#: "영업 중인 곳 2,979개" was a total read without `status=ACTIVE`, and the
#: answer step left the model no call to read the 1,273 it meant.
UNREAD_CLAIM = "읽지 않은 주장"

#: How much of one problem a refusal says, whoever refused: a schema violation
#: quotes the offending value, and a screen's elements run to kilobytes.
PROBLEM_MAX_CHARS = 240

ARGUMENTS_INVALID_CODE = "tool_arguments_invalid"
UNKNOWN_TOOL_CODE = "tool_unknown"
NOT_OFFERED_CODE = "tool_not_offered"
UNKNOWN_REF_CODE = "tool_ref_unknown"
UNKNOWN_ID_CODE = "tool_id_unknown"
UNKNOWN_ENTITY_CODE = "tool_entity_unknown"
TOOL_FAILED_CODE = "tool_failed"
REPORT_FILED_CODE = "agent_report_filed"
ANSWER_REPEATED_CODE = "answer_repeated"
SCREEN_EMPTY_CODE = "screen_empty"
SCREEN_INVALID_CODE = "screen_invalid"

# The answers a subagent was given while one `task` call ran, gathered for
# its hand-back. Each `task` call runs in its own asyncio task, and the
# subagent's tool calls in tasks under it, so each hand-back gathers only
# its own subagent's answers - parallel collectors never mix.
_HANDED_BACK: ContextVar[list[dict[str, Any]] | None] = ContextVar(
    "agent_handed_back", default=None
)


# ============================================================
# Functions
# ============================================================


def answered(tool: str, result: dict[str, Any], *, ref: str | None = None) -> dict[str, Any]:
    """A tool's answer that went through: its payload under `result`."""
    return {"status": "ok", "tool": tool, "ref": ref, "result": result, "error": None}


def refused(
    tool: str,
    code: str,
    *,
    problems: Sequence[str] = (),
    options: Sequence[str] = (),
    ref: str | None = None,
) -> dict[str, Any]:
    """A tool's refusal: a registered code, what to change, and what may be sent instead.

    `code` is a `*_CODE` constant of this module, each a row of `REFUSALS` -
    held at the gate (`check-backend-agent-contract`), not at run time.
    """
    error: dict[str, Any] = {"code": code, "problems": list(problems), "options": list(options)}
    return {"status": "error", "tool": tool, "ref": ref, "result": None, "error": error}


def dumps(answer: dict[str, Any]) -> str:
    """An answer as the text a tool message carries."""
    return json.dumps(answer, ensure_ascii=False, default=str)


def _is_answer(value: Any) -> bool:
    """Whether a value already has the one shape - nothing is wrapped twice."""
    return isinstance(value, dict) and tuple(value) == ANSWER_KEYS


def parsed(text: str) -> dict[str, Any] | None:
    """The answer a tool message carries, or None when it carries something else."""
    try:
        value = json.loads(text)
    except (TypeError, ValueError):
        return None
    return value if _is_answer(value) else None


def of_text(tool: str, text: str, *, failed: bool) -> dict[str, Any]:
    """A tool's plain text as an answer: a refusal when the message failed, a result when not."""
    if failed:
        return refused(tool, TOOL_FAILED_CODE, problems=[text])
    return answered(tool, {TEXT_FIELD: text})


@contextmanager
def handing_back() -> Iterator[list[dict[str, Any]]]:
    """Gather the answers the calls under this one are given - a subagent's, for its hand-back."""
    gathered: list[dict[str, Any]] = []
    token = _HANDED_BACK.set(gathered)
    try:
        yield gathered
    finally:
        _HANDED_BACK.reset(token)


def hand_back(answer: dict[str, Any]) -> None:
    """Keep an answer about a result for the hand-back gathering it, if one is.

    Only an answer naming a ref is kept - a result the planner can bind or
    look into. A description of what may be asked is the subagent's own.
    """
    gathered = _HANDED_BACK.get()
    if gathered is not None and answer["ref"] is not None:
        gathered.append(answer)
