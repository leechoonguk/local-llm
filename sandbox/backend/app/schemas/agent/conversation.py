# ============================================================
# Imports
# ============================================================

from __future__ import annotations

from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from app.core.widths import CONVERSATION_ID_LENGTH, TITLE_LENGTH
from app.models.agent.conversation import AgentConversation


# ============================================================
# Constants
# ============================================================


# ============================================================
# Classes
# ============================================================


class AgentConversationCreateInternal(BaseModel):
    """A conversation filed on its first turn - there is no request that writes one."""

    model_config = ConfigDict(extra="forbid")

    conversation_id: str = Field(max_length=CONVERSATION_ID_LENGTH)
    title: str = Field(max_length=TITLE_LENGTH)
    created_by: str


class AgentConversationReadResponse(BaseModel):
    """One conversation in the reader's history: what it was about and when it last moved."""

    model_config = ConfigDict(from_attributes=True, extra="forbid")

    id: UUID
    conversation_id: str
    title: str
    created_by: str | None = None
    updated_by: str | None = None
    created_at: datetime
    updated_at: datetime
    version: int


# ============================================================
# Functions
# ============================================================


def to_read(conversation: AgentConversation) -> AgentConversationReadResponse:
    return AgentConversationReadResponse.model_validate(conversation)


def to_read_list(conversations: list[AgentConversation]) -> list[AgentConversationReadResponse]:
    return [to_read(conversation) for conversation in conversations]
