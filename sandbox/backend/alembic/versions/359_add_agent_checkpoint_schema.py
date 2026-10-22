"""add agent checkpoint schema

The schema the chat's checkpointer keeps its threads in. Its tables are the
library's own (`langgraph-checkpoint-postgres`, pinned): its `setup()` creates
and migrates them, and a schema autogenerate does not read keeps them from
being proposed for a drop. This revision names the schema and no table.

Revision ID: 359
Revises: 358
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "359"
down_revision: str | Sequence[str] | None = "358"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA = "agent_checkpoint"


def upgrade() -> None:
    """Create the checkpointer's schema."""
    op.execute(sa.schema.CreateSchema(SCHEMA, if_not_exists=True))


def downgrade() -> None:
    """Drop the checkpointer's schema with its tables."""
    op.execute(sa.schema.DropSchema(SCHEMA, cascade=True, if_exists=True))
