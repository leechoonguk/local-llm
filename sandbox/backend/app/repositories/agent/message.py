# ============================================================
# Imports
# ============================================================

from __future__ import annotations

from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.agent.message import AgentMessage
from app.schemas.agent.message import AgentMessageCreateInternal


# ============================================================
# Classes
# ============================================================


class AgentMessageRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def list_by_conversation(self, agent_conversation_id: UUID) -> list[AgentMessage]:
        """A conversation's messages in the order they were said."""
        result = await self.session.execute(
            select(AgentMessage)
            .where(AgentMessage.agent_conversation_id == agent_conversation_id)
            .order_by(AgentMessage.position)
        )
        return list(result.scalars().all())

    async def count_by_conversation(self, agent_conversation_id: UUID) -> int:
        result = await self.session.execute(
            select(func.count())
            .select_from(AgentMessage)
            .where(AgentMessage.agent_conversation_id == agent_conversation_id)
        )
        return result.scalar_one()

    async def create(self, data: AgentMessageCreateInternal) -> AgentMessage:
        row = AgentMessage(**data.model_dump())
        self.session.add(row)
        await self.session.flush()
        return row
