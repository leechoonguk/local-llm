# ============================================================
# Imports
# ============================================================

from datetime import datetime
from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from app.core.widths import (
    CONVERSATION_ID_LENGTH,
    ERROR_CODE_LENGTH,
    ERROR_DETAIL_LENGTH,
    RUN_ACTOR_LENGTH,
    TITLE_LENGTH,
)
from app.models.agent.run import AgentRun


# ============================================================
# Constants
# ============================================================

QUESTION_MAX_LENGTH = 2000

ENTITY_MAX_LENGTH = 64

WHERE_MAX_ITEMS = 20

# The status a run waits in before `RUNNING` (the batch run's word, shared);
# every other value is an ending.
QUEUED = "QUEUED"

# What a run swept at startup ends as: a process that dies mid-run leaves its
# row for the next one to close, and the sweep says only what it knows.
INTERRUPTED = "INTERRUPTED"

INTERRUPTED_DETAIL = "The process ended before the run reported an outcome."


# ============================================================
# Classes
# ============================================================


#: `ck_agent_run_status` - waiting, working, or one of four endings.
AgentRunStatus = Literal["QUEUED", "RUNNING", "SUCCEEDED", "FAILED", "STOPPED", "INTERRUPTED"]


class AgentRunSubject(BaseModel):
    """What a report is about, as a `query_entity` call states it: an entity and its conditions.

    Measured: "모든 데이터를 담게 보고서 만들어", after a report on one
    registry entry's users, was filed as a question without the entry - and
    the report counted the whole ledger. The subject is settled by the chat, checked
    as a query is, and read by the planner as it was settled.
    """

    model_config = ConfigDict(extra="forbid")

    entity: str = Field(min_length=1, max_length=ENTITY_MAX_LENGTH)
    where: list[str] = Field(default_factory=list, max_length=WHERE_MAX_ITEMS)


class AgentRunBase(BaseModel):
    """What a report was asked: the question, its subject, and the conversation it came from."""

    model_config = ConfigDict(extra="forbid")

    question: str = Field(min_length=1, max_length=QUESTION_MAX_LENGTH)
    subject: AgentRunSubject | None = None
    conversation_id: str | None = Field(default=None, max_length=CONVERSATION_ID_LENGTH)


class AgentRunCreateRequest(AgentRunBase):
    """A report asked for directly, as the chat's `request_report` asks for one."""


class AgentRunCreateInternal(AgentRunBase):
    status: AgentRunStatus
    llm_id: UUID | None = None
    created_by: str


class AgentRunReadResponse(AgentRunBase):
    model_config = ConfigDict(from_attributes=True, extra="forbid")

    id: UUID
    status: AgentRunStatus
    llm_id: UUID | None = None
    title: str | None = None
    #: `write_todos`' items as the agent wrote them, each `{content, status}` (`AgentTodo`).
    todos: list[dict[str, str]] = Field(default_factory=list)
    report_spec: dict[str, Any] | None = None
    stopped_by: str | None = None
    started_at: datetime | None = None
    finished_at: datetime | None = None
    duration_ms: int | None = None
    error_code: str | None = None
    error_detail: str | None = None
    created_by: str | None = None
    updated_by: str | None = None
    created_at: datetime
    updated_at: datetime
    version: int


class AgentRunUpdateRequest(BaseModel):
    """What a reader may change on a report: whether it goes on.

    `status` asks for a stop - `STOPPED` is the one value accepted, every
    other status is the runner's to write (409 `agent_run_status_invalid`).
    The question and the report are what the run was asked and what it wrote.
    """

    model_config = ConfigDict(extra="forbid")

    status: AgentRunStatus


class AgentRunUpdateInternal(BaseModel):
    """What a run learns after it was queued - progress, the ending, a reader's stop.

    `question`, `conversation_id` and `llm_id` are absent on purpose: they are
    what the run was asked, and a log that can be repointed answers nothing.
    """

    model_config = ConfigDict(extra="forbid")

    status: AgentRunStatus | None = None
    title: str | None = Field(default=None, max_length=TITLE_LENGTH)
    todos: list[dict[str, str]] | None = None
    report_spec: dict[str, Any] | None = None
    stopped_by: str | None = Field(default=None, max_length=RUN_ACTOR_LENGTH)
    started_at: datetime | None = None
    finished_at: datetime | None = None
    duration_ms: int | None = Field(default=None, ge=0)
    error_code: str | None = Field(default=None, max_length=ERROR_CODE_LENGTH)
    error_detail: str | None = Field(default=None, max_length=ERROR_DETAIL_LENGTH)
    updated_by: str


# ============================================================
# Functions
# ============================================================


def to_read(run: AgentRun) -> AgentRunReadResponse:
    return AgentRunReadResponse.model_validate(run)
