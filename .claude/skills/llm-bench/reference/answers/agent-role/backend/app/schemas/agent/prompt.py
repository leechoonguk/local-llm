# ============================================================
# Imports
# ============================================================

from __future__ import annotations

from datetime import datetime
from typing import Literal
from uuid import UUID

from openinference.semconv.trace import SpanAttributes
from pydantic import BaseModel, ConfigDict, Field

from app.core.tracing import PROMPT_VERSION_METADATA, SpanStatus, TracedSpan
from app.models.agent.prompt import AgentPrompt


# ============================================================
# Constants
# ============================================================

WORDING_TITLE_MAX_LENGTH = 120

# Long enough for the chat's rules several times over, short enough that one
# request body stays bounded. The column is TEXT; the bound is the request's.
RULES_MAX_LENGTH = 20000

#: `ck_agent_prompt_code` - which agent the rules instruct. `AGENT` is what every
#: agent is: the common half, written once and read by each role's prompt first.
AgentCode = Literal["AGENT", "CHAT", "REPORT", "COLLECTOR", "SUMMARY"]


# ============================================================
# Classes
# ============================================================


class AgentBase(BaseModel):
    """The fields every direction shares - without rules, so an old row stays readable."""

    model_config = ConfigDict(extra="forbid")

    code: AgentCode
    title: str
    rules: str
    active: bool = False


class AgentCreateRequest(AgentBase):
    """A new wording for an agent. Whether its rules name real tools is the router's to check.

    `active` makes it the one the agent runs with at once; left false, it is a
    draft an operator previews first and activates later.
    """

    title: str = Field(min_length=1, max_length=WORDING_TITLE_MAX_LENGTH)
    rules: str = Field(min_length=1, max_length=RULES_MAX_LENGTH)


class AgentCreateInternal(AgentBase):
    created_by: str


class AgentReadResponse(AgentBase):
    model_config = ConfigDict(from_attributes=True, extra="forbid")

    id: UUID
    created_by: str | None = None
    updated_by: str | None = None
    created_at: datetime
    updated_at: datetime
    version: int


class AgentUpdateRequest(BaseModel):
    """Every field optional, except `code`: a wording belongs to the agent it was written for.

    `active: true` makes this the wording its agent runs with and clears the
    agent's other rows in the same transaction - which is also how an older
    wording is gone back to.
    """

    model_config = ConfigDict(extra="forbid")

    title: str | None = Field(default=None, min_length=1, max_length=WORDING_TITLE_MAX_LENGTH)
    rules: str | None = Field(default=None, min_length=1, max_length=RULES_MAX_LENGTH)
    active: bool | None = None


class AgentUpdateInternal(AgentUpdateRequest):
    updated_by: str


class AgentPreviewRequest(BaseModel):
    """Rules to preview instead of the saved ones - a draft read before it is saved."""

    model_config = ConfigDict(extra="forbid")

    rules: str | None = Field(default=None, min_length=1, max_length=RULES_MAX_LENGTH)


class AgentPreviewResponse(BaseModel):
    """The whole system prompt the agent would be given now: the rules, then what code appends."""

    model_config = ConfigDict(extra="forbid")

    system_prompt: str


class AgentCallResponse(BaseModel):
    """One model call the prompt drove, read back from Phoenix - not a row of this database.

    `version` is the row version the call ran with, so an edit's effect is read
    off the log: the calls before it and after it carry different numbers.
    """

    model_config = ConfigDict(extra="forbid")

    id: str
    trace_id: str
    started_at: datetime
    duration_ms: int
    status: SpanStatus
    version: int | None = None
    prompt_token_count: int | None = None
    completion_token_count: int | None = None

    @classmethod
    def from_span(cls, span: TracedSpan) -> AgentCallResponse:
        """One LLM span as a log row; the version is absent on a span stamped before it was."""
        version = span.attributes.get(f"metadata.{PROMPT_VERSION_METADATA}")
        return cls(
            id=span.span_id,
            trace_id=span.trace_id,
            started_at=span.started_at,
            duration_ms=int((span.ended_at - span.started_at).total_seconds() * 1000),
            status=span.status,
            version=None if version is None else int(version),
            prompt_token_count=span.attributes.get(SpanAttributes.LLM_TOKEN_COUNT_PROMPT),
            completion_token_count=span.attributes.get(SpanAttributes.LLM_TOKEN_COUNT_COMPLETION),
        )


# ============================================================
# Functions
# ============================================================


def to_read(prompt: AgentPrompt) -> AgentReadResponse:
    return AgentReadResponse.model_validate(prompt)


def to_read_list(prompts: list[AgentPrompt]) -> list[AgentReadResponse]:
    return [to_read(prompt) for prompt in prompts]
