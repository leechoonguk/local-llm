"""The turn runner: turns that outlive their stream, replayed, refused twice, stopped and swept."""

from __future__ import annotations

import asyncio
import time
from collections.abc import AsyncIterator
from uuid import uuid4

import pytest

from app.agent.roles.chat import ReportRequested, TurnSettled
from app.agent.roles.turns import (
    TURN_RETAIN_SECONDS,
    TURN_STOPPED_CODE,
    LiveTurn,
    TurnFailed,
    TurnPiece,
    TurnRunner,
)
from app.agent.screen.spec import Patch
from app.core.exceptions import (
    AgentAnswerMissingError,
    ConflictError,
    LlmUnavailableError,
    NotFoundError,
)
from app.services.agent.conversation import AgentConversationService


PATCHES = [Patch("add", "/root", "t"), Patch("add", "/elements/t", {"type": "Text"})]

Streamed = Patch | ReportRequested | TurnSettled


async def _pieces(*pieces: Streamed, error: Exception | None = None) -> AsyncIterator[Streamed]:
    for piece in pieces:
        yield piece
    if error is not None:
        raise error


async def _held(gate: asyncio.Event) -> AsyncIterator[Streamed]:
    yield PATCHES[0]
    await gate.wait()


async def _collected(runner: TurnRunner, turn_id: str, owner: str = "tester") -> list[TurnPiece]:
    live = runner.get(turn_id, owner)
    assert live is not None
    return [piece async for piece in live.follow()]


async def _filed(factory, owner: str = "tester") -> list[tuple[str, str, str | None]]:
    """Every message filed under the owner's conversations: (role, text, error_code)."""
    async with factory() as session:
        service = AgentConversationService(session)
        rows = []
        for conversation in await service.list_conversations(owner):
            for message in await service.list_messages(conversation.id, owner):
                rows.append((message.role, message.text, message.error_code))
        return rows


def _begin(runner: TurnRunner, stream: AsyncIterator[Streamed], **named: str) -> str:
    turn_id = str(uuid4())
    runner.begin(
        turn_id=turn_id,
        conversation_id=named.get("conversation_id", "c1"),
        owner=named.get("owner", "tester"),
        question=named.get("question", "질문"),
        stream=stream,
    )
    return turn_id


@pytest.mark.asyncio
async def test_a_turn_is_followed_live_and_replayed_whole_after_it_ended(factory) -> None:
    """A subscriber mid-turn gets each piece as it lands; one after the end gets them all again.

    The replay is what a reloaded tab rebuilds its bubble from - a turn read
    from its second piece would be missing its root.
    """
    runner = TurnRunner(factory)
    settled = TurnSettled(text="답", spec={"root": "t"})
    turn_id = _begin(runner, _pieces(*PATCHES, settled))

    live = await _collected(runner, turn_id)
    assert live == [*PATCHES, settled]
    assert await _collected(runner, turn_id) == live, "replayed from the first piece"
    assert runner.running("tester") == {}
    assert await _filed(factory) == [("user", "질문", None), ("assistant", "답", None)]


@pytest.mark.asyncio
async def test_one_turn_per_conversation_but_readers_do_not_share_one(factory) -> None:
    """A second turn on a conversation still answering is refused with its own code.

    Two turns on one thread would interleave their checkpoints; another reader's
    conversation of the same client id is a thread of its own.
    """
    runner = TurnRunner(factory)
    gate = asyncio.Event()
    turn_id = _begin(runner, _held(gate))
    await asyncio.sleep(0)
    assert runner.running("tester")["c1"].turn_id == turn_id

    with pytest.raises(ConflictError) as refused:
        _begin(runner, _pieces())
    assert refused.value.code == "agent_turn_running"
    other = _begin(runner, _pieces(), owner="someone-else")
    assert runner.get(other, "tester") is None, "another reader's turn is not found"
    assert runner.get(turn_id, "someone-else") is None

    gate.set()
    await _collected(runner, turn_id)
    assert runner.running("tester") == {}


