# ============================================================
# Imports
# ============================================================

from __future__ import annotations

import asyncio
import time
from collections.abc import AsyncIterator, Callable
from contextlib import suppress
from dataclasses import dataclass
from datetime import UTC, datetime
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from app.agent.memory.transcript import file_exchange
from app.agent.roles.chat import ReportRequested, TurnSettled, TurnStep
from app.agent.screen.spec import Patch
from app.core.exceptions import (
    NOT_FOUND_CODE,
    SERVICE_UNAVAILABLE_CODE,
    AgentAnswerMissingError,
    ConflictError,
    NotFoundError,
    ServiceUnavailableError,
)


# ============================================================
# Constants
# ============================================================

#: Why a second turn on a conversation whose turn is still running is refused - `errors.<code>`.
TURN_RUNNING_CODE = "agent_turn_running"

#: A turn the reader stopped, filed as its answer's `error_code` and said to
#: every subscriber as the turn's last piece - the question stays in the
#: transcript, and every screen following it draws the answer as stopped.
TURN_STOPPED_CODE = "agent_turn_stopped"

# How long an ended turn stays readable after it ended: a subscriber mid-replay
# finishes; past it the transcript is the record.
TURN_RETAIN_SECONDS = 60


# ============================================================
# Classes
# ============================================================


@dataclass(frozen=True, slots=True)
class TurnFailed:
    """The turn ended badly - the stream's `error` event, filed as the failure's code."""

    code: str


TurnPiece = Patch | ReportRequested | TurnStep | TurnSettled | TurnFailed


class LiveTurn:
    """One turn as the runner holds it: every piece so far, and whether it is over.

    A subscriber reads the pieces from the first, so a reconnecting client
    sees the whole turn again; `_changed` wakes every waiting subscriber and
    is replaced, so a late one never waits on an event already set.
    `started_at` is when it began - what the list says beside a running turn,
    and what a subscriber's progress line counts its seconds from
    (`elapsed_ms`, said as `duration_ms`, measured here so no two clocks are compared).
    """

    def __init__(self, turn_id: str, conversation_id: str, owner: str, question: str) -> None:
        self.turn_id = turn_id
        self.conversation_id = conversation_id
        self.owner = owner
        self.question = question
        self.started_at = datetime.now(UTC)
        self._began = time.monotonic()
        self.pieces: list[TurnPiece] = []
        self.task: asyncio.Task[None] | None = None
        self.stopped = False
        self.done = False
        self.ended_at: float | None = None
        self._changed = asyncio.Event()

    def append(self, piece: TurnPiece) -> None:
        """Land one piece and wake every subscriber waiting for it."""
        self.pieces.append(piece)
        self._changed.set()
        self._changed = asyncio.Event()

    def elapsed_ms(self) -> int:
        """How long the turn has run, in milliseconds - said as a subscription takes it up."""
        return round((time.monotonic() - self._began) * 1000)

    def close(self) -> None:
        """The turn is over: subscribers drain what landed and stop."""
        self.done = True
        self.ended_at = time.monotonic()
        self._changed.set()

    async def follow(self) -> AsyncIterator[TurnPiece]:
        """Every piece so far, then each as it lands, until the turn is done."""
        index = 0
        while True:
            while index < len(self.pieces):
                yield self.pieces[index]
                index += 1
            if self.done:
                return
            await self._changed.wait()


