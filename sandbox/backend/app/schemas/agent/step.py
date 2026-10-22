# ============================================================
# Imports
# ============================================================

from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from app.core.widths import TOOL_NAME_LENGTH
from app.models.agent.step import AgentStep


# ============================================================
# Constants
# ============================================================

SUMMARY_MAX_LENGTH = 512


# ============================================================
# Classes
# ============================================================


#: `ck_agent_step_kind` - a declared tool's call, or work handed to a subagent.
AgentStepKind = Literal["TOOL", "TASK"]

#: `ck_agent_step_status` - a step is written once it has ended.
AgentStepStatus = Literal["SUCCEEDED", "FAILED"]


class AgentStepCreateInternal(BaseModel):
    """One ended step, as the runner records it - there is no request that writes one."""

    model_config = ConfigDict(extra="forbid")

    agent_run_id: UUID
    position: int = Field(ge=1)
    kind: AgentStepKind
    name: str = Field(max_length=TOOL_NAME_LENGTH)
    status: AgentStepStatus
    summary: str = Field(max_length=SUMMARY_MAX_LENGTH)
    created_by: str


class AgentStepReadResponse(BaseModel):
    """One step of a run's trail. Written once and never edited, so it has no update."""

    model_config = ConfigDict(from_attributes=True, extra="forbid")

    id: UUID
    agent_run_id: UUID
    position: int
    kind: AgentStepKind
    name: str
    status: AgentStepStatus
    summary: str
    created_by: str | None = None
    updated_by: str | None = None
    created_at: datetime
    updated_at: datetime
    version: int


# ============================================================
# Functions
# ============================================================


def to_read_list(steps: list[AgentStep]) -> list[AgentStepReadResponse]:
    return [AgentStepReadResponse.model_validate(step) for step in steps]
