# ============================================================
# Imports
# ============================================================

from __future__ import annotations

from datetime import datetime
from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from app.core.widths import ERROR_CODE_LENGTH
from app.models.agent.message import AgentMessage


# ============================================================
# Constants
# ============================================================

#: `ck_agent_message_role` - who said it.
AgentMessageRole = Literal["user", "assistant"]


# ============================================================
# Classes
# ============================================================


class AgentMessageCreateInternal(BaseModel):
    """One message as a turn ends - written once, never edited, so it has no update."""

    model_config = ConfigDict(extra="forbid")

    agent_conversation_id: UUID
    position: int = Field(ge=1)
    role: AgentMessageRole
    text: str
    spec: dict[str, Any] | None = None
    agent_run_id: UUID | None = None
    error_code: str | None = Field(default=None, max_length=ERROR_CODE_LENGTH)
    created_by: str


class AgentMessageReadResponse(BaseModel):
    """One message of a transcript: the prose, the screen with its data, the report it started."""

    model_config = ConfigDict(from_attributes=True, extra="forbid")

    id: UUID
    agent_conversation_id: UUID
    position: int
    role: AgentMessageRole
    text: str
    spec: dict[str, Any] | None = None
    agent_run_id: UUID | None = None
    error_code: str | None = None
    created_by: str | None = None
    updated_by: str | None = None
    created_at: datetime
    updated_at: datetime
    version: int


# ============================================================
# Functions
# ============================================================


def to_read_list(messages: list[AgentMessage]) -> list[AgentMessageReadResponse]:
    return [AgentMessageReadResponse.model_validate(message) for message in messages]
