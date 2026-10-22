# ============================================================
# Imports
# ============================================================

from __future__ import annotations

from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.agent.step import AgentStep
from app.schemas.agent.step import AgentStepCreateInternal


# ============================================================
# Classes
# ============================================================


class AgentStepRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def list_by_run(
        self, agent_run_id: UUID, offset: int = 0, limit: int = 100
    ) -> list[AgentStep]:
        """One run's steps in the order they ended."""
        result = await self.session.execute(
            select(AgentStep)
            .where(AgentStep.agent_run_id == agent_run_id)
            .order_by(AgentStep.position)
            .offset(offset)
            .limit(limit)
        )
        return list(result.scalars().all())

    async def count_by_run(self, agent_run_id: UUID) -> int:
        result = await self.session.execute(
            select(func.count())
            .select_from(AgentStep)
            .where(AgentStep.agent_run_id == agent_run_id)
        )
        return result.scalar_one()

    async def create(self, data: AgentStepCreateInternal) -> AgentStep:
        row = AgentStep(**data.model_dump())
        self.session.add(row)
        await self.session.flush()
        return row
