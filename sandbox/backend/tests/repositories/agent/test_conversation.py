"""AgentConversationRepository tests - lookup by client id, the owner's list, the touch."""

from __future__ import annotations

from uuid import UUID

import pytest

from app.repositories.agent.conversation import AgentConversationRepository
from app.schemas.agent.conversation import AgentConversationCreateInternal


@pytest.mark.asyncio
async def test_agent_conversation_repository(factory) -> None:
    """Found by the client's id and listed per owner, the last touched first."""
    async with factory() as session, session.begin():
        repository = AgentConversationRepository(session)
        older = await repository.create(
            AgentConversationCreateInternal(conversation_id="c1", title="a", created_by="u")
        )
        await repository.create(
            AgentConversationCreateInternal(conversation_id="c2", title="b", created_by="u")
        )
        await repository.update_touched(older, "u")

    async with factory() as session:
        repository = AgentConversationRepository(session)
        assert (await repository.get_by_conversation_id("c1")) is not None
        assert await repository.get_by_conversation_id("nope") is None
        assert await repository.get(UUID(int=0)) is None
        listed = await repository.list_by_owner("u")
        assert listed[0].conversation_id == "c1", "the touched one moved to the top"
        by_title = await repository.list_by_owner("u", sort="title", order="desc")
        assert [row.title for row in by_title] == ["b", "a"]
        assert await repository.count_by_owner("u") == 2
        assert await repository.count_by_owner("x") == 0