@pytest.mark.asyncio
async def test_a_failed_turn_ends_on_its_code_and_files_the_failure(factory) -> None:
    """A provider failure is one `TurnFailed` and a filed error; a missing answer keeps its code.

    A conversation id not the reader's is `not_found` and files nothing - there
    is no conversation of theirs to file under.
    """
    runner = TurnRunner(factory)
    down = _begin(runner, _pieces(PATCHES[0], error=LlmUnavailableError("unreachable", "down")))
    assert await _collected(runner, down) == [PATCHES[0], TurnFailed("service_unavailable")]
    assert await _filed(factory) == [
        ("user", "질문", None),
        ("assistant", "", "service_unavailable"),
    ]

    missing_answer = AgentAnswerMissingError("no answer")
    unanswered = _begin(runner, _pieces(error=missing_answer), conversation_id="c2")
    assert await _collected(runner, unanswered) == [TurnFailed("agent_answer_missing")]
    assert sorted(await _filed(factory), key=lambda row: row[2] or "") == [
        ("user", "질문", None),
        ("user", "질문", None),
        ("assistant", "", "agent_answer_missing"),
        ("assistant", "", "service_unavailable"),
    ]

    missing = _begin(runner, _pieces(error=NotFoundError(uuid4())), conversation_id="c3")
    assert await _collected(runner, missing) == [TurnFailed("not_found")]
    assert len(await _filed(factory)) == 4, "nothing filed for a conversation not theirs"


@pytest.mark.asyncio
async def test_a_stopped_turn_files_its_question_and_a_report_it_filed_is_kept(factory) -> None:
    """A stop files the question and a stopped answer, then ends every subscription on it.

    An unknown or another reader's id is 404. Measured before: a stopped turn
    filed nothing, and a reload drew its conversation without the question;
    and a stop said nothing to the other subscribers, whose streams closed
    with no ending and read as a lost network. The report a turn filed before it
    ended outlives the turn - the filed exchange names it, as `run` did.
    """
    runner = TurnRunner(factory)
    gate = asyncio.Event()
    turn_id = _begin(runner, _held(gate))
    await asyncio.sleep(0)

    with pytest.raises(NotFoundError):
        runner.cancel(str(uuid4()), "tester")
    with pytest.raises(NotFoundError):
        runner.cancel(turn_id, "someone-else")
    runner.cancel(turn_id, "tester")
    assert await _collected(runner, turn_id) == [PATCHES[0], TurnFailed(TURN_STOPPED_CODE)], (
        "every subscriber's stream ends on the stop, not on a silent close"
    )
    stopped = runner.get(turn_id, "tester")
    assert stopped is not None and stopped.done is True
    assert await _filed(factory) == [("user", "질문", None), ("assistant", "", TURN_STOPPED_CODE)]
    runner.cancel(turn_id, "tester")
    assert len(await _filed(factory)) == 2, "a stop of an ended turn files nothing more"

    run_id = uuid4()
    reported = _begin(
        runner,
        _pieces(ReportRequested(str(run_id)), TurnSettled(text="보고서", spec=None)),
    )
    await _collected(runner, reported)
    async with factory() as session:
        service = AgentConversationService(session)
        conversation = await service.get_conversation_by_conversation_id("c1", "tester")
        assert conversation is not None
        messages = await service.list_messages(conversation.id, "tester")
    assert messages[-1].agent_run_id == run_id


@pytest.mark.asyncio
async def test_an_ended_turn_is_forgotten_after_its_retention(factory) -> None:
    """Past `TURN_RETAIN_SECONDS` an ended turn is swept as the next one begins.

    Kept forever, every turn ever answered would stay in process memory; swept
    at once, a subscriber that reconnected a second late would find nothing.
    """
    runner = TurnRunner(factory)
    ended = _begin(runner, _pieces())
    await _collected(runner, ended)
    live = runner.get(ended, "tester")
    assert live is not None and live.ended_at is not None
    live.ended_at = time.monotonic() - TURN_RETAIN_SECONDS - 1
    kept = _begin(runner, _pieces(), conversation_id="c2")
    await _collected(runner, kept)

    assert runner.get(ended, "tester") is None
    assert runner.get(kept, "tester") is not None

    gate = asyncio.Event()
    held = _begin(runner, _held(gate), conversation_id="c3")
    await asyncio.sleep(0)
    await runner.aclose()
    assert runner.running("tester") == {}
    assert await _collected(runner, held) == [PATCHES[0]]
    assert await _filed(factory) == [], "a shutdown is no reader's stop and files nothing"


def test_a_live_turn_says_how_long_it_has_run() -> None:
    """A subscription takes the turn up with its age, counted from when it began."""
    live = LiveTurn("t", "c", "owner", "q")
    assert live.elapsed_ms() >= 0
