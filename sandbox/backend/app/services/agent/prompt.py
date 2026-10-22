# ============================================================
# Imports
# ============================================================

from __future__ import annotations

from collections.abc import Callable
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import AgentPromptMissingError, NotFoundError
from app.models.agent.prompt import AgentPrompt
from app.repositories.agent.prompt import AgentPromptRepository
from app.repositories.component import ComponentRepository
from app.schemas.agent.prompt import (
    AgentCreateInternal,
    AgentCreateRequest,
    AgentUpdateInternal,
    AgentUpdateRequest,
)


# ============================================================
# Classes
# ============================================================


class AgentPromptService:
    """The agents' written instructions - wordings per agent, one active, read by every run."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.agent_prompt_repository = AgentPromptRepository(session)
        self.component_repository = ComponentRepository(session)

    async def get_prompt(self, agent_prompt_id: UUID) -> AgentPrompt:
        prompt = await self.agent_prompt_repository.get(agent_prompt_id)
        if prompt is None:
            raise NotFoundError(agent_prompt_id)
        return prompt

    async def get_active_prompt(self, code: str) -> AgentPrompt:
        """The wording an agent runs with now; an agent with none cannot be asked (503)."""
        prompt = await self.agent_prompt_repository.get_active(code)
        if prompt is None:
            raise AgentPromptMissingError(code)
        return prompt

    async def count_prompts(self, code: str | None = None) -> int:
        return await self.agent_prompt_repository.count(code)

    async def list_prompts(
        self,
        offset: int = 0,
        limit: int = 100,
        code: str | None = None,
        sort: str | None = None,
        order: str = "asc",
    ) -> list[AgentPrompt]:
        return await self.agent_prompt_repository.list(offset, limit, code, sort, order)

    async def create_prompt(
        self,
        data: AgentCreateRequest,
        created_by: str,
        check_rules: Callable[[str, list[str]], None],
    ) -> AgentPrompt:
        """File a wording; created active, it replaces the agent's current one at once.

        `check_rules` is the router's vocabulary check (see `update_prompt`),
        handed the catalog's codes read in the same transaction.
        """
        internal = AgentCreateInternal(**data.model_dump(), created_by=created_by)
        async with self.session.begin():
            check_rules(internal.rules, await self.component_repository.list_codes())
            prompt = await self.agent_prompt_repository.create(internal)
            if prompt.active:
                await self.agent_prompt_repository.update_inactive_except(prompt, created_by)
            return prompt

    async def update_prompt(
        self,
        agent_prompt_id: UUID,
        data: AgentUpdateRequest,
        updated_by: str,
        check_rules: Callable[[str, list[str]], None],
    ) -> AgentPrompt:
        """Apply the edit; marking this wording active clears the agent's others with it.

        `check_rules` is the router's vocabulary check, handed in (a service
        never imports the agent). It reads the rules the row will hold - the
        edit's, or the saved ones when the edit activates an older wording,
        which was checked against the declarations of its day, not today's -
        and the catalog's codes, read in the same transaction, so a rule that
        names a component is refused (how a component is used is its row's).
        """
        internal = AgentUpdateInternal(**data.model_dump(exclude_unset=True), updated_by=updated_by)
        async with self.session.begin():
            prompt = await self.agent_prompt_repository.get(agent_prompt_id)
            if prompt is None:
                raise NotFoundError(agent_prompt_id)
            if data.rules is not None or data.active:
                check_rules(
                    data.rules if data.rules is not None else prompt.rules,
                    await self.component_repository.list_codes(),
                )
            prompt = await self.agent_prompt_repository.update(prompt, internal)
            if prompt.active:
                await self.agent_prompt_repository.update_inactive_except(prompt, updated_by)
            return prompt

    async def delete_prompt(self, agent_prompt_id: UUID) -> None:
        async with self.session.begin():
            if not await self.agent_prompt_repository.delete(agent_prompt_id):
                raise NotFoundError(agent_prompt_id)
