"""add agent step table

The tool calls and hand-offs a report run made, in order - what its card shows
while it works.

Revision ID: 354
Revises: 353
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "354"
down_revision: str | Sequence[str] | None = "353"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """One row per step of a run, positioned and cascaded with it."""
    op.create_table(
        "agent_step",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("agent_run_id", sa.Uuid(), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("kind", sa.String(length=8), nullable=False),
        sa.Column("name", sa.String(length=64), nullable=False),
        sa.Column("status", sa.String(length=16), nullable=False),
        sa.Column("summary", sa.String(length=512), nullable=False),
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
        sa.CheckConstraint("kind IN ('TOOL', 'TASK')", name="ck_agent_step_kind"),
        sa.CheckConstraint("status IN ('SUCCEEDED', 'FAILED')", name="ck_agent_step_status"),
        sa.CheckConstraint("position >= 1", name="ck_agent_step_position"),
        sa.ForeignKeyConstraint(["agent_run_id"], ["agent_run.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("agent_run_id", "position", name="uq_agent_step_agent_run_id_position"),
    )
    op.create_index(
        op.f("ix_agent_step_agent_run_id"), "agent_step", ["agent_run_id"], unique=False
    )


def downgrade() -> None:
    """Drop the agent_step table."""
    op.drop_index(op.f("ix_agent_step_agent_run_id"), table_name="agent_step")
    op.drop_table("agent_step")
