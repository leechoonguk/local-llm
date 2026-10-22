"""AgentMessageRepository tests - a transcript in order, and its count."""

from __future__ import annotations

import pytest

from app.repositories.agent.conversation import AgentConversationRepository
from app.repositories.agent.message import AgentMessageRepository
from app.schemas.agent.conversation import AgentConversationCreateInternal
from app.schemas.agent.message import AgentMessageCreateInternal


@pytest.mark.asyncio
async def test_agent_message_repository(factory) -> None:
    """All messages in position order; the count."""
    async with factory() as session, session.begin():
        conversation = await AgentConversationRepository(session).create(
            AgentConversationCreateInternal(conversation_id="c", title="t", created_by="u")
        )
        repository = AgentMessageRepository(session)
        for position in (2, 1, 3):
            await repository.create(
                AgentMessageCreateInternal(
                    agent_conversation_id=conversation.id,
                    position=position,
                    role="user",
                    text=f"m{position}",
                    created_by="u",
                )
            )

    async with factory() as session:
        repository = AgentMessageRepository(session)
        assert [m.text for m in await repository.list_by_conversation(conversation.id)] == [
            "m1",
            "m2",
            "m3",
        ]
        assert await repository.count_by_conversation(conversation.id) == 3
