# ============================================================
# Imports
# ============================================================

from __future__ import annotations

from typing import Any
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import NotFoundError
from app.core.widths import TITLE_LENGTH
from app.models.agent.conversation import AgentConversation
from app.models.agent.message import AgentMessage
from app.repositories.agent.conversation import AgentConversationRepository
from app.repositories.agent.message import AgentMessageRepository
from app.schemas.agent.conversation import AgentConversationCreateInternal
from app.schemas.agent.message import AgentMessageCreateInternal


# ============================================================
# Classes
# ============================================================


class AgentConversationService:
    """A reader's chat conversations and their messages - the transcript the screen reopens.

    What the agent remembers of a conversation is its checkpointer thread,
    not these rows. Every read is the reader's own: a conversation someone
    else started is not found, never shown, whatever id is guessed.
    """

    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.agent_conversation_repository = AgentConversationRepository(session)
        self.agent_message_repository = AgentMessageRepository(session)

    async def list_conversations(
        self,
        created_by: str,
        offset: int = 0,
        limit: int = 100,
        sort: str | None = None,
        order: str = "asc",
    ) -> list[AgentConversation]:
        return await self.agent_conversation_repository.list_by_owner(
            created_by, offset, limit, sort, order
        )

    async def count_conversations(self, created_by: str) -> int:
        return await self.agent_conversation_repository.count_by_owner(created_by)

    async def get_conversation(
        self, agent_conversation_id: UUID, created_by: str
    ) -> AgentConversation:
        conversation = await self.agent_conversation_repository.get(agent_conversation_id)
        if conversation is None or conversation.created_by != created_by:
            raise NotFoundError(agent_conversation_id)
        return conversation

    async def list_messages(
        self, agent_conversation_id: UUID, created_by: str
    ) -> list[AgentMessage]:
        """A conversation's whole transcript, for its reader."""
        await self.get_conversation(agent_conversation_id, created_by)
        return await self.agent_message_repository.list_by_conversation(agent_conversation_id)

    async def get_conversation_by_conversation_id(
        self, conversation_id: str, created_by: str
    ) -> AgentConversation | None:
        """The reader's conversation under a client's id; None for one not started yet.

        A turn asks before it runs: an id another reader started is theirs to
        file under, and a turn that could not be filed is not run.
        """
        conversation = await self.agent_conversation_repository.get_by_conversation_id(
            conversation_id
        )
        if conversation is not None and conversation.created_by != created_by:
            raise NotFoundError(conversation.id)
        return conversation

    async def create_conversation(
        self, conversation_id: str, created_by: str, question: str
    ) -> AgentConversation:
        """Open the reader's conversation as its first turn starts, titled by the question.

        A row from the first question, not the first answer: a turn runs on
        the server past the request, and the history must list the
        conversation it runs in - with the turn beside it - before anything
        is filed. One already open keeps its title and is touched: the
        history lists the conversation that moved last first, and a turn
        starting is a move (measured before: a running conversation sat
        where it was until its answer was filed).
        """
        async with self.session.begin():
            conversation = await self._opened(conversation_id, created_by, question)
            return await self.agent_conversation_repository.update_touched(conversation, created_by)

    async def create_exchange(
        self,
        conversation_id: str,
        created_by: str,
        question: str,
        answer: str,
        spec: dict[str, Any] | None = None,
        agent_run_id: UUID | None = None,
        error_code: str | None = None,
    ) -> AgentConversation:
        """File one turn - the question and what came back - opening the conversation first."""
        async with self.session.begin():
            conversation = await self._opened(conversation_id, created_by, question)
            await self.agent_conversation_repository.update_touched(conversation, created_by)
            said = await self.agent_message_repository.count_by_conversation(conversation.id)
            await self.agent_message_repository.create(
                AgentMessageCreateInternal(
                    agent_conversation_id=conversation.id,
                    position=said + 1,
                    role="user",
                    text=question,
                    created_by=created_by,
                )
            )
            await self.agent_message_repository.create(
                AgentMessageCreateInternal(
                    agent_conversation_id=conversation.id,
                    position=said + 2,
                    role="assistant",
                    text=answer,
                    spec=spec,
                    agent_run_id=agent_run_id,
                    error_code=error_code,
                    created_by=created_by,
                )
            )
            return conversation

    async def delete_conversation(self, agent_conversation_id: UUID, created_by: str) -> str:
        """Forget a conversation and its transcript; a report it started stays a report.

        Answers the conversation's own id - the agent's thread is keyed by it.
        """
        async with self.session.begin():
            conversation = await self.agent_conversation_repository.get(agent_conversation_id)
            if conversation is None or conversation.created_by != created_by:
                raise NotFoundError(agent_conversation_id)
            conversation_id = conversation.conversation_id
            await self.agent_conversation_repository.delete(conversation)
        return conversation_id

    async def _opened(
        self, conversation_id: str, created_by: str, question: str
    ) -> AgentConversation:
        """The reader's conversation under the client's id, created now if there is none."""
        conversation = await self.agent_conversation_repository.get_by_conversation_id(
            conversation_id
        )
        if conversation is None:
            return await self.agent_conversation_repository.create(
                AgentConversationCreateInternal(
                    conversation_id=conversation_id,
                    title=question[:TITLE_LENGTH],
                    created_by=created_by,
                )
            )
        if conversation.created_by != created_by:
            raise NotFoundError(conversation.id)
        return conversation
