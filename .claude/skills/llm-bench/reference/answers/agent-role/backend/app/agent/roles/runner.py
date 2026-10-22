# ============================================================
# Imports
# ============================================================

from __future__ import annotations

import asyncio
import hashlib
import json
from collections.abc import Callable
from contextlib import suppress
from datetime import timedelta
from typing import Any, cast
from uuid import UUID

from langchain_core.messages import AIMessage
from langgraph.types import UpdatesStreamPart
from openinference.semconv.trace import OpenInferenceSpanKindValues, SpanAttributes
from opentelemetry.trace import Tracer
from sqlalchemy.ext.asyncio import AsyncSession

from app.agent.harness.build import recursion_limit, settled_answer
from app.agent.harness.role import TASK_TOOL_NAME
from app.agent.reads.api import AgentApi
from app.agent.reads.executor import Executor, TurnContext
from app.agent.reads.store import ToolStore
from app.agent.reads.toolkit import Toolkit
from app.agent.registry import DOMAIN
from app.agent.roles.llm import chat_model
from app.agent.roles.prompt import AGENT_PROMPT
from app.agent.roles.report import PLANNER_MODEL_CALLS, Report, ReportDesk, report_agent
from app.core.exceptions import (
    SERVICE_UNAVAILABLE_CODE,
    AuthenticationError,
    ServiceUnavailableError,
)
from app.core.llm import LlmModels, is_provider_failure
from app.core.security import create_access_token
from app.core.tracing import traced_llm
from app.core.widths import ERROR_DETAIL_LENGTH
from app.models.agent.run import AgentRun
from app.schemas.agent.run import AgentRunCreateRequest, AgentRunStatus
from app.schemas.batch.run import RUNNING
from app.services.agent.prompt import AgentPromptService
from app.services.agent.run import AgentRunService
from app.services.component import ComponentService
from app.services.llm import LlmService
from app.services.user import UserService


# ============================================================
# Constants
# ============================================================

#: Who the runner writes a row as - not a user, as `SCHEDULER_ACTOR` is not.
RUNNER_ACTOR = "agent-runner"

# A report is minutes, not an afternoon. Measured on gemini-2.5-flash: a plan,
# two collector hand-offs and a submit took well under two; ten is room for a
# slow model and still an answer the same coffee break.
RUN_TIMEOUT_SECONDS = 600

# The `agent_prompt` rows a report runs with: the writer's, the collector's and
# the summarizer's.
REPORT_PROMPT = "REPORT"
COLLECTOR_PROMPT = "COLLECTOR"
SUMMARY_PROMPT = "SUMMARY"

# How a run ended badly - `errors.<code>` on the screen that shows it.
TIMEOUT_CODE = "agent_run_timeout"
FAILED_CODE = "agent_run_failed"
REPORT_MISSING_CODE = "agent_report_missing"


# ============================================================
# Classes
# ============================================================


