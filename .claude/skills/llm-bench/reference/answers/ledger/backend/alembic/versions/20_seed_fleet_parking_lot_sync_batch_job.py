"""seed fleet parking lot sync batch job

Revision ID: 20
Revises: 19

The schedule row for `sync_fleet_ledger_parking_lot`. A job in no database runs
in no environment, so the code the scheduler registers gets its row in the same
change (`check-backend-ledger`).

공영주차장 원장 동기화 - 도시 모빌리티 포털의 주차장 피드를 매일 새벽에 원장으로
받는다. 03:00 daily: the portal shares no key with the library union portal's
Sunday lane (02:00-02:40), and five windows of 1000 finish long before the
derive job at 05:30, which reads no fleet table.

The filename says `fleet_parking_lot_sync` rather than carrying `_integration_`
because that token is how the integration readers discover operation and field
seeds (`backend-migrations.md`); this revision seeds `batch_schedule`.

Switched off, as every schedule row is (revision 3): activation is the
operator's act in the environment that wants it (`PATCH /batch/{id}`), never a
migration's.
"""

from collections.abc import Sequence
from uuid import NAMESPACE_URL, uuid5

import sqlalchemy as sa
from sqlalchemy.sql import column, table

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "20"
down_revision: str | Sequence[str] | None = "19"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEDULE_ID = uuid5(NAMESPACE_URL, "local-llm-sandbox/batch/sync-fleet-ledger-parking-lot")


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
                "id": SCHEDULE_ID,
                "code": "sync_fleet_ledger_parking_lot",
                "cron": "0 3 * * *",
                "enabled": False,
                "created_by": "migration",
                "updated_by": "migration",
            }
        ],
    )


def downgrade() -> None:
    """Delete the row this revision seeded."""
    schedule = _schedule_table()
    op.get_bind().execute(schedule.delete().where(schedule.c.id == SCHEDULE_ID))
