"""add agent message table

A conversation's transcript: each question and answer in order, an answer's
screen with its data, and the report a turn started.

Revision ID: 358
Revises: 357
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "358"
down_revision: str | Sequence[str] | None = "357"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """One row per message of a conversation, positioned."""
    op.create_table(
        "agent_message",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("agent_conversation_id", sa.Uuid(), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("role", sa.String(length=16), nullable=False),
        sa.Column("text", sa.Text(), nullable=False),
        sa.Column("spec", sa.JSON(none_as_null=True), nullable=True),
        sa.Column("agent_run_id", sa.Uuid(), nullable=True),
        sa.Column("error_code", sa.String(length=64), nullable=True),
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
        sa.CheckConstraint("role IN ('user', 'assistant')", name="ck_agent_message_role"),
        sa.CheckConstraint("position >= 1", name="ck_agent_message_position"),
        sa.ForeignKeyConstraint(
            ["agent_conversation_id"], ["agent_conversation.id"], ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(["agent_run_id"], ["agent_run.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "agent_conversation_id",
            "position",
            name="uq_agent_message_agent_conversation_id_position",
        ),
    )
    op.create_index(
        op.f("ix_agent_message_agent_conversation_id"),
        "agent_message",
        ["agent_conversation_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_agent_message_agent_run_id"), "agent_message", ["agent_run_id"], unique=False
    )


def downgrade() -> None:
    """Drop the agent_message table."""
    op.drop_index(op.f("ix_agent_message_agent_run_id"), table_name="agent_message")
    op.drop_index(op.f("ix_agent_message_agent_conversation_id"), table_name="agent_message")
    op.drop_table("agent_message")
