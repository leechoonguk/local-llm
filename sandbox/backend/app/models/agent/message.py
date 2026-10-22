# ============================================================
# Imports
# ============================================================

from __future__ import annotations

import uuid
from typing import Any
from uuid import uuid4

from sqlalchemy import (
    JSON,
    CheckConstraint,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
    Uuid,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.models.agent.run import AgentRun
from app.models.base import AuditMixin, Base


# ============================================================
# Constants
# ============================================================

CONVERSATION_FK = "agent_conversation.id"


# ============================================================
# Classes
# ============================================================


class AgentMessage(Base, AuditMixin):
    """One message of a conversation, as the reader saw it: what was asked, what came back.

    An assistant message keeps the screen's words (`text`, what `end` said) and
    its json-render screen **with the data it binds** (`spec`, state included),
    so a reopened conversation draws what it drew then, whatever the tables or
    the tool store hold now - the store's bound results expire, the transcript
    does not. `agent_run_id` is the background report the turn handed off;
    `error_code` is a turn that failed, kept so the transcript says so rather
    than showing a question with no answer.

    These rows are the screen's record alone: the agent's own memory of the
    conversation is its checkpointer thread (`chat_thread`).
    """

    __tablename__ = "agent_message"
    __table_args__ = (
        UniqueConstraint(
            "agent_conversation_id",
            "position",
            name="uq_agent_message_agent_conversation_id_position",
        ),
        CheckConstraint("role IN ('user', 'assistant')", name="ck_agent_message_role"),
        CheckConstraint("position >= 1", name="ck_agent_message_position"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    agent_conversation_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey(CONVERSATION_FK, ondelete="CASCADE"), index=True
    )
    position: Mapped[int] = mapped_column(Integer)
    role: Mapped[str] = mapped_column(String(16))
    text: Mapped[str] = mapped_column(Text)
    # `none_as_null` so a failed turn, which drew nothing, stores SQL NULL, not the JSON literal.
    spec: Mapped[dict[str, Any] | None] = mapped_column(JSON(none_as_null=True), default=None)
    agent_run_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid, ForeignKey(AgentRun.id, ondelete="SET NULL"), index=True, default=None
    )
    error_code: Mapped[str | None] = mapped_column(String(64), default=None)
