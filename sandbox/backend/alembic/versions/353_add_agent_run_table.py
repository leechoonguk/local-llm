"""add agent run table

A background report the chat handed off: its question, subject, plan, the
report once written, and how the run ended.

Revision ID: 353
Revises: 352
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "353"
down_revision: str | Sequence[str] | None = "352"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """One row per report run, its status a closed vocabulary."""
    op.create_table(
        "agent_run",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("status", sa.String(length=16), nullable=False),
        sa.Column("question", sa.Text(), nullable=False),
        sa.Column("subject", sa.JSON(none_as_null=True), nullable=True),
        sa.Column("conversation_id", sa.String(length=64), nullable=True),
        sa.Column("llm_id", sa.Uuid(), nullable=True),
        sa.Column("title", sa.String(length=200), nullable=True),
        sa.Column("todos", sa.JSON(), server_default="[]", nullable=False),
        sa.Column("report_spec", sa.JSON(none_as_null=True), nullable=True),
        sa.Column("stopped_by", sa.String(length=50), nullable=True),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("finished_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("duration_ms", sa.Integer(), nullable=True),
        sa.Column("error_code", sa.String(length=64), nullable=True),
        sa.Column("error_detail", sa.String(length=512), nullable=True),
        sa.Column("created_by", sa.String(length=80), nullable=True),
        sa.Column("updated_by", sa.String(length=80), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("version", sa.Integer(), server_default="1", nullable=False),
        sa.CheckConstraint(
            "(status IN ('QUEUED', 'RUNNING')) = (finished_at IS NULL)",
            name="ck_agent_run_finished_at",
        ),
        sa.CheckConstraint(
            "status IN ('QUEUED', 'RUNNING', 'SUCCEEDED', 'FAILED', 'STOPPED', 'INTERRUPTED')",
            name="ck_agent_run_status",
        ),
        sa.CheckConstraint("duration_ms IS NULL OR duration_ms >= 0", name="ck_agent_run_duration"),
        sa.ForeignKeyConstraint(["llm_id"], ["llm.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        op.f("ix_agent_run_conversation_id"), "agent_run", ["conversation_id"], unique=False
    )
    op.create_index(op.f("ix_agent_run_llm_id"), "agent_run", ["llm_id"], unique=False)
    op.create_index(op.f("ix_agent_run_status"), "agent_run", ["status"], unique=False)


def downgrade() -> None:
    """Drop the agent_run table."""
    op.drop_index(op.f("ix_agent_run_status"), table_name="agent_run")
    op.drop_index(op.f("ix_agent_run_llm_id"), table_name="agent_run")
    op.drop_index(op.f("ix_agent_run_conversation_id"), table_name="agent_run")
    op.drop_table("agent_run")
