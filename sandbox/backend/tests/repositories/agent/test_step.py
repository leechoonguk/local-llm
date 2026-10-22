"""AgentStepRepository tests - one run's steps in position order, counted per run."""

from __future__ import annotations

import pytest

from app.repositories.agent.run import AgentRunRepository
from app.repositories.agent.step import AgentStepRepository
from app.schemas.agent.run import AgentRunCreateInternal
from app.schemas.agent.step import AgentStepCreateInternal


def _step(agent_run_id, position: int) -> AgentStepCreateInternal:
    return AgentStepCreateInternal(
        agent_run_id=agent_run_id,
        position=position,
        kind="TOOL",
        name="library_search_titles",
        status="SUCCEEDED",
        summary=f"r{position}",
        created_by="runner",
    )


@pytest.mark.asyncio
async def test_steps_are_listed_in_position_order_and_counted_per_run(factory) -> None:
    """Another run's steps are neither listed nor counted."""
    async with factory() as session, session.begin():
        runs = AgentRunRepository(session)
        mine = await runs.create(
            AgentRunCreateInternal(status="RUNNING", question="a", created_by="u")
        )
        other = await runs.create(
            AgentRunCreateInternal(status="RUNNING", question="b", created_by="u")
        )
        steps = AgentStepRepository(session)
        await steps.create(_step(mine.id, 2))
        await steps.create(_step(mine.id, 1))
        await steps.create(_step(other.id, 1))

    async with factory() as session:
        steps = AgentStepRepository(session)
        assert [step.summary for step in await steps.list_by_run(mine.id)] == ["r1", "r2"]
        assert await steps.count_by_run(mine.id) == 2
