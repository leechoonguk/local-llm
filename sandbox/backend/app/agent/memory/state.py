# ============================================================
# Imports
# ============================================================

from __future__ import annotations

from typing import TYPE_CHECKING, Annotated, Any, NotRequired

from langchain.agents.middleware import AgentMiddleware, AgentState
from langchain.agents.middleware.types import PrivateStateAttr
from langgraph.channels.untracked_value import UntrackedValue
from sqlalchemy.engine import make_url

from app.core.exceptions import AgentCheckpointerUnavailableError


if TYPE_CHECKING:
    from app.agent.reads.toolkit import Toolkit


# ============================================================
# Classes
# ============================================================


class ConversationState(AgentState):
    """What a conversation carries from turn to turn beside its messages.

    `refs` names every result the conversation bound (ref -> call id), merged
    so two reads of one model answer - or two collectors at once - both land.
    `subject` is the conditions a follow-up narrows further, the last write
    winning. `run_from` is where this run's messages begin in the thread: the
    answer step is this run's, never a turn before it.
    """

    refs: Annotated[NotRequired[dict[str, str]], _merged_refs]
    subject: Annotated[NotRequired[dict[str, Any]], _latest_subject]
    run_from: Annotated[NotRequired[int], UntrackedValue, PrivateStateAttr]


class ConversationMemory(AgentMiddleware[ConversationState, Any, Any]):
    """Keeps a toolkit's refs and subject in the graph's state - the thread's, when it has one.

    The toolkit is resumed from the state as the run starts, so a turn binds
    and inspects what an earlier turn bound. Its refs and subject are written
    back before every model call and as the run ends - from the run's own
    hooks, never from a tool's answer: two reads of one model answer are one
    superstep, and the state is written once per hook. The result bodies stay
    in the tool store; the state holds names, never pages.
    """

    state_schema = ConversationState

    def __init__(self, toolkit: Toolkit) -> None:
        super().__init__()
        self.toolkit = toolkit

    async def abefore_agent(self, state: ConversationState, runtime: Any) -> dict[str, Any]:
        self.toolkit.resume(state.get("refs") or {}, state.get("subject") or {})
        return {"run_from": max(len(state["messages"]) - 1, 0)}

    async def abefore_model(self, state: ConversationState, runtime: Any) -> dict[str, Any] | None:
        return self._kept(state)

    async def aafter_agent(self, state: ConversationState, runtime: Any) -> dict[str, Any] | None:
        return self._kept(state)

    def _kept(self, state: ConversationState) -> dict[str, Any] | None:
        """The toolkit's refs and subject, where the state does not hold them yet."""
        update: dict[str, Any] = {}
        if self.toolkit.refs != (state.get("refs") or {}):
            update["refs"] = dict(self.toolkit.refs)
        subject = self.toolkit.next_subject
        if subject != (state.get("subject") or {}):
            update["subject"] = subject
        return update or None


# ============================================================
# Functions
# ============================================================


def _merged_refs(held: dict[str, str] | None, added: dict[str, str] | None) -> dict[str, str]:
    """The refs a write adds over those the state held - a ref is never unnamed."""
    return {**(held or {}), **(added or {})}


def _latest_subject(_held: dict[str, Any] | None, written: dict[str, Any]) -> dict[str, Any]:
    """The subject last written: a turn that opens a new one drops the old."""
    return written


def checkpoint_conninfo(database_url: str) -> str:
    """The checkpointer's connection string: the app's database, as psycopg names it.

    The app's URL names its SQLAlchemy driver (`postgresql+asyncpg`); psycopg
    takes the bare scheme. A database that is no PostgreSQL has no saver - a
    process-memory one would lose every conversation on restart.
    """
    url = make_url(database_url)
    if url.get_backend_name() != "postgresql":
        raise AgentCheckpointerUnavailableError(url.get_backend_name())
    return url.set(drivername="postgresql").render_as_string(hide_password=False)


def chat_thread(user_id: str, conversation_id: str) -> str:
    """A chat conversation's checkpointer thread, keyed by its asker as well as its id.

    A conversation id is the client's; a guessed one names another thread,
    never someone else's.
    """
    return f"chat:{user_id}:{conversation_id}"
