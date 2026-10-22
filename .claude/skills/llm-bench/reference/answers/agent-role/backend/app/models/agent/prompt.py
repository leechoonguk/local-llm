# ============================================================
# Imports
# ============================================================

from __future__ import annotations

import uuid
from uuid import uuid4

from sqlalchemy import Boolean, CheckConstraint, String, Text, Uuid, false
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import AuditMixin, Base


# ============================================================
# Classes
# ============================================================


class AgentPrompt(Base, AuditMixin):
    """One wording of the standing instructions an agent is given - the part a person writes.

    Four agents: `CHAT` answers a turn, `REPORT` plans and writes a background
    report, `COLLECTOR` reads the data a report needs, `SUMMARY` reads a result
    the writer hands it and says what it means. Each may hold several
    wordings; `active` marks the one it runs with, and the service keeps that
    to at most one per agent by clearing the others in the same transaction. A
    new wording is a new row, so going back is marking the old one active.

    `rules` is only the written part. What is generated - today's date, the
    component catalog, the tools' result models, the refs earlier turns left -
    is appended in code (`app/agent/roles/prompt.py`): it follows the declarations
    and the tables, and would drift if a person retyped it.

    Every model call a row drives is stamped with its id and `version`, so the
    row's call log says which wording, at which edit, produced which answer. An
    agent with no active row cannot be asked - it answers `service_unavailable`.
    """

    __tablename__ = "agent_prompt"
    __table_args__ = (
        CheckConstraint(
            "code IN ('AGENT', 'CHAT', 'REPORT', 'COLLECTOR', 'SUMMARY')",
            name="ck_agent_prompt_code",
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    code: Mapped[str] = mapped_column(String(16))
    title: Mapped[str] = mapped_column(String(120))
    rules: Mapped[str] = mapped_column(Text)
    active: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false())
