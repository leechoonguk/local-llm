"""file_exchange: an ended turn filed in its reader's conversation, in a session of its own."""

from __future__ import annotations

import pytest

from app.agent.memory.transcript import file_exchange
from app.services.agent.conversation import AgentConversationService


@pytest.mark.asyncio
async def test_turns_file_in_order_and_a_failed_one_keeps_its_code(factory) -> None:
    """The first turn opens the conversation; later ones append; a failure is kept, not lost."""
    spec = {"root": "t", "elements": {"t": {"type": "Table"}}, "state": {"r1": {"total": 1}}}
    await file_exchange(
        factory, conversation_id="c1", actor="a", question="업소", reply="찾았습니다", spec=spec
    )
    await file_exchange(
        factory,
        conversation_id="c1",
        actor="a",
        question="다시",
        reply="",
        error_code="service_unavailable",
    )

    async with factory() as session:
        service = AgentConversationService(session)
        [conversation] = await service.list_conversations("a")
        messages = await service.list_messages(conversation.id, "a")
    assert conversation.title == "업소"
    assert [(m.position, m.role, m.text) for m in messages] == [
        (1, "user", "업소"),
        (2, "assistant", "찾았습니다"),
        (3, "user", "다시"),
        (4, "assistant", ""),
    ]
    assert (messages[1].spec, messages[3].error_code) == (spec, "service_unavailable")
