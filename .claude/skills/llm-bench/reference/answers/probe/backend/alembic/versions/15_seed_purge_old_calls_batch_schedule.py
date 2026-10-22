"""seed purge old calls batch schedule

The schedule row for `purge_old_integration_calls`: the call log grows by one
row per window of every feed the ledger sync walks, and thirty days are kept.
Daily 04:30, after the nightly feeds.

The filename says `calls`, not the job code: `_integration_` in a revision's
name marks a migration of an `integration_*` table, and this one seeds
`batch_schedule` (rule://backend-migrations).

Revision ID: 15
Revises: 14
"""

from collections.abc import Sequence
from uuid import NAMESPACE_URL, uuid5

import sqlalchemy as sa
from sqlalchemy.sql import column, table

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "15"
down_revision: str | Sequence[str] | None = "14"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

CODE = "purge_old_integration_calls"
CRON = "30 4 * * *"


def _schedule_id(code: str):
    return uuid5(NAMESPACE_URL, "local-llm-sandbox/batch/" + code.replace("_", "-"))


def _schedule_table():
    return table(
        "batch_schedule",
        column("id", sa.Uuid()),
        column("code", sa.String()),
        column("cron", sa.String()),
        column("enabled", sa.Boolean()),
        column("created_by", sa.String()),
        column("updated_by", sa.String()),
    )


def upgrade() -> None:
    """The purge job's schedule row, switched off."""
    op.bulk_insert(
        _schedule_table(),
        [
            {
                "id": _schedule_id(CODE),
                "code": CODE,
                "cron": CRON,
                "enabled": False,
                "created_by": "migration",
                "updated_by": "migration",
            },
        ],
    )


def downgrade() -> None:
    """Delete the row this revision seeded."""
    schedule = _schedule_table()
    op.get_bind().execute(schedule.delete().where(schedule.c.id == _schedule_id(CODE)))
