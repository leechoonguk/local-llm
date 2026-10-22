# ============================================================
# Imports
# ============================================================

from __future__ import annotations

from collections.abc import Callable
from typing import Any
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from app.services.agent.conversation import AgentConversationService


# ============================================================
# Functions
# ============================================================


async def file_exchange(
    session_factory: Callable[[], AsyncSession],
    *,
    conversation_id: str,
    actor: str,
    question: str,
    reply: str,
    spec: dict[str, Any] | None = None,
    agent_run_id: UUID | None = None,
    error_code: str | None = None,
) -> None:
    """File one ended turn in the reader's conversation, in a session of its own.

    Its own session, as a tool call has: by the time a turn ends, the request's
    session has read the model, the rules and the catalog and holds the
    transaction those reads opened, which a service's `begin()` refuses.
    """
    async with session_factory() as session:
        await AgentConversationService(session).create_exchange(
            conversation_id,
            actor,
            question,
            reply,
            spec=spec,
            agent_run_id=agent_run_id,
            error_code=error_code,
        )


async def open_conversation(
    session_factory: Callable[[], AsyncSession], *, conversation_id: str, actor: str, question: str
) -> None:
    """Open the reader's conversation as a turn starts, in a session of its own.

    The turn runs past the request, so the history must already list the
    conversation it runs in - a reload finds the running turn beside it
    (`activity`), not an empty screen.
    """
    async with session_factory() as session:
        await AgentConversationService(session).create_conversation(
            conversation_id, actor, question
        )
