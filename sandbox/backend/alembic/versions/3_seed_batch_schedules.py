"""seed batch schedules

One schedule row per job the scheduler registers (`BATCH_JOBS`). A job in no
database runs in no environment, so every code gets its row in the chain
(`check-backend-batch`).

- `purge_expired_refreshes` - the refresh table grows by one row per login and
  nothing else trims it. 04:30, after the nightly feeds.
- `purge_old_batch_runs` - run and step logs grow every night; ninety days are
  kept, a quarter to compare this month's failures with the last. 04:40.
- `sync_library_ledger_{title,holding,loan_stat}` - the library union portal's
  three walks, Sunday 02:00 / 02:20 / 02:40: the jobs of one provider queue
  behind one lock, so the lane is serial.
- `derive_library_tables` - daily 05:30. On a night a ledger is still being
  walked it stands down (SKIPPED) and the next fire rebuilds against the
  finished ledgers.

Every row is switched off: activation is the operator's act in the environment
that wants it (`PATCH /batch/{id}`), never a migration's.

Revision ID: 3
Revises: 2
"""

from collections.abc import Sequence
from uuid import NAMESPACE_URL, uuid5

import sqlalchemy as sa
from sqlalchemy.sql import column, table

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "3"
down_revision: str | Sequence[str] | None = "2"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# The codes this revision seeds - what its downgrade takes back.
SEEDED_CODES = (
    "sync_library_ledger_title",
    "sync_library_ledger_holding",
    "sync_library_ledger_loan_stat",
    "purge_expired_refreshes",
    "purge_old_batch_runs",
    "derive_library_tables",
)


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
    """Every job's schedule row, switched off."""
    op.bulk_insert(
        _schedule_table(),
        [
            {
                "id": _schedule_id("sync_library_ledger_title"),
                "code": "sync_library_ledger_title",
                "cron": "0 2 * * sun",
                "enabled": False,
                "created_by": "migration",
                "updated_by": "migration",
            },
            {
                "id": _schedule_id("sync_library_ledger_holding"),
                "code": "sync_library_ledger_holding",
                "cron": "20 2 * * sun",
                "enabled": False,
                "created_by": "migration",
                "updated_by": "migration",
            },
            {
                "id": _schedule_id("sync_library_ledger_loan_stat"),
                "code": "sync_library_ledger_loan_stat",
                "cron": "40 2 * * sun",
                "enabled": False,
                "created_by": "migration",
                "updated_by": "migration",
            },
            {
                "id": _schedule_id("purge_expired_refreshes"),
                "code": "purge_expired_refreshes",
                "cron": "30 4 * * *",
                "enabled": False,
                "created_by": "migration",
                "updated_by": "migration",
            },
            {
                "id": _schedule_id("purge_old_batch_runs"),
                "code": "purge_old_batch_runs",
                "cron": "40 4 * * *",
                "enabled": False,
                "created_by": "migration",
                "updated_by": "migration",
            },
            {
                "id": _schedule_id("derive_library_tables"),
                "code": "derive_library_tables",
                "cron": "30 5 * * *",
                "enabled": False,
                "created_by": "migration",
                "updated_by": "migration",
            },
        ],
    )


def downgrade() -> None:
    """Delete the rows this revision seeded."""
    schedule = _schedule_table()
    op.get_bind().execute(
        schedule.delete().where(schedule.c.id.in_([_schedule_id(code) for code in SEEDED_CODES]))
    )
