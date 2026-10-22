"""AgentPromptRepository tests - CRUD, the code filter, the active lookup and its clearing."""

from __future__ import annotations

from uuid import UUID

import pytest

from app.repositories.agent.prompt import AgentPromptRepository
from app.schemas.agent.prompt import AgentCode, AgentCreateInternal, AgentUpdateInternal


def _internal(code: AgentCode = "CHAT", *, active: bool = False) -> AgentCreateInternal:
    return AgentCreateInternal(code=code, title="t", rules="a", active=active, created_by="t")


@pytest.mark.asyncio
async def test_agent_prompt_repository_crud(factory) -> None:
    """The operations in sequence, the active lookup, and a second delete that finds nothing."""
    async with factory() as session:
        repo = AgentPromptRepository(session)
        created = await repo.create(_internal(active=True))
        draft = await repo.create(_internal())
        await session.commit()

        assert (await repo.get_active("CHAT")) is created
        assert await repo.get_active("REPORT") is None
        listed = await repo.list(code="CH", sort="code")
        assert {row.id for row in listed} == {created.id, draft.id}
        assert await repo.count(code="Nope") == 0

        updated = await repo.update(created, AgentUpdateInternal(rules="b", updated_by="t"))
        assert updated.rules == "b"

        assert await repo.delete(created.id) is True
        await session.commit()
        assert await repo.delete(UUID(int=0)) is False
