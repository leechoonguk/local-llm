# ============================================================
# Imports
# ============================================================

from __future__ import annotations

from collections.abc import Sequence
from datetime import UTC, datetime
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.agent.run import AgentRun
from app.schemas.agent.run import QUEUED, AgentRunCreateInternal, AgentRunUpdateInternal
from app.schemas.batch.run import RUNNING


# ============================================================
# Classes
# ============================================================


class AgentRunRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def get(self, agent_run_id: UUID) -> AgentRun | None:
        return await self.session.get(AgentRun, agent_run_id)

    async def list_unfinished(self) -> list[AgentRun]:
        """Every run still waiting or working - what a restart has to settle."""
        result = await self.session.execute(
            select(AgentRun).where(AgentRun.status.in_((QUEUED, RUNNING)))
        )
        return list(result.scalars().all())

    async def list_by_conversations(
        self, conversation_ids: Sequence[str], created_by: str
    ) -> list[AgentRun]:
        """One reader's reports under the conversations named - what moves beside each."""
        if not conversation_ids:
            return []
        result = await self.session.execute(
            select(AgentRun).where(
                AgentRun.conversation_id.in_(conversation_ids),
                AgentRun.created_by == created_by,
            )
        )
        return list(result.scalars().all())

    async def create(self, data: AgentRunCreateInternal) -> AgentRun:
        row = AgentRun(**data.model_dump())
        self.session.add(row)
        await self.session.flush()
        return row

    async def update_row(self, row: AgentRun, data: AgentRunUpdateInternal) -> AgentRun:
        """Update a row the caller already loaded, in the caller's transaction."""
        for field, value in data.model_dump(exclude_unset=True).items():
            setattr(row, field, value)
        # Before the flush: `onupdate=func.now()` evaluated lazily raises MissingGreenlet.
        row.updated_at = datetime.now(UTC)
        await self.session.flush()
        return row
