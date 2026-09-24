# ============================================================
# Imports
# ============================================================

from __future__ import annotations

from datetime import datetime
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.integration.call import IntegrationCall
from app.schemas.integration.call import IntegrationCallCreateInternal


# ============================================================
# Classes
# ============================================================


class IntegrationCallRepository:
    """Append, read, and expire: the log is written once per call and never edited.

    No `update` here on purpose — a record of what we sent that someone can
    rewrite answers nothing during an incident. `delete` exists for one caller,
    retention: the table gains a row per window of every nightly walk, so the
    only alternative to expiring old rows is a log that outgrows the data it
    describes. What retention removes is whole rows, by age, never a field.

    Reads are keyed on `provider_code`, not on the provider's id: the log
    outlives the configuration it used (`operation_id` is `SET NULL`), and the
    code is what `ix_integration_call_provider_code_created_at` orders by.
    """

    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def list_by_provider(
        self, provider_code: str, offset: int = 0, limit: int = 100
    ) -> list[IntegrationCall]:
        """One provider's calls, newest first.

        Descending because the question this table answers is "what did we send
        and what came back", and page one must be the call in question.
        """
        result = await self.session.execute(
            select(IntegrationCall)
            .where(IntegrationCall.provider_code == provider_code)
            .order_by(IntegrationCall.created_at.desc())
            .offset(offset)
            .limit(limit)
        )
        return list(result.scalars().all())

    async def count_by_provider(self, provider_code: str) -> int:
        """How many rows the unwindowed `list_by_provider` would return."""
        result = await self.session.execute(
            select(func.count())
            .select_from(IntegrationCall)
            .where(IntegrationCall.provider_code == provider_code)
        )
        return result.scalar_one()

    async def find_created_before(self, cutoff: datetime) -> list[IntegrationCall]:
        """Calls logged before the cutoff — retention's whole input.

        Keyed on `created_at`, the moment the call was recorded: a call has no
        other ending, and the index this table already carries
        (`ix_integration_call_provider_code_created_at`) orders by it.
        """
        result = await self.session.execute(
            select(IntegrationCall).where(IntegrationCall.created_at < cutoff)
        )
        return list(result.scalars().all())

    async def delete(self, call_id: UUID) -> bool:
        """Remove one logged call. False when the row is already gone."""
        row = await self.session.get(IntegrationCall, call_id)
        if row is None:
            return False
        await self.session.delete(row)
        return True

    async def create(self, data: IntegrationCallCreateInternal) -> IntegrationCall:
        call = IntegrationCall(**data.model_dump())
        self.session.add(call)
        await self.session.flush()
        return call
