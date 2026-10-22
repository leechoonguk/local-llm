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

# Thirty days covers the incident window — what we sent last month and what came
# back — while the table stays bounded: the ledger sync adds one row per window
# (page) of every feed it walks, every night, and nothing else trims it.
DEFAULT_RETENTION_DAYS = 30


# ============================================================
# Functions
# ============================================================


async def purge_old_integration_calls(days: int = DEFAULT_RETENTION_DAYS) -> int:
    """Delete call logs created more than the given number of days ago.

    A step that pointed at a purged call keeps its row: `batch_step.integration_call_id`
    is `SET NULL`, so the run history outlives the exchange it once joined to.

    Returns the number of deleted calls.
    """
    created_before = datetime.now(UTC) - timedelta(days=days)

    # Read phase: a fresh session's close() releases the autobegun read
    # transaction. No session.begin() here — transactions belong to services.
    async with AsyncSession(engine) as session:
        integration_call_service = IntegrationCallService(session)
        expired = await integration_call_service.find_created_before(created_before)
        expired_ids = [call.id for call in expired]

    # Write phase: each delete opens its own transaction via the service.
    deleted = 0
    async with AsyncSession(engine) as session:
        integration_call_service = IntegrationCallService(session)
        for call_id in expired_ids:
            try:
                await integration_call_service.delete_call(call_id)
                deleted += 1
            except NotFoundError:
                continue

    return deleted


if __name__ == "__main__":  # pragma: no cover — entry point, not testable logic
    count = asyncio.run(purge_old_integration_calls())
    print(f"Deleted {count} old integration calls")
