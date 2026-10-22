# ============================================================
# Imports
# ============================================================

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any
from uuid import UUID

from sqlalchemy import Select, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.sorting import ordered
from app.models.agent.prompt import AgentPrompt
from app.schemas.agent.prompt import AgentCreateInternal, AgentUpdateInternal


# ============================================================
# Classes
# ============================================================


class AgentPromptRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def get(self, agent_prompt_id: UUID) -> AgentPrompt | None:
        return await self.session.get(AgentPrompt, agent_prompt_id)

    async def get_active(self, code: str) -> AgentPrompt | None:
        """The wording `code`'s agent runs with, or None when an operator has marked none."""
        result = await self.session.execute(
            select(AgentPrompt).where(AgentPrompt.code == code, AgentPrompt.active.is_(True))
        )
        return result.scalar_one_or_none()

    async def list(
        self,
        offset: int = 0,
        limit: int = 100,
        code: str | None = None,
        sort: str | None = None,
        order: str = "asc",
    ) -> list[AgentPrompt]:
        query = ordered(
            _apply_filters(select(AgentPrompt), code),
            AgentPrompt,
            sort,
            order,
            AgentPrompt.code,
            AgentPrompt.created_at,
            AgentPrompt.id,
        )
        result = await self.session.execute(query.offset(offset).limit(limit))
        return list(result.scalars().all())

    async def count(self, code: str | None = None) -> int:
        """How many rows the unwindowed `list` would return, under the same filter."""
        query = _apply_filters(select(func.count()).select_from(AgentPrompt), code)
        result = await self.session.execute(query)
        return result.scalar_one()

    async def create(self, data: AgentCreateInternal) -> AgentPrompt:
        prompt = AgentPrompt(**data.model_dump())
        self.session.add(prompt)
        await self.session.flush()
        return prompt

    async def update(self, prompt: AgentPrompt, data: AgentUpdateInternal) -> AgentPrompt:
        """Update a row the caller already loaded, in the caller's transaction."""
        for field, value in data.model_dump(exclude_unset=True).items():
            setattr(prompt, field, value)
        # Set before the flush: onupdate=func.now() evaluated lazily raises
        # MissingGreenlet, and a post-flush assignment costs a second UPDATE.
        prompt.updated_at = datetime.now(UTC)
        await self.session.flush()
        return prompt

    async def update_inactive_except(self, prompt: AgentPrompt, updated_by: str) -> None:
        """Clear `active` on the agent's other rows, so at most one wording answers for it.

        A Core UPDATE with its own version bump: the rows are not loaded, and a
        concurrent edit of one of them must still see its revision move.
        """
        await self.session.execute(
            update(AgentPrompt)
            .where(
                AgentPrompt.code == prompt.code,
                AgentPrompt.id != prompt.id,
                AgentPrompt.active.is_(True),
            )
            .values(
                active=False,
                updated_by=updated_by,
                updated_at=datetime.now(UTC),
                version=AgentPrompt.version + 1,
            )
        )

    async def delete(self, agent_prompt_id: UUID) -> bool:
        prompt = await self.session.get(AgentPrompt, agent_prompt_id)
        if prompt is None:
            return False
        await self.session.delete(prompt)
        return True


# ============================================================
# Functions
# ============================================================


def _apply_filters(query: Select[Any], code: str | None) -> Select[Any]:
    """Narrow a query to the rows whose code contains `code`."""
    if code is None:
        return query
    return query.where(AgentPrompt.code.ilike(f"%{code}%"))
