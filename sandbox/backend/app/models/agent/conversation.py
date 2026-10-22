# ============================================================
# Imports
# ============================================================

from __future__ import annotations

import uuid
from uuid import uuid4

from sqlalchemy import String, UniqueConstraint, Uuid
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import AuditMixin, Base


# ============================================================
# Classes
# ============================================================


class AgentConversation(Base, AuditMixin):
    """One chat conversation a reader had with the agent, kept past the tab that held it.

    `conversation_id` is the id the client names the conversation by on every
    turn (and the tool store keys its refs by); the row is filed on the first
    turn and titled by what was asked first. `created_by` is the reader: a
    conversation is theirs alone, listed and opened by no one else.
    """

    __tablename__ = "agent_conversation"
    __table_args__ = (
        UniqueConstraint("conversation_id", name="uq_agent_conversation_conversation_id"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    conversation_id: Mapped[str] = mapped_column(String(64))
    title: Mapped[str] = mapped_column(String(200))
