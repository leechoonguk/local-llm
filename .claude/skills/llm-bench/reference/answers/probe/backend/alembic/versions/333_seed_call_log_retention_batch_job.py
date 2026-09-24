"""seed the call log retention batch job

Revision ID: 333
Revises: 332

The schedule row for `purge_old_integration_calls`. A job in no database runs
in no environment, so the code the scheduler registers gets its row in the same
change (`check-backend-batch`).

04:30 KST, behind `derive_food_tables` (04:00) and beside the other purge: the
night's writers are done by then, and what this deletes is the log of what they
sent.

The filename says `call_log_retention` rather than the job's own code because
`_integration_` in a revision filename is how the integration readers discover
operation and field seeds (`backend-migrations.md`). This revision seeds
`batch_schedule`, and a name carrying that token would hand it to a reader that
expects an `integration_*` table.

Switched off, as every schedule row is since revision 298: activation is the
operator's act in the environment that wants it (`PATCH /batch/{id}`).
"""

from collections.abc import Sequence
from uuid import NAMESPACE_URL, uuid5

import sqlalchemy as sa
from sqlalchemy.sql import column, table

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "333"
down_revision: str | Sequence[str] | None = "332"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

JOB_ID = uuid5(NAMESPACE_URL, "fast-api-standard/batch/purge-old-integration-calls")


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
                "code": "purge_old_integration_calls",
                "cron": "30 4 * * *",
                "enabled": False,
                "created_by": "migration",
                "updated_by": "migration",
            }
        ],
    )


def downgrade() -> None:
    schedule = _schedule_table()
    op.get_bind().execute(schedule.delete().where(schedule.c.id == JOB_ID))