class AgentRunner:
    """Runs queued reports one at a time, in this process, for as long as the app lives.

    One at a time: a report is a stream of model calls, and two in parallel
    would halve each one's share of the provider's rate limit for no one's
    gain. The queue is process memory - a restart loses it, which is why the
    startup sweep marks every `QUEUED` and `RUNNING` row `INTERRUPTED`.

    A stop is written to the row by the request (`STOPPED`, `stopped_by`); the
    runner learns of it by `cancel` when the run is its own, and by reading the
    row between steps when it is not, and in both cases stops without writing
    an ending over the one already there.
    """

    def __init__(
        self,
        session_factory: Callable[[], AsyncSession],
        models: LlmModels,
        store: ToolStore,
        tracer: Tracer,
        agent_api: AgentApi,
    ) -> None:
        self.session_factory = session_factory
        self.models = models
        self.store = store
        self.tracer = tracer
        self.agent_api = agent_api
        self.queue: asyncio.Queue[UUID] = asyncio.Queue()
        self.worker: asyncio.Task[None] | None = None
        self.current: tuple[UUID, asyncio.Task[None]] | None = None

    async def start(self) -> int:
        """Settle what a previous process left, then start taking runs; report how many settled."""
        async with self.session_factory() as session:
            settled = await AgentRunService(session).update_interrupted_runs(RUNNER_ACTOR)
        self.worker = asyncio.create_task(self._work())
        return settled

    async def request(
        self, asked: AgentRunCreateRequest, llm_id: UUID | None, created_by: str
    ) -> UUID:
        """File a report as `QUEUED` and queue it; the id is what the chat points at."""
        async with self.session_factory() as session:
            run = await AgentRunService(session).create_run(asked, llm_id, created_by)
        self.submit(run.id)
        return run.id

    def submit(self, agent_run_id: UUID) -> None:
        """Queue a run whose row is already `QUEUED`."""
        self.queue.put_nowait(agent_run_id)

    def cancel(self, agent_run_id: UUID) -> None:
        """Stop the run this process is executing now, when it is that one."""
        if self.current is not None and self.current[0] == agent_run_id:
            self.current[1].cancel()

    async def aclose(self) -> None:
        """Stop the run in flight and the worker; the next startup settles the row."""
        if self.current is not None:
            self.current[1].cancel()
        if self.worker is not None:
            self.worker.cancel()
            with suppress(asyncio.CancelledError):
                await self.worker

    async def _work(self) -> None:
        while True:
            agent_run_id = await self.queue.get()
            task = asyncio.create_task(self._execute(agent_run_id))
            self.current = (agent_run_id, task)
            # `wait`, not `await`: a stopped run's cancellation ends the run,
            # never the worker that is waiting on it.
            await asyncio.wait([task])
            self.current = None

    async def _execute(self, agent_run_id: UUID) -> None:
        """One run from its start to the one ending it gets."""
        async with self.session_factory() as session:
            run = await AgentRunService(session).update_started_run(agent_run_id, RUNNER_ACTOR)
        if run.status != RUNNING:
            # Stopped while it waited: the request wrote the ending already.
            return
        try:
            async with asyncio.timeout(RUN_TIMEOUT_SECONDS):
                report = await self._report(run)
        except TimeoutError:
            await self._close(agent_run_id, "FAILED", error_code=TIMEOUT_CODE)
            return
        except ServiceUnavailableError as exc:
            await self._close(
                agent_run_id, "FAILED", error_code=SERVICE_UNAVAILABLE_CODE, error=exc
            )
            return
        except Exception as exc:
            code = SERVICE_UNAVAILABLE_CODE if is_provider_failure(exc) else FAILED_CODE
            await self._close(agent_run_id, "FAILED", error_code=code, error=exc)
            return
        if report is None:
            # Stopped from another process, or the writer ended without submitting.
            await self._close(agent_run_id, "FAILED", error_code=REPORT_MISSING_CODE)
            return
        await self._close(agent_run_id, "SUCCEEDED", report=report)

    async def _report(self, run: AgentRun) -> Report | None:
        """Run the report agent over the run's ask; None when it never submitted.

        The ask is one JSON object, `{question, subject}` (`_asked`), and the
        whole of what the planner is given: a hand-off stands on its own, as
        deepagents' own `task` does, and the chat's thread is not the report's.
        Measured: "모든 제품으로 보고서 만들어줘", asked after a report on one
        registry entry's users, was rewritten as "모든 제품 목록" and the report
        counted every row in the ledger (1,856,644). The subject is the
        chat's `query_entity`-shaped statement of what the report is about -
        checked as a query before the run was filed - so the question alone
        no longer carries it; `request_report` asks for a question that names
        what it means.
        """
        actor = run.created_by or RUNNER_ACTOR
        async with self.session_factory() as session:
            llm = await LlmService(session).get_active_llm()
            catalog = await ComponentService(session).list_enabled_components()
            prompts = AgentPromptService(session)
            agent_prompt = await prompts.get_active_prompt(AGENT_PROMPT)
            planner = await prompts.get_active_prompt(REPORT_PROMPT)
            collector = await prompts.get_active_prompt(COLLECTOR_PROMPT)
            summarizer = await prompts.get_active_prompt(SUMMARY_PROMPT)
            asker = await UserService(session).get_by_username(actor)
        if asker is None:
            # The run reads as nobody: no bearer can be minted, so it fails as a run does.
            raise AuthenticationError()
        # The run reads as its asker: a token minted for exactly as long as a
        # run may take, since the chat's own bearer may expire before it ends.
        token = create_access_token(str(asker.id), timedelta(seconds=RUN_TIMEOUT_SECONDS))
        context = TurnContext(
            user_id=actor,
            conversation_id=f"agent_run:{run.id}",
            turn_id=str(run.id),
            token=token,
        )
        executor = Executor(DOMAIN.tools, self.store, self.agent_api, self.tracer, context)
        toolkit = Toolkit(executor, stream=False)
        desk = ReportDesk(catalog, self.tracer, toolkit)
        agent = report_agent(
            model=chat_model(self.models, llm),
            toolkit=toolkit,
            desk=desk,
            catalog=catalog,
            agent_prompt=agent_prompt,
            planner=planner,
            collector=collector,
            summarizer=summarizer,
        )
        progress = _Progress(run.id, self.session_factory, toolkit)
        report: Report | None = None
        with (
            traced_llm(str(llm.id)),
            self.tracer.start_as_current_span(
                "agent.report",
                attributes={
                    SpanAttributes.OPENINFERENCE_SPAN_KIND: OpenInferenceSpanKindValues.AGENT.value,
                    # The chat conversation's session, so Phoenix shows a report
                    # among the turns that asked for it - the chat URL's `?c=`
                    # is the session id. A run filed with no conversation keeps
                    # a session of its own. The refs stay the run's own
                    # (`context.conversation_id`), apart from the chat's.
                    SpanAttributes.SESSION_ID: run.conversation_id or context.conversation_id,
                    "agent.agent_run_id": str(run.id),
                    SpanAttributes.USER_ID: hashlib.sha256(actor.encode()).hexdigest()[:16],
                    SpanAttributes.INPUT_VALUE: _asked(run),
                },
            ),
        ):
            async for part in agent.astream(
                {"messages": [{"role": "user", "content": _asked(run)}]},
                config={
                    "recursion_limit": recursion_limit(agent, PLANNER_MODEL_CALLS, answered=True)
                },
                stream_mode="updates",
                version="v2",
            ):
                # Only `updates` was asked for: every part is one.
                update = cast(UpdatesStreamPart, part)["data"]
                accepted = settled_answer(update)
                if accepted is not None:
                    report = Report.of_answer(accepted)
                if not await progress.record(update):
                    return None
        await progress.record({})
        return report

    async def _close(
        self,
        agent_run_id: UUID,
        status: AgentRunStatus,
        *,
        report: Report | None = None,
        error_code: str | None = None,
        error: BaseException | None = None,
    ) -> None:
        async with self.session_factory() as session:
            await AgentRunService(session).update_finished_run(
                agent_run_id,
                status,
                RUNNER_ACTOR,
                title=None if report is None else report.title,
                report_spec=None if report is None else report.spec,
                error_code=error_code,
                error_detail=None if error is None else str(error)[:ERROR_DETAIL_LENGTH],
            )


