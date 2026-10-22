import asyncio
from logging.config import fileConfig

from sqlalchemy import Column
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.ext.asyncio import async_engine_from_config
from sqlalchemy.pool import NullPool
from sqlalchemy.types import JSON

from alembic import context
from app.core.settings import settings
from app.models.agent.conversation import AgentConversation  # noqa: F401 — on metadata
from app.models.agent.message import AgentMessage  # noqa: F401 — on metadata
from app.models.agent.prompt import AgentPrompt  # noqa: F401 — on metadata
from app.models.agent.run import AgentRun  # noqa: F401 — on metadata
from app.models.agent.step import AgentStep  # noqa: F401 — on metadata
from app.models.base import Base
from app.models.batch.run import BatchRun  # noqa: F401 — on metadata
from app.models.batch.schedule import BatchSchedule  # noqa: F401 — on metadata
from app.models.batch.step import BatchStep  # noqa: F401 — on metadata
from app.models.component import Component  # noqa: F401 — on metadata
from app.models.fleet.ledger_parking_lot import FleetLedgerParkingLot  # noqa: F401 — on metadata
from app.models.fleet.parking_contract import FleetParkingContract  # noqa: F401 — on metadata
from app.models.integration.call import IntegrationCall  # noqa: F401 — on metadata
from app.models.integration.field import IntegrationField  # noqa: F401 — on metadata
from app.models.integration.operation import IntegrationOperation  # noqa: F401 — on metadata
from app.models.integration.provider import Integration  # noqa: F401 — on metadata
from app.models.integration.secret import IntegrationSecret  # noqa: F401 — on metadata
from app.models.library.holding import LibraryHolding  # noqa: F401 — on metadata
from app.models.library.ledger_holding import LibraryLedgerHolding  # noqa: F401 — on metadata
from app.models.library.ledger_loan_stat import LibraryLedgerLoanStat  # noqa: F401 — on metadata
from app.models.library.ledger_title import LibraryLedgerTitle  # noqa: F401 — on metadata
from app.models.library.title import LibraryTitle  # noqa: F401 — on metadata
from app.models.llm import Llm  # noqa: F401 — on metadata
from app.models.refresh import Refresh  # noqa: F401 — on metadata
from app.models.user import User  # noqa: F401 — on metadata


config = context.config

# Use DATABASE_URL from Settings/env, not alembic.ini.
config.set_main_option("sqlalchemy.url", settings.database_url)

if config.config_file_name is not None:
    fileConfig(config.config_file_name)

target_metadata = Base.metadata


def _compare_server_default(
    context: object,
    inspected_column: object,
    metadata_column: Column[object],
    inspected_default: object,
    metadata_default: object,
    rendered_metadata_default: object,
) -> bool | None:
    """Whether a server default differs, with the one type Postgres cannot answer for.

    `compare_server_default` asks the database `SELECT <inspected> = <rendered>`,
    and for a JSON column that is `'{}'::json = '{}'`, which Postgres refuses:
    there is no equality operator for `json`. Measured 2026-09-16: turning the
    comparison on made `alembic check` raise UndefinedFunctionError, and the hook
    reported the database unreachable - a gate that compares nothing.

    A JSON default is declared once and never edited (the wire payload shapes),
    so it is read as unchanged; every other column goes through the normal
    comparison, which is what this was turned on for.
    """
    if isinstance(metadata_column.type, (JSON, JSONB)):
        return False
    return None


def run_migrations_online() -> None:
    """Run migrations in 'online' mode with async engine."""
    connectable = async_engine_from_config(
        config.get_section(config.config_ini_section, {}),
        prefix="sqlalchemy.",
        poolclass=NullPool,
    )

    async def _run() -> None:
        async with connectable.connect() as connection:
            await connection.run_sync(do_run_migrations)

    asyncio.run(_run())


def do_run_migrations(connection) -> None:  # type: ignore[no-untyped-def]
    # One transaction per migration, not one for the whole run. A multi-step run
    # that fails then stops at the last revision that fully applied, so the
    # version pointer and the rows still agree.
    #
    # Measured the other way round: a `downgrade base` that failed part-way left a
    # database whose pointer said 65 while an operation row from revision 66 was
    # still there, and the next `upgrade head` died on
    # `uq_integration_operation_provider_code`. Half an hour then went into
    # diagnosing a migration ordering defect that does not exist - the chain
    # downgrades cleanly from a consistent database.
    context.configure(
        connection=connection,
        target_metadata=target_metadata,
        transaction_per_migration=True,
        # A column's server default is part of the schema, and autogenerate
        # ignores it unless asked. Measured 2026-09-16: three ledgers were
        # written without `version`'s default, `alembic check` reported in sync
        # for weeks, and the first pass that filled one of them died on the
        # NOT NULL constraint after walking its whole feed.
        compare_server_default=_compare_server_default,
    )
    with context.begin_transaction():
        context.run_migrations()


run_migrations_online()
