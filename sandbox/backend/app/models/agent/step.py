# ============================================================
# Imports
# ============================================================

from __future__ import annotations

import uuid
from uuid import uuid4

from sqlalchemy import CheckConstraint, ForeignKey, Integer, String, UniqueConstraint, Uuid
from sqlalchemy.orm import Mapped, mapped_column

from app.models.agent.run import AgentRun
from app.models.base import AuditMixin, Base


# ============================================================
# Classes
# ============================================================


class AgentStep(Base, AuditMixin):
    """One thing a report run did, in order: a tool it called, or work it handed on.

    `TOOL` is a declared tool's call - by the planner or by the collector it
    delegated to - and `summary` says what came back (how many rows, or the
    refusal's code). `TASK` is a hand-off to a subagent, `summary` the
    instruction it was given. The screen reads these to show the run moving;
    the plan itself is `agent_run.todos`.

    Written when the call has returned, so a step is `SUCCEEDED` or `FAILED`
    and never in flight, as `batch_step` is.
    """

    __tablename__ = "agent_step"
    __table_args__ = (
        UniqueConstraint("agent_run_id", "position", name="uq_agent_step_agent_run_id_position"),
        CheckConstraint("kind IN ('TOOL', 'TASK')", name="ck_agent_step_kind"),
        CheckConstraint("status IN ('SUCCEEDED', 'FAILED')", name="ck_agent_step_status"),
        CheckConstraint("position >= 1", name="ck_agent_step_position"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    agent_run_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey(AgentRun.id, ondelete="CASCADE"), index=True
    )
    position: Mapped[int] = mapped_column(Integer)
    kind: Mapped[str] = mapped_column(String(8))
    name: Mapped[str] = mapped_column(String(64))
    status: Mapped[str] = mapped_column(String(16))
    summary: Mapped[str] = mapped_column(String(512))
