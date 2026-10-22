"""seed omlx qwen3 6 35b a3b 5bit llm

The local oMLX server's Qwen3.6-35B-A3B (5-bit) as a chat model an operator
can switch on without typing its endpoint and model by hand.

No credential: the local server takes none, and a key never enters the
repository anyway. The row is inactive - a migration never switches the
chat's model; an operator activates it (`PATCH /llm/{id}`). A row whose code
already exists is left exactly as it is.

Revision ID: 14
Revises: 13
"""

import uuid
from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "14"
down_revision: str | Sequence[str] | None = "13"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SEEDED_BY = "migration:14"
CODE = "omlx-qwen3-6-35b-a3b-5bit"
DESCRIPTION = "Local oMLX Qwen3.6-35B-A3B (5-bit) on the host"
PROVIDER = "OPENAI_COMPATIBLE"
BASE_URL = "http://localhost:9090/v1"
MODEL = "Qwen3.6-35B-A3B-5bit"
TIMEOUT_MS = 180_000
THINKING_MODE = "ON"


def upgrade() -> None:
    """Seed the oMLX row, inactive and without a token, unless its code exists."""
    llm = _llm_table()
    bind = op.get_bind()
    if bind.execute(sa.select(llm.c.id).where(llm.c.code == CODE)).first() is not None:
        return
    op.bulk_insert(
        llm,
        [
            {
                "id": uuid.uuid4(),
                "code": CODE,
                "description": DESCRIPTION,
                "provider": PROVIDER,
                "base_url": BASE_URL,
                "model": MODEL,
                "timeout_ms": TIMEOUT_MS,
                "thinking_mode": THINKING_MODE,
                "active": False,
                "created_by": SEEDED_BY,
                "updated_by": SEEDED_BY,
            }
        ],
    )


def downgrade() -> None:
    """Remove the row this revision made; a row an environment made itself stays."""
    llm = _llm_table()
    op.execute(llm.delete().where(llm.c.created_by == SEEDED_BY))


def _llm_table() -> sa.TableClause:
    """The columns this revision writes - the table as revision 14 found it."""
    return sa.table(
        "llm",
        sa.column("id", sa.Uuid()),
        sa.column("code", sa.String()),
        sa.column("description", sa.String()),
        sa.column("provider", sa.String()),
        sa.column("base_url", sa.String()),
        sa.column("model", sa.String()),
        sa.column("timeout_ms", sa.Integer()),
        sa.column("thinking_mode", sa.String()),
        sa.column("active", sa.Boolean()),
        sa.column("created_by", sa.String()),
        sa.column("updated_by", sa.String()),
    )
