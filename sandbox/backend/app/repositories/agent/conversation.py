# ============================================================
# Imports
# ============================================================

from __future__ import annotations

from datetime import UTC, datetime
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.sorting import ordered
from app.models.agent.conversation import AgentConversation
from app.schemas.agent.conversation import AgentConversationCreateInternal


# ============================================================
# Classes
# ============================================================


class AgentConversationRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def get(self, agent_conversation_id: UUID) -> AgentConversation | None:
        return await self.session.get(AgentConversation, agent_conversation_id)

    async def get_by_conversation_id(self, conversation_id: str) -> AgentConversation | None:
        result = await self.session.execute(
            select(AgentConversation).where(AgentConversation.conversation_id == conversation_id)
        )
        return result.scalar_one_or_none()

    async def list_by_owner(
        self,
        created_by: str,
        offset: int = 0,
        limit: int = 100,
        sort: str | None = None,
        order: str = "asc",
    ) -> list[AgentConversation]:
        """One reader's conversations; unsorted, the one that moved last comes first."""
        query = ordered(
            select(AgentConversation).where(AgentConversation.created_by == created_by),
            AgentConversation,
            sort,
            order,
            AgentConversation.updated_at.desc(),
            AgentConversation.id,
        )
        result = await self.session.execute(query.offset(offset).limit(limit))
        return list(result.scalars().all())

    async def count_by_owner(self, created_by: str) -> int:
        result = await self.session.execute(
            select(func.count())
            .select_from(AgentConversation)
            .where(AgentConversation.created_by == created_by)
        )
        return result.scalar_one()

    async def create(self, data: AgentConversationCreateInternal) -> AgentConversation:
        row = AgentConversation(**data.model_dump())
        self.session.add(row)
        await self.session.flush()
        return row

    async def update_touched(self, row: AgentConversation, updated_by: str) -> AgentConversation:
        """Mark the conversation as having moved, so the history lists it first."""
        row.updated_by = updated_by
        # Before the flush: `onupdate=func.now()` evaluated lazily raises MissingGreenlet.
        row.updated_at = datetime.now(UTC)
        await self.session.flush()
        return row

    async def delete(self, row: AgentConversation) -> None:
        """Delete a conversation the caller loaded; its messages go with it (ON DELETE CASCADE)."""
        await self.session.delete(row)
        await self.session.flush()
