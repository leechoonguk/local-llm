# ============================================================
# Imports
# ============================================================

from __future__ import annotations

import asyncio

import structlog
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import engine
from app.core.exceptions import BatchSkippedError
from app.core.ledger import Derivation
from app.services.batch.run import BatchRunService, current_run_id, run_start_gate
from app.services.library.holding import LibraryHoldingService
from app.services.library.title import LibraryTitleService
from app.services.library.title_shortage import LibraryTitleShortageService


# ============================================================
# Constants
# ============================================================

logger = structlog.get_logger(__name__)

# Written into `created_by`/`updated_by`: an audit trail states who wrote a
# row, and for these rows the answer is this job, not a person.
SYNCED_BY = "batch:derive_library_tables"

# This job's own code, as the schedule and the run rows carry it: a second
# derivation in flight is as much a reason to stand down as a ledger job is -
# both mean these tables are being written by somebody else.
THIS_JOB = "derive_library_tables"

# The jobs whose ledgers the derived tables are read from. A derivation is a
# function of the ledgers as they stand, so it waits for their night to be
# over: one of these with an execution in flight means the ledgers are about
# to change, and a table rebuilt now would stand a day behind them.
DEPENDENCIES: tuple[str, ...] = (
    "sync_library_ledger_title",
    "sync_library_ledger_holding",
    "sync_library_ledger_loan_stat",
)

# Rebuilt in this order, each in its own short transaction. The order is the
# read-time promise every derive job keeps (targets before sources: a title's
# `holdings` edge points at the holding table, so the holdings are rebuilt
# first), not a write-time dependency - each derivation reads ledgers only.
DERIVATIONS: tuple[Derivation, ...] = (
    Derivation(LibraryHoldingService, LibraryHoldingService.rebuild_holding),
    Derivation(LibraryTitleService, LibraryTitleService.rebuild_title),
    Derivation(LibraryTitleShortageService, LibraryTitleShortageService.rebuild_title_shortage),
)


# ============================================================
# Functions
# ============================================================


async def derive_library_tables() -> int:
    """Rebuild every derived library table off the ledgers, once the ledger jobs are done.

    The derived tables are functions of the ledgers the library sync jobs
    fill, and nothing else writes them: each is read off its ledgers in keyed
    pages, staged, and written over whole (`LedgerStage.replace`, no floor).

    **It waits for the ledgers' night to be over.** A ledger job with an
    execution in flight (`list_running_codes`) is about to replace ledgers
    this job reads, so the run ends SKIPPED with the reason and writes
    nothing: the next fire rebuilds against the finished night. A second
    derivation in flight stands the new one down for the same reason - these
    tables have one writer. A feed that *failed* is not waited for - its
    ledger is last night's, whole, and the derivation is a function of
    whatever the ledgers hold.

    Returns the number of derived rows written, over every table.
    """
    # Read under the gate the scheduler opens run rows under: this reading and
    # every row written around it are then in one order, and a job that started
    # a millisecond earlier is seen rather than missed.
    async with run_start_gate():  # noqa: SIM117 — the gate orders the reading below
        async with AsyncSession(engine) as session:
            batch_run_service = BatchRunService(session)
            running = await batch_run_service.list_running_codes(excluding=current_run_id.get())
    blocking = sorted(running & (set(DEPENDENCIES) | {THIS_JOB}))
    if blocking:
        raise BatchSkippedError(f"still writing what this job reads: {', '.join(blocking)}")

    written = 0
    # Pinned to one connection: the stage each rebuild fills is a TEMP table,
    # and a TEMP table lives on the connection that created it.
    async with engine.connect() as connection, AsyncSession(connection) as session:
        for derivation in DERIVATIONS:
            written += await derivation.rebuild(derivation.service(session), SYNCED_BY)
    return written


if __name__ == "__main__":  # pragma: no cover — entry point, not testable logic
    total = asyncio.run(derive_library_tables())
    print(f"Wrote {total} derived rows")
