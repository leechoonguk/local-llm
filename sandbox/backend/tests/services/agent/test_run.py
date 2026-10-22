"""AgentRunService tests - a report's row from queued to its one ending, and its steps."""

from __future__ import annotations

from uuid import uuid4

import pytest

from app.core.exceptions import ConflictError, NotFoundError
from app.models.agent.run import AgentRun
from app.schemas.agent.run import AgentRunCreateRequest, AgentRunUpdateRequest
from app.services.agent.run import AgentRunService


MISSING_UUID = uuid4()


async def _queued(factory, question: str = "3년치 분석") -> AgentRun:
    async with factory() as session:
        return await AgentRunService(session).create_run(
            AgentRunCreateRequest(question=question, conversation_id="conv"), None, "api-actor"
        )


@pytest.mark.asyncio
async def test_a_run_moves_from_queued_to_one_ending_with_its_plan_and_steps(factory) -> None:
    """Queued, started, planned, stepped, finished - and an ending is written once.

    A stop recorded from a request and a runner that finished anyway would
    otherwise overwrite each other; the second ending is ignored.
    """
    run = await _queued(factory)
    assert (run.status, run.started_at, run.finished_at) == ("QUEUED", None, None)

    async with factory() as session:
        started = await AgentRunService(session).update_started_run(run.id, "runner")
    assert started.status == "RUNNING" and started.started_at is not None
    async with factory() as session:
        again = await AgentRunService(session).update_started_run(run.id, "runner")
    # SQLite hands the column back without its offset; the instant is what matters.
    assert again.started_at is not None
    assert again.started_at.replace(tzinfo=None) == started.started_at.replace(tzinfo=None)

    todos = [{"content": "수집", "status": "in_progress"}, {"content": "작성", "status": "pending"}]
    async with factory() as session:
        planned = await AgentRunService(session).update_run_todos(run.id, todos, "runner")
    assert planned.todos == todos

    async with factory() as session:
        service = AgentRunService(session)
        first = await service.create_run_step(
            run.id, "TASK", "general-purpose", "SUCCEEDED", "수집", "r"
        )
        second = await service.create_run_step(run.id, "TOOL", "x" * 80, "FAILED", "y" * 600, "r")
    assert (first.position, second.position) == (1, 2)
    assert (len(second.name), len(second.summary)) == (64, 512), "cut to the columns"

    async with factory() as session:
        finished = await AgentRunService(session).update_finished_run(
            run.id, "SUCCEEDED", "runner", title="보고서", report_spec={"root": "a"}
        )
    assert (finished.status, finished.title, finished.report_spec) == (
        "SUCCEEDED",
        "보고서",
        {"root": "a"},
    )
    assert finished.duration_ms is not None and finished.duration_ms >= 0
    async with factory() as session:
        late = await AgentRunService(session).update_finished_run(
            run.id, "STOPPED", "api-actor", stopped_by="api-actor"
        )
    assert (late.status, late.stopped_by) == ("SUCCEEDED", None)

    async with factory() as session:
        service = AgentRunService(session)
        assert (await service.get_run(run.id)).todos == todos
        assert [s.position for s in await service.list_run_steps(run.id)] == [1, 2]


@pytest.mark.asyncio
async def test_a_reader_may_stop_a_report_and_ask_for_nothing_else(factory) -> None:
    """`STOPPED` is the one status a reader asks for; stopped while queued, it never starts."""
    run = await _queued(factory)
    async with factory() as session:
        with pytest.raises(ConflictError) as refused:
            await AgentRunService(session).update_run(
                run.id, AgentRunUpdateRequest(status="RUNNING"), "api-actor"
            )
    assert refused.value.code == "agent_run_status_invalid"

    async with factory() as session:
        stopped = await AgentRunService(session).update_run(
            run.id, AgentRunUpdateRequest(status="STOPPED"), "api-actor"
        )
    assert (stopped.status, stopped.stopped_by, stopped.duration_ms) == (
        "STOPPED",
        "api-actor",
        None,
    )
    async with factory() as session:
        dequeued = await AgentRunService(session).update_started_run(run.id, "runner")
    assert (dequeued.status, dequeued.started_at) == ("STOPPED", None)


@pytest.mark.asyncio
async def test_startup_settles_every_run_a_dead_process_left(factory) -> None:
    """Queued and running rows become INTERRUPTED; an ended one is left as it ended."""
    waiting = await _queued(factory, "a")
    working = await _queued(factory, "b")
    ended = await _queued(factory, "c")
    async with factory() as session:
        await AgentRunService(session).update_started_run(working.id, "runner")
    async with factory() as session:
        await AgentRunService(session).update_finished_run(ended.id, "FAILED", "runner")

    async with factory() as session:
        settled = await AgentRunService(session).update_interrupted_runs("runner")

    assert settled == 2
    async with factory() as session:
        service = AgentRunService(session)
        statuses = [(await service.get_run(r.id)).status for r in (waiting, working, ended)]
        interrupted = await service.get_run(waiting.id)
    assert statuses == ["INTERRUPTED", "INTERRUPTED", "FAILED"]
    assert interrupted.error_code == "agent_run_interrupted"


@pytest.mark.asyncio
async def test_conversation_runs_are_the_readers_own_under_the_ids_named(factory) -> None:
    """The history's activity reads one reader's reports under the conversations listed.

    A run under a conversation not listed, or another reader's under a listed
    one, is not in the answer; no ids asked is no query - the page may be empty.
    """
    mine = await _queued(factory)
    async with factory() as session:
        service = AgentRunService(session)
        await service.create_run(
            AgentRunCreateRequest(question="다른 대화", conversation_id="other"), None, "api-actor"
        )
        await service.create_run(
            AgentRunCreateRequest(question="남의 것", conversation_id="conv"), None, "someone"
        )
    async with factory() as session:
        service = AgentRunService(session)
        theirs = await service.list_conversation_runs(["conv", "unknown"], "api-actor")
        none = await service.list_conversation_runs([], "api-actor")
    assert [run.id for run in theirs] == [mine.id]
    assert none == []


@pytest.mark.asyncio
async def test_an_unknown_run_is_not_found_everywhere(factory) -> None:
    """A guessed id is a 404, never an empty trail or a silent no-op."""
    for call in (
        lambda s: s.get_run(MISSING_UUID),
        lambda s: s.list_run_steps(MISSING_UUID),
        lambda s: s.update_started_run(MISSING_UUID, "r"),
        lambda s: s.update_run_todos(MISSING_UUID, [], "r"),
        lambda s: s.update_run(MISSING_UUID, AgentRunUpdateRequest(status="STOPPED"), "r"),
        lambda s: s.update_finished_run(MISSING_UUID, "FAILED", "r"),
    ):
        async with factory() as session:
            with pytest.raises(NotFoundError):
                await call(AgentRunService(session))
