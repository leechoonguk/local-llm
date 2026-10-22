# ============================================================
# Imports
# ============================================================

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any
from uuid import uuid4

from sqlalchemy import JSON, CheckConstraint, DateTime, ForeignKey, Integer, String, Text, Uuid
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import AuditMixin, Base


# ============================================================
# Constants
# ============================================================

LLM_FK = "llm.id"


# ============================================================
# Classes
# ============================================================


class AgentRun(Base, AuditMixin):
    """One background report the chat started: the ask, its progress, and the report.

    A report takes minutes - dozens of tool calls, a plan, a collector that
    reads the data and a writer that lays it out - so it is not a chat turn.
    The chat files the ask here as `QUEUED`, the runner in the lifespan picks
    it up, and the chat's card follows the row: `todos` is the plan as the
    agent last wrote it, `agent_step` the calls it made, and on success
    `report_spec` - a json-render spec, its data included - is the report: the
    screen the chat shows and the PDF the reader downloads are both drawn from it.

    The endings are kept apart as `batch_run` keeps them: a report that raised
    is not one a user stopped, and neither is one whose process died - the
    next startup marks whatever is still `QUEUED` or `RUNNING` as
    `INTERRUPTED`, because nothing else can.

    `subject` is what the report is about, as a `query_entity` call states
    it - `{entity, where}` - so the planner reads it as the chat settled it,
    never re-reads it out of a rewritten question.

    `llm_id` is the model that wrote it, `SET NULL` so deleting a model keeps
    what it wrote.
    """

    __tablename__ = "agent_run"
    __table_args__ = (
        CheckConstraint(
            "status IN ('QUEUED', 'RUNNING', 'SUCCEEDED', 'FAILED', 'STOPPED', 'INTERRUPTED')",
            name="ck_agent_run_status",
        ),
        CheckConstraint("duration_ms IS NULL OR duration_ms >= 0", name="ck_agent_run_duration"),
        # A run still waiting or working has no end; an ended one has one.
        CheckConstraint(
            "(status IN ('QUEUED', 'RUNNING')) = (finished_at IS NULL)",
            name="ck_agent_run_finished_at",
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    status: Mapped[str] = mapped_column(String(16), index=True)
    question: Mapped[str] = mapped_column(Text)
    subject: Mapped[dict[str, Any] | None] = mapped_column(JSON(none_as_null=True), default=None)
    conversation_id: Mapped[str | None] = mapped_column(String(64), index=True, default=None)
    llm_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid, ForeignKey(LLM_FK, ondelete="SET NULL"), index=True, default=None
    )
    title: Mapped[str | None] = mapped_column(String(200), default=None)
    todos: Mapped[list[dict[str, Any]]] = mapped_column(JSON, default=list, server_default="[]")
    report_spec: Mapped[dict[str, Any] | None] = mapped_column(
        JSON(none_as_null=True), default=None
    )
    stopped_by: Mapped[str | None] = mapped_column(String(50), default=None)
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), default=None)
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), default=None)
    duration_ms: Mapped[int | None] = mapped_column(Integer, default=None)
    error_code: Mapped[str | None] = mapped_column(String(64), default=None)
    error_detail: Mapped[str | None] = mapped_column(String(512), default=None)
