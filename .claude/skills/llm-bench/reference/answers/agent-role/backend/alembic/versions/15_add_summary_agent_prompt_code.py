"""add summary agent prompt code

`SUMMARY` joins the codes an `agent_prompt` row may hold: the report's
summarizer, which reads a result the writer hands it and says what it means.
Autogenerate never compares a CHECK body, so the vocabulary is changed here by
dropping `ck_agent_prompt_code` and creating it again with the new set.

Revision ID: 15
Revises: 14
"""

from collections.abc import Sequence

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "15"
down_revision: str | Sequence[str] | None = "14"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

CONSTRAINT = "ck_agent_prompt_code"
CODES_BEFORE = "code IN ('AGENT', 'CHAT', 'REPORT', 'COLLECTOR')"
CODES_AFTER = "code IN ('AGENT', 'CHAT', 'REPORT', 'COLLECTOR', 'SUMMARY')"


def upgrade() -> None:
    """Allow `SUMMARY` as an agent prompt code."""
    op.drop_constraint(CONSTRAINT, "agent_prompt", type_="check")
    op.create_check_constraint(CONSTRAINT, "agent_prompt", CODES_AFTER)


def downgrade() -> None:
    """Restore the four codes; revision 16's downgrade removed the `SUMMARY` row it seeded."""
    op.drop_constraint(CONSTRAINT, "agent_prompt", type_="check")
    op.create_check_constraint(CONSTRAINT, "agent_prompt", CODES_BEFORE)
