# ============================================================
# Imports
# ============================================================

from __future__ import annotations

import asyncio
from datetime import UTC, datetime, timedelta

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import engine
from app.core.exceptions import NotFoundError
from app.services.integration.call import IntegrationCallService


# ============================================================
# Constants
# ============================================================

# Thirty days answers the question this log exists for — "what did we send and
# what came back" during an incident — and no question older than that has been
# asked of it. The table grows by one row per window of every nightly walk, so
# it is the fastest-growing table here: a weekly 7-hour pass is thousands of
# windows, and a month of them is the whole quarter's volume of the run log.
DEFAULT_RETENTION_DAYS = 30


# ============================================================
# Functions
# ============================================================


async def purge_old_integration_calls(days: int = DEFAULT_RETENTION_DAYS) -> int:
    """Delete call-log rows recorded more than the given number of days ago.

    Keyed on `created_at`, the moment the row was written: a call has no other
    ending, and a row in flight does not exist — the log is written after the
    call returns, so nothing live can be purged by construction.

    Returns the number of deleted rows.
    """
    created_before = datetime.now(UTC) - timedelta(days=days)

    # Read phase: a fresh session's close() releases the autobegun read
    # transaction. No session.begin() here — transactions belong to services.
    async with AsyncSession(engine) as session:
        integration_call_service = IntegrationCallService(session)
        old = await integration_call_service.find_calls_created_before(created_before)
        old_ids = [call.id for call in old]

    # Write phase: each delete opens its own transaction via the service.
    deleted = 0
    async with AsyncSession(engine) as session:
        integration_call_service = IntegrationCallService(session)
        for call_id in old_ids:
            try:
                await integration_call_service.delete_call(call_id)
                deleted += 1
            except NotFoundError:
                continue

    return deleted


if __name__ == "__main__":  # pragma: no cover — entry point, not testable logic
    count = asyncio.run(purge_old_integration_calls())
    print(f"Deleted {count} old integration calls")
