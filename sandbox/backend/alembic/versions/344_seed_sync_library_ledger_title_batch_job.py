"""seed sync library ledger title batch job

Revision ID: 344
Revises: 343

The schedule row for the library title feed. A job in no database runs in no
environment, so the code the scheduler registers gets its row in the same
change (`check-backend-batch`). Sunday 02:00, the first of the portal's three
walks: the jobs of one provider queue behind one lock, so the lane is serial.

Switched off, as every schedule row is since revision 298: activation is the
operator's act in the environment that wants it (`PATCH /batch/{id}`).
"""

from collections.abc import Sequence
from uuid import NAMESPACE_URL, uuid5

import sqlalchemy as sa
from sqlalchemy.sql import column, table

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "344"
down_revision: str | Sequence[str] | None = "343"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

JOB_ID = uuid5(NAMESPACE_URL, "local-llm-sandbox/batch/sync-library-ledger-title")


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
    """The job's schedule row, switched off."""
    op.bulk_insert(
        _schedule_table(),
        [
            {
                "id": JOB_ID,
                "code": "sync_library_ledger_title",
                "cron": "0 2 * * sun",
                "enabled": False,
                "created_by": "migration",
                "updated_by": "migration",
            }
        ],
    )


def downgrade() -> None:
    """Delete the job's schedule row."""
    schedule = _schedule_table()
    op.get_bind().execute(schedule.delete().where(schedule.c.id == JOB_ID))