class TurnRunner:
    """Runs chat turns as tasks of this process, past the request that started them.

    The stream a request opens is one subscription to a turn, not the turn:
    a closed tab loses the subscription and the turn ends and files itself.
    One turn per conversation at a time; the registry is process memory, as
    the report queue is, so a restart loses every live turn unfiled.
    """

    def __init__(self, session_factory: Callable[[], AsyncSession]) -> None:
        self.session_factory = session_factory
        self.turns: dict[str, LiveTurn] = {}

    def begin(
        self,
        *,
        turn_id: str,
        conversation_id: str,
        owner: str,
        question: str,
        stream: AsyncIterator[Patch | ReportRequested | TurnStep | TurnSettled],
    ) -> LiveTurn:
        """Start the turn's task and register it; a conversation already answering is refused."""
        self._sweep()
        existing = self.live(conversation_id, owner)
        if existing is not None:
            raise ConflictError(
                f"turn {existing.turn_id} is running on {conversation_id}", code=TURN_RUNNING_CODE
            )
        turn = LiveTurn(turn_id, conversation_id, owner, question)
        turn.task = asyncio.create_task(self._execute(turn, stream))
        self.turns[turn_id] = turn
        return turn

    def get(self, turn_id: str, owner: str) -> LiveTurn | None:
        """The reader's own turn by id; another reader's is not found."""
        turn = self.turns.get(turn_id)
        if turn is None or turn.owner != owner:
            return None
        return turn

    def live(self, conversation_id: str, owner: str) -> LiveTurn | None:
        """The turn still running on that conversation, if any."""
        return self.running(owner).get(conversation_id)

    def running(self, owner: str) -> dict[str, LiveTurn]:
        """The reader's turns not yet done, by conversation id."""
        return {
            turn.conversation_id: turn
            for turn in self.turns.values()
            if turn.owner == owner and not turn.done
        }

    def cancel(self, turn_id: str, owner: str) -> None:
        """Stop the reader's turn; it files its question and a stopped answer as it ends.

        A second stop while the first is filing is a no-op - cancelling the
        filing would lose the question the stop exists to keep.
        """
        turn = self.get(turn_id, owner)
        if turn is None:
            raise NotFoundError(UUID(turn_id))
        if not turn.done and not turn.stopped and turn.task is not None:
            turn.stopped = True
            turn.task.cancel()

    async def aclose(self) -> None:
        """Cancel every turn still running and wait for each to stop."""
        tasks = [turn.task for turn in self.turns.values() if not turn.done and turn.task]
        for task in tasks:
            task.cancel()
        for task in tasks:
            with suppress(asyncio.CancelledError):
                await task

    async def _execute(
        self,
        turn: LiveTurn,
        stream: AsyncIterator[Patch | ReportRequested | TurnStep | TurnSettled],
    ) -> None:
        """One turn from its first piece to its ending, filed before the ending is seen.

        The exchange is filed before `TurnSettled` lands: a subscriber that
        read `end` reads the list again and must find the conversation there.
        The reader's stop files the question and a `TURN_STOPPED_CODE` answer -
        measured before: a stopped turn filed nothing, and a reload drew its
        conversation with no question in it - and then lands as the turn's
        last piece, so every subscriber's stream ends on it: measured before,
        a stop in one tab closed the other tab's stream with no ending event,
        and that tab drew the stop as a lost network. A cancellation that is
        no stop (the server shutting down) files nothing and says nothing;
        either one is raised on.
        """
        agent_run_id: UUID | None = None
        try:
            async for piece in stream:
                if isinstance(piece, ReportRequested):
                    agent_run_id = UUID(piece.agent_run_id)
                if isinstance(piece, TurnSettled):
                    await file_exchange(
                        self.session_factory,
                        conversation_id=turn.conversation_id,
                        actor=turn.owner,
                        question=turn.question,
                        reply=piece.text,
                        spec=piece.spec,
                        agent_run_id=agent_run_id,
                    )
                turn.append(piece)
        except (ServiceUnavailableError, NotFoundError) as exc:
            code = NOT_FOUND_CODE if isinstance(exc, NotFoundError) else SERVICE_UNAVAILABLE_CODE
            if isinstance(exc, AgentAnswerMissingError):
                code = exc.code
            if isinstance(exc, ServiceUnavailableError):
                await file_exchange(
                    self.session_factory,
                    conversation_id=turn.conversation_id,
                    actor=turn.owner,
                    question=turn.question,
                    reply="",
                    agent_run_id=agent_run_id,
                    error_code=code,
                )
            turn.append(TurnFailed(code))
        except asyncio.CancelledError:
            if turn.stopped:
                # Shielded: the filing outlives a second cancellation (a shutdown mid-stop).
                await asyncio.shield(
                    file_exchange(
                        self.session_factory,
                        conversation_id=turn.conversation_id,
                        actor=turn.owner,
                        question=turn.question,
                        reply="",
                        agent_run_id=agent_run_id,
                        error_code=TURN_STOPPED_CODE,
                    )
                )
                turn.append(TurnFailed(TURN_STOPPED_CODE))
            raise
        finally:
            turn.close()

    def _sweep(self) -> None:
        """Forget turns ended longer than `TURN_RETAIN_SECONDS` ago - the transcript holds them."""
        cutoff = time.monotonic() - TURN_RETAIN_SECONDS
        for turn_id, turn in list(self.turns.items()):
            if turn.done and turn.ended_at is not None and turn.ended_at < cutoff:
                del self.turns[turn_id]
