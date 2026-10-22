"""AgentConversationService tests - a reader's own transcript."""

from __future__ import annotations

from uuid import uuid4

import pytest

from app.core.exceptions import NotFoundError
from app.services.agent.conversation import AgentConversationService


async def _exchange(factory, conversation_id: str, actor: str, question: str, **kwargs) -> None:
    async with factory() as session:
        await AgentConversationService(session).create_exchange(
            conversation_id, actor, question, f"답: {question}", **kwargs
        )


@pytest.mark.asyncio
async def test_a_conversation_is_its_readers_alone(factory) -> None:
    """Listed, opened, continued or filed under by another reader - it is not found."""
    await _exchange(factory, "c1", "a", "첫 질문")
    await _exchange(factory, "c2", "b", "남의 질문")
    await _exchange(factory, "c1", "a", "둘째 질문")

    async with factory() as session:
        service = AgentConversationService(session)
        mine = await service.list_conversations("a")
        assert ([c.title for c in mine], await service.count_conversations("a")) == (
            ["첫 질문"],
            1,
        )
        # A turn asks before it runs: its own conversation, or none started yet.
        own = await service.get_conversation_by_conversation_id("c1", "a")
        assert own is not None and own.title == "첫 질문"
        assert await service.get_conversation_by_conversation_id("new", "a") is None
        theirs = (await service.list_conversations("b"))[0]
        for call in (
            lambda: service.get_conversation(theirs.id, "a"),
            lambda: service.list_messages(theirs.id, "a"),
            lambda: service.get_conversation_by_conversation_id("c2", "a"),
            lambda: service.get_conversation(uuid4(), "a"),
        ):
            with pytest.raises(NotFoundError):
                await call()
    with pytest.raises(NotFoundError):
        await _exchange(factory, "c2", "a", "끼어들기")
    async with factory() as session:
        with pytest.raises(NotFoundError):
            await AgentConversationService(session).delete_conversation(theirs.id, "a")
    async with factory() as session:
        assert len(await AgentConversationService(session).list_messages(theirs.id, "b")) == 2


@pytest.mark.asyncio
async def test_a_conversation_opens_on_its_first_question_before_anything_is_filed(
    factory,
) -> None:
    """A turn's start opens the row, titled by the question; the ended turn files into that row.

    Opened twice it is one row, keeping its title and touched - a turn starting
    moves it to the top of the history - and opened by another reader it is
    not theirs.
    """
    async with factory() as session:
        opened = await AgentConversationService(session).create_conversation("c1", "a", "첫 질문")
    async with factory() as session:
        again = await AgentConversationService(session).create_conversation("c1", "a", "다른 제목")
    assert (again.id, again.title) == (opened.id, "첫 질문")
    assert again.updated_at > opened.updated_at
    async with factory() as session:
        assert await AgentConversationService(session).list_messages(opened.id, "a") == []
    async with factory() as session:
        with pytest.raises(NotFoundError):
            await AgentConversationService(session).create_conversation("c1", "b", "남의 질문")
    await _exchange(factory, "c1", "a", "첫 질문")
    async with factory() as session:
        service = AgentConversationService(session)
        assert await service.count_conversations("a") == 1
        assert len(await service.list_messages(opened.id, "a")) == 2
