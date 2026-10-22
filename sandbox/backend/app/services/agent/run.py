# ============================================================
# Imports
# ============================================================

from __future__ import annotations

from collections.abc import Sequence
from datetime import UTC, datetime
from typing import Any
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ConflictError, NotFoundError
from app.models.agent.run import AgentRun
from app.models.agent.step import AgentStep
from app.repositories.agent.run import AgentRunRepository
from app.repositories.agent.step import AgentStepRepository
from app.schemas.agent.run import (
    INTERRUPTED,
    INTERRUPTED_DETAIL,
    QUEUED,
    AgentRunCreateInternal,
    AgentRunCreateRequest,
    AgentRunStatus,
    AgentRunUpdateInternal,
    AgentRunUpdateRequest,
)
from app.schemas.agent.step import AgentStepCreateInternal, AgentStepKind, AgentStepStatus
from app.schemas.agent.todo import AgentTodo
from app.schemas.batch.run import RUNNING


# ============================================================
# Constants
# ============================================================

STOPPED = "STOPPED"

# The codes a refusal or a swept run carries - `errors.<code>` on the screen.
STATUS_INVALID_CODE = "agent_run_status_invalid"
INTERRUPTED_CODE = "agent_run_interrupted"

# How many of a run's steps its reader is shown: a report's whole trail, in
# practice - its model-call limits bound it well below this.
STEPS_SHOWN = 100


# ============================================================
# Classes
# ============================================================


class AgentRunService:
    """A background report's row and its steps, from queued to its one ending."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.agent_run_repository = AgentRunRepository(session)
        self.agent_step_repository = AgentStepRepository(session)

    async def get_run(self, agent_run_id: UUID) -> AgentRun:
        run = await self.agent_run_repository.get(agent_run_id)
        if run is None:
            raise NotFoundError(agent_run_id)
        return run

    async def list_run_steps(self, agent_run_id: UUID) -> list[AgentStep]:
        """One run's steps in order, the first `STEPS_SHOWN`; an unknown run is a 404."""
        await self.get_run(agent_run_id)
        return await self.agent_step_repository.list_by_run(agent_run_id, 0, STEPS_SHOWN)

    async def list_conversation_runs(
        self, conversation_ids: Sequence[str], created_by: str
    ) -> list[AgentRun]:
        """The reader's reports under those conversations - the history list's activity."""
        return await self.agent_run_repository.list_by_conversations(conversation_ids, created_by)

    async def create_run(
        self, data: AgentRunCreateRequest, llm_id: UUID | None, created_by: str
    ) -> AgentRun:
        """File the ask as `QUEUED` before any work starts, so the caller can point at it."""
        internal = AgentRunCreateInternal(
            **data.model_dump(), status=QUEUED, llm_id=llm_id, created_by=created_by
        )
        async with self.session.begin():
            return await self.agent_run_repository.create(internal)

    async def update_run(
        self, agent_run_id: UUID, data: AgentRunUpdateRequest, updated_by: str
    ) -> AgentRun:
        """A reader's stop - the one change a reader makes to a report.

        `STOPPED` is the one status a reader may ask for; every other is the
        runner's to write. A report that already ended keeps the ending it had.
        """
        changes = data.model_dump(exclude_unset=True)
        if changes.get("status") != STOPPED:
            raise ConflictError("A report can only be asked to stop", STATUS_INVALID_CODE)
        async with self.session.begin():
            stop = AgentRunUpdateInternal(
                status=STOPPED, stopped_by=updated_by, updated_by=updated_by
            )
            return await self._close(await self._get(agent_run_id), stop)

    async def update_started_run(self, agent_run_id: UUID, updated_by: str) -> AgentRun:
        """Mark a queued run as working; a run stopped while it waited stays stopped."""
        async with self.session.begin():
            run = await self._get(agent_run_id)
            if run.status != QUEUED:
                return run
            return await self.agent_run_repository.update_row(
                run,
                AgentRunUpdateInternal(
                    status=RUNNING, started_at=datetime.now(UTC), updated_by=updated_by
                ),
            )

    async def update_run_todos(
        self, agent_run_id: UUID, todos: list[dict[str, Any]], updated_by: str
    ) -> AgentRun:
        """Keep the plan as the agent last wrote it - what the screen shows moving."""
        async with self.session.begin():
            run = await self._get(agent_run_id)
            return await self.agent_run_repository.update_row(
                run,
                AgentRunUpdateInternal(
                    todos=[AgentTodo.model_validate(todo).model_dump() for todo in todos],
                    updated_by=updated_by,
                ),
            )

    async def create_run_step(
        self,
        agent_run_id: UUID,
        kind: AgentStepKind,
        name: str,
        status: AgentStepStatus,
        summary: str,
        created_by: str,
    ) -> AgentStep:
        """Record one ended step at the next position of its run."""
        async with self.session.begin():
            position = await self.agent_step_repository.count_by_run(agent_run_id) + 1
            return await self.agent_step_repository.create(
                AgentStepCreateInternal(
                    agent_run_id=agent_run_id,
                    position=position,
                    kind=kind,
                    name=name[:64],
                    status=status,
                    summary=summary[:512],
                    created_by=created_by,
                )
            )

    async def update_finished_run(
        self,
        agent_run_id: UUID,
        status: AgentRunStatus,
        updated_by: str,
        *,
        title: str | None = None,
        report_spec: dict[str, Any] | None = None,
        stopped_by: str | None = None,
        error_code: str | None = None,
        error_detail: str | None = None,
    ) -> AgentRun:
        """Close a run with the ending it actually had - once.

        A stop recorded from the request and a runner that finished anyway
        would otherwise overwrite each other, and the log would keep whichever
        lost the race. The duration is measured from the stored `started_at`;
        a run stopped while still queued never started and has none.
        """
        async with self.session.begin():
            return await self._close(
                await self._get(agent_run_id),
                AgentRunUpdateInternal(
                    status=status,
                    title=title,
                    report_spec=report_spec,
                    stopped_by=stopped_by,
                    error_code=error_code,
                    error_detail=error_detail,
                    updated_by=updated_by,
                ),
            )

    async def update_interrupted_runs(self, updated_by: str) -> int:
        """Settle runs whose process never came back; report how many.

        Called at startup, before this process queues anything: whatever is
        still waiting or working belongs to a process that is gone, and its
        queue went with it.
        """
        async with self.session.begin():
            unfinished = await self.agent_run_repository.list_unfinished()
            for run in unfinished:
                await self._close(
                    run,
                    AgentRunUpdateInternal(
                        status=INTERRUPTED,
                        error_code=INTERRUPTED_CODE,
                        error_detail=INTERRUPTED_DETAIL,
                        updated_by=updated_by,
                    ),
                )
            return len(unfinished)

    async def _get(self, agent_run_id: UUID) -> AgentRun:
        """The row, read inside the caller's transaction."""
        run = await self.agent_run_repository.get(agent_run_id)
        if run is None:
            raise NotFoundError(agent_run_id)
        return run

    async def _close(self, run: AgentRun, ending: AgentRunUpdateInternal) -> AgentRun:
        if run.status not in (QUEUED, RUNNING):
            return run
        finished_at = datetime.now(UTC)
        ending.finished_at = finished_at
        if run.started_at is not None:
            started_at = run.started_at
            if started_at.tzinfo is None:
                # SQLite hands `DateTime(timezone=True)` back without its offset.
                started_at = started_at.replace(tzinfo=UTC)
            ending.duration_ms = round((finished_at - started_at).total_seconds() * 1000)
        return await self.agent_run_repository.update_row(run, ending)