class _Progress:
    """Writes what one run did as it does it: the plan, its hand-offs, its tool calls."""

    def __init__(
        self,
        agent_run_id: UUID,
        session_factory: Callable[[], AsyncSession],
        toolkit: Toolkit,
    ) -> None:
        self.agent_run_id = agent_run_id
        self.session_factory = session_factory
        self.toolkit = toolkit
        self.answered = 0

    async def record(self, update: dict[str, Any]) -> bool:
        """Record one graph update; False when the row says the run was stopped."""
        async with self.session_factory() as session:
            service = AgentRunService(session)
            for node in update.values():
                if not isinstance(node, dict):
                    continue
                if "todos" in node:
                    await service.update_run_todos(self.agent_run_id, node["todos"], RUNNER_ACTOR)
                for message in node.get("messages") or []:
                    for call in message.tool_calls if isinstance(message, AIMessage) else []:
                        if call["name"] == TASK_TOOL_NAME:
                            await service.create_run_step(
                                self.agent_run_id,
                                "TASK",
                                str(call["args"].get("subagent_type", TASK_TOOL_NAME)),
                                "SUCCEEDED",
                                str(call["args"].get("description", "")),
                                RUNNER_ACTOR,
                            )
            for answer in self.toolkit.answers[self.answered :]:
                ok = answer["status"] == "ok"
                await service.create_run_step(
                    self.agent_run_id,
                    "TOOL",
                    str(answer["tool"]),
                    "SUCCEEDED" if ok else "FAILED",
                    f"{answer['ref']} · total {answer['total']}"
                    if ok
                    else f"{answer['ref']} · {answer['code']}",
                    RUNNER_ACTOR,
                )
            self.answered = len(self.toolkit.answers)
            run = await service.get_run(self.agent_run_id)
        return run.status == RUNNING


# ============================================================
# Functions
# ============================================================


def _asked(run: AgentRun) -> str:
    """The run's ask as the planner reads it: one JSON object, the question beside its subject."""
    return json.dumps({"question": run.question, "subject": run.subject}, ensure_ascii=False)
