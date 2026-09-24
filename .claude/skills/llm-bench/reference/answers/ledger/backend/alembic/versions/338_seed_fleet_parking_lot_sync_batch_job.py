"""seed the parking lot ledger sync batch job

The schedule row for `sync_fleet_ledger_parking_lot`. A job in no database runs
in no environment, so the code the scheduler registers gets its row in the same
change (`check-backend-batch`).

03:00 KST: this portal states no quiet window, and the pass is ten pages — it
finishes long before the derive job at 04:00, which reads no fleet table today
but shares the night.

The filename says `fleet_parking_lot_sync` rather than the job's own code
because `_integration_` in a revision filename is how the integration readers
discover operation and field seeds (`backend-migrations.md`); this revision
seeds `batch_schedule`.

Switched off, as every schedule row is since revision 298: activation is the
operator's act in the environment that wants it (`PATCH /batch/{id}`).

Revision ID: 338
Revises: 337
"""

from collections.abc import Sequence
from uuid import NAMESPACE_URL, uuid5

import sqlalchemy as sa
from sqlalchemy.sql import column, table

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "338"
down_revision: str | Sequence[str] | None = "337"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

JOB_ID = uuid5(NAMESPACE_URL, "fast-api-standard/batch/sync-fleet-ledger-parking-lot")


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
    op.bulk_insert(
        _schedule_table(),
        [
            {
                "id": JOB_ID,
                "code": "sync_fleet_ledger_parking_lot",
                "cron": "0 3 * * *",
                "enabled": False,
                "created_by": "migration",
                "updated_by": "migration",
            }
        ],
    )


def downgrade() -> None:
    schedule = _schedule_table()
    op.get_bind().execute(schedule.delete().where(schedule.c.id == JOB_ID))
