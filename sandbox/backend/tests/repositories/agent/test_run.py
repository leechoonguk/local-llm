"""AgentRunRepository tests - the unfinished rows a restart settles."""

from __future__ import annotations

from datetime import UTC, datetime

import pytest

from app.repositories.agent.run import AgentRunRepository
from app.schemas.agent.run import AgentRunCreateInternal, AgentRunUpdateInternal


def _run(question: str) -> AgentRunCreateInternal:
    return AgentRunCreateInternal(status="QUEUED", question=question, created_by="api-actor")


@pytest.mark.asyncio
async def test_unfinished_runs_are_the_queued_and_running_ones(factory) -> None:
    """An ended run is not the sweep's; waiting and working ones are."""
    async with factory() as session, session.begin():
        repository = AgentRunRepository(session)
        waiting = await repository.create(_run("waiting"))
        working = await repository.update_row(
            await repository.create(_run("working")),
            AgentRunUpdateInternal(status="RUNNING", updated_by="runner"),
        )
        await repository.update_row(
            await repository.create(_run("ended")),
            AgentRunUpdateInternal(
                status="FAILED", finished_at=datetime.now(UTC), updated_by="runner"
            ),
        )

    async with factory() as session:
        repository = AgentRunRepository(session)
        unfinished = {run.id for run in await repository.list_unfinished()}
        assert unfinished == {waiting.id, working.id}
        assert (await repository.get(working.id)) is not None
