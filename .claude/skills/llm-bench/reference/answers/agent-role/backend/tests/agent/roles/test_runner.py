"""The report runner, with a scripted model: a whole report, its endings, and stopping."""

from __future__ import annotations

import asyncio
import json
from collections.abc import AsyncIterator, Awaitable, Callable, Sequence
from contextlib import asynccontextmanager
from typing import Any
from uuid import UUID

import pytest
from langchain_core.exceptions import ModelAPIError, ModelRateLimitError
from langchain_core.messages import ToolMessage
from langchain_google_genai._common import GoogleGenerativeAIError
from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.sdk.trace.export import SimpleSpanProcessor
from opentelemetry.sdk.trace.export.in_memory_span_exporter import InMemorySpanExporter
from sqlalchemy.ext.asyncio import AsyncSession

from app.agent.harness.guards import INSTRUCTION_KEY, INSTRUCTION_NAME, STEP_MARK, STEP_TOOLS_KEY
from app.agent.reads.api import AgentApi
from app.agent.reads.store import ToolStore
from app.agent.roles import report as report_module
from app.agent.roles import runner as runner_module
from app.agent.roles.report import COLLECTOR, SUMMARIZER
from app.agent.roles.runner import AgentRunner
from app.core.llm import LlmConnection
from app.dependencies.core import get_session
from app.main import app
from app.models.agent.prompt import AgentPrompt
from app.models.agent.run import AgentRun
from app.models.component import Component
from app.models.user import User
from app.schemas.agent.run import AgentRunCreateRequest, AgentRunSubject
from app.schemas.llm import LlmCreateRequest
from app.services.agent.conversation import AgentConversationService
from app.services.agent.run import AgentRunService
from app.services.llm import LlmService
from tests.agent.rows import title_row
from tests.agent.scripted import Reply, ScriptedModel


ENDED = ("SUCCEEDED", "FAILED", "STOPPED", "INTERRUPTED")

# A metric placed without the label its schema requires.
UNLABELLED = {
    "title": "t",
    "root": "m",
    "elements": [{"id": "m", "type": "Metric", "props": '{"value": 1}'}],
}

SCREEN = {
    "title": "우리책",
    "root": "t",
    "elements": [
        {"id": "t", "type": "Table", "props": '{"rows": {"$state": "/state/r1/data/items"}}'}
    ],
}


@pytest.fixture()
def factory(factory):
    """The suite's factory, one session at a time.

    The in-memory SQLite is one shared connection, and the runner works while
    the test polls: two sessions on it at once roll back each other's writes
    (measured - a run's start was undone by a poll closing its read). Postgres
    gives every session its own connection, so the runner itself needs no turn.
    """
    lock = asyncio.Lock()

    @asynccontextmanager
    async def session() -> AsyncIterator[AsyncSession]:
        async with lock, factory() as opened:
            yield opened

    return session


@pytest.fixture()
async def agent_api(factory) -> AsyncIterator[AgentApi]:
    """The agent API over the locked factory: a tool's read takes the same turn the runner does."""

    async def locked_session() -> AsyncIterator[AsyncSession]:
        async with factory() as session:
            yield session

    app.dependency_overrides[get_session] = locked_session
    api = AgentApi(app)
    yield api
    await api.aclose()
    app.dependency_overrides.pop(get_session)


class _Models:
    """Stands in for the lifespan's cache: every row answers with one scripted model."""

    def __init__(self, model: ScriptedModel) -> None:
        self.chat = model

    def model(self, connection: LlmConnection) -> ScriptedModel:
        return self.chat


#: The active wording of each code a report runs with - the common half, then each role's.
PROMPTS = {
    "AGENT": "공통 규칙",
    "REPORT": "작성 규칙",
    "COLLECTOR": "수집 규칙",
    "SUMMARY": "요약 규칙",
}


async def _seed(factory, *, active: bool = True, prompts: Sequence[str] = tuple(PROMPTS)) -> None:
    async with factory() as session:
        session.add(title_row(title="우리책"))
        # The asker a run reads as: its reads carry a token minted for this user.
        session.add(User(username="api-actor", email="actor@example.com", hashed_password="x"))
        for code in prompts:
            session.add(AgentPrompt(code=code, title="t", rules=PROMPTS[code], active=True))
        session.add(
            Component(
                code="Table",
                kind="PRIMITIVE",
                description="표",
                props_schema={"type": "object"},
                slots=[],
            )
        )
        session.add(
            Component(
                code="Text",
                kind="PRIMITIVE",
                description="본문",
                props_schema={"type": "object"},
                slots=[],
            )
        )
        session.add(
            Component(
                code="Metric",
                kind="PRIMITIVE",
                description="지표",
                props_schema={"type": "object", "properties": {"label": {}}, "required": ["label"]},
                slots=[],
            )
        )
        await session.commit()
    async with factory() as session:
        await LlmService(session).create_llm(
            LlmCreateRequest(
                code="gemini-2-5-flash",
                provider="GEMINI",
                base_url="https://generativelanguage.googleapis.com",
                model="gemini-2.5-flash",
                api_token="k",
                active=active,
            ),
            "api-actor",
        )


def _runner(factory, agent_api: AgentApi, model: ScriptedModel) -> AgentRunner:
    tracer = TracerProvider().get_tracer("t")
    models = _Models(model)
    return AgentRunner(factory, models, ToolStore(None), tracer, agent_api)  # type: ignore[arg-type]


async def _ended(factory, agent_run_id: UUID) -> AgentRun:
    """The run once it has an ending - polled, as the screen does."""
    async with asyncio.timeout(10):
        while True:
            async with factory() as session:
                run = await AgentRunService(session).get_run(agent_run_id)
            if run.status in ENDED:
                return run
            await asyncio.sleep(0.02)


async def _status(factory, agent_run_id: UUID, status: str) -> None:
    async with asyncio.timeout(10):
        while True:
            async with factory() as session:
                if (await AgentRunService(session).get_run(agent_run_id)).status == status:
                    return
            await asyncio.sleep(0.02)


#: The planner's run in its steps: a plan, then one hand-off whose collector reads one page.
PLAN = Reply(calls=[("write_todos", {"todos": [{"content": "수집", "status": "in_progress"}]})])
HAND_OFF = Reply(calls=[("task", {"description": "조회", "subagent_type": "general-purpose"})])
COLLECT = (
    Reply(
        calls=[
            (
                "query_entity",
                {"continues": False, "entity": "title", "where": ["title~우리"]},
            )
        ]
    ),
    Reply(["r1: 서지 1건"]),
)


async def _report(
    factory, agent_api: AgentApi, *replies: Reply
) -> tuple[AgentRun, ScriptedModel, AgentRunner]:
    model = ScriptedModel(replies=list(replies))
    runner = _runner(factory, agent_api, model)
    await runner.start()
    try:
        agent_run_id = await runner.request(_asked("우리책 분석", "conv"), None, "api-actor")
        return await _ended(factory, agent_run_id), model, runner
    finally:
        await runner.aclose()


@pytest.mark.asyncio
async def test_a_report_plans_delegates_the_reading_and_stores_its_screen_with_its_data(
    factory, agent_api
) -> None:
    """The planner writes todos and hands the reading to the collector; the report keeps r1.

    The planner is offered its four tools and the collector the declared ones -
    neither ever sees a filesystem tool. The stored screen carries the page it
    binds, so the report renders the same whatever the tables hold later. An
    accepted submit ends the run: measured, a planner told so still spent two
    more model calls on a plan update and a sentence nobody reads.
    """
    await _seed(factory)
    todos = [{"content": "수집", "status": "in_progress"}, {"content": "작성", "status": "pending"}]
    run, model, _ = await _report(
        factory,
        agent_api,
        Reply(calls=[("write_todos", {"todos": todos})]),
        Reply(calls=[("task", {"description": "우리책 서지 조회", "subagent_type": COLLECTOR})]),
        *COLLECT,
        Reply(calls=[("submit_report", SCREEN)]),
        Reply(["제출했습니다."]),
    )

    assert (run.status, run.title) == ("SUCCEEDED", "우리책")
    assert len(model.seen) == 5, "no model call after the accepted submit"
    # Every call is sent the planner's tools whatever the step; the step is told its own.
    planner = ["describe_components", "inspect_ref", "submit_report", "task", "write_todos"]
    assert [sorted(model.offers[call]) for call in (0, 1, 4)] == [planner] * 3
    steps = [
        m.additional_kwargs[STEP_TOOLS_KEY]
        for m in model.seen[4]
        if m.additional_kwargs.get(INSTRUCTION_KEY) == STEP_MARK
    ]
    assert steps == [
        ["write_todos"],
        ["task"],
        ["describe_components", "inspect_ref", "submit_report", "task"],
    ]
    assert run.todos == todos
    spec: dict[str, Any] = run.report_spec or {}
    assert spec["root"] == "t"
    assert spec["elements"]["t"]["props"]["rows"] == {"$state": "/r1/data/items"}
    assert spec["state"]["r1"]["data"]["items"][0]["title"] == "우리책"
    assert "query_entity" in model.offers[2] and "task" not in model.offers[2]
    # Each agent opens with the common rules, then its own role's: the planner's, the collector's.
    openings = [model.seen[call][0].text.split("\n")[:3] for call in (0, 2)]
    assert openings == [["공통 규칙", "", "작성 규칙"], ["공통 규칙", "", "수집 규칙"]]
    # The planner reads the collector's hand-back as one answer: the refs it bound, then its note.
    handed = [json.loads(m.text) for m in model.seen[4] if isinstance(m, ToolMessage)]
    [plan, task] = handed
    assert plan["result"] == {"todos": todos}
    assert (task["tool"], task["result"]["note"]) == ("task", "r1: 서지 1건")
    [bound] = task["result"]["results"]
    assert (bound["ref"], bound["result"]["total"]) == ("r1", 1)
    async with factory() as session:
        steps = await AgentRunService(session).list_run_steps(run.id)
    assert [(s.kind, s.name, s.status, s.summary) for s in steps] == [
        ("TASK", "general-purpose", "SUCCEEDED", "우리책 서지 조회"),
        ("TOOL", "library_search_titles", "SUCCEEDED", "r1 · total 1"),
    ]


@pytest.mark.asyncio
async def test_a_report_hands_a_bound_result_to_the_summarizer_and_writes_its_words(
    factory, agent_api
) -> None:
    """After the collector reads, the planner hands r1's ref to the summarizer and keeps its words.

    The summarizer is offered `inspect_ref` alone - reading anew is the
    collector's - and opens with the common rules, then its own role's. What
    it says comes back as the hand-off's note, and the writer places it as a
    text element of the report.
    """
    await _seed(factory)
    meaning = "r1 의 서지는 우리책 1건이다."
    words = {
        "title": "우리책",
        "root": "t",
        "elements": [{"id": "t", "type": "Text", "props": json.dumps({"text": meaning})}],
    }
    run, model, _ = await _report(
        factory,
        agent_api,
        PLAN,
        HAND_OFF,
        *COLLECT,
        Reply(calls=[("task", {"description": "r1 을 해석해 줘", "subagent_type": SUMMARIZER})]),
        Reply(calls=[("inspect_ref", {"ref": "r1"})]),
        Reply([meaning]),
        Reply(calls=[("submit_report", words)]),
    )

    assert (run.status, run.title) == ("SUCCEEDED", "우리책")
    assert len(model.seen) == 8, "no model call after the accepted submit"
    # The summarizer's two calls: offered the one tool it has, opening with its own rules.
    assert [sorted(model.offers[call]) for call in (5, 6)] == [["inspect_ref"]] * 2
    assert model.seen[5][0].text.split("\n")[:3] == ["공통 규칙", "", "요약 규칙"]
    looked = json.loads([m for m in model.seen[6] if isinstance(m, ToolMessage)][-1].text)
    assert (looked["status"], looked["ref"]) == ("ok", "r1")
    # The planner reads the summarizer's words as that hand-off's note, and writes them.
    task = json.loads([m for m in model.seen[7] if isinstance(m, ToolMessage)][-1].text)
    assert (task["tool"], task["result"]["note"]) == ("task", meaning)
    spec: dict[str, Any] = run.report_spec or {}
    assert spec["elements"]["t"] == {"type": "Text", "props": {"text": meaning}}
    async with factory() as session:
        steps = await AgentRunService(session).list_run_steps(run.id)
    assert [(s.kind, s.name, s.summary) for s in steps] == [
        ("TASK", "general-purpose", "조회"),
        ("TOOL", "library_search_titles", "r1 · total 1"),
        ("TASK", "summarizer", "r1 을 해석해 줘"),
    ]


@pytest.mark.asyncio
async def test_a_report_is_handed_its_ask_alone_the_subject_beside_the_question(
    factory, agent_api
) -> None:
    """A hand-off stands on its own: the planner reads the ask, never the chat's thread.

    Measured: "모든 행으로 보고서 만들어줘" after a report on one subject
    became a question about every row, and the report counted the country.
    What the report is about travels as the subject the chat checked as a
    query, beside the question - so the conversation's transcript, filed or
    not, is no part of what the planner is given.
    """
    await _seed(factory)
    async with factory() as session:
        await AgentConversationService(session).create_exchange(
            "conv", "api-actor", "우리책의 지점", "시작했습니다"
        )
    _, model, _ = await _report(factory, agent_api, Reply(["쓰지 않는다"]))

    asked = json.dumps(
        {"question": "우리책 분석", "subject": {"entity": "title", "where": []}},
        ensure_ascii=False,
    )
    [asked_message, *notes] = model.seen[0][1:]
    assert (asked_message.type, asked_message.content) == ("human", asked)
    # Beside it only the harness's own note of the step's tools - never the chat's thread.
    assert [(note.type, note.name) for note in notes] == [("human", INSTRUCTION_NAME)]


@pytest.mark.asyncio
async def test_a_reports_span_is_filed_in_the_session_of_the_conversation_that_asked(
    factory, agent_api
) -> None:
    """Phoenix groups traces by `session.id`; the chat URL's `?c=` is the conversation.

    A report kept a session of its own (`agent_run:<id>`), so the conversation's
    session in Phoenix showed the turns and never the reports they started. The
    run's own id rides as `agent.agent_run_id`; a run with no conversation keeps its own.
    """
    await _seed(factory)
    exporter = InMemorySpanExporter()
    provider = TracerProvider()
    provider.add_span_processor(SimpleSpanProcessor(exporter))
    model = ScriptedModel(replies=[Reply(["쓰지 않는다"]), Reply(["쓰지 않는다"])])
    runner = AgentRunner(
        factory,
        _Models(model),  # type: ignore[arg-type]
        ToolStore(None),
        provider.get_tracer("t"),
        agent_api,
    )
    await runner.start()
    try:
        asked = await runner.request(_asked("분석", "conv-1"), None, "api-actor")
        await _ended(factory, asked)
        alone = await runner.request(_asked("분석", None), None, "api-actor")
        await _ended(factory, alone)
    finally:
        await runner.aclose()

    reports = [span for span in exporter.get_finished_spans() if span.name == "agent.report"]
    sessions = [(span.attributes or {}).get("session.id") for span in reports]
    run_ids = [(span.attributes or {}).get("agent.agent_run_id") for span in reports]
    assert sessions == ["conv-1", f"agent_run:{alone}"]
    assert run_ids == [str(asked), str(alone)]


@pytest.mark.asyncio
async def test_an_empty_screen_is_refused_back_and_a_report_never_submitted_fails(
    factory, agent_api
) -> None:
    """A screen that places nothing, or an element its schema refuses, is an error to fix.

    Neither is stored: a blank report, or a metric missing its label, is a
    screen the reader cannot use.

    A writer that ends without an accepted submit leaves a FAILED run with a
    code the screen can word - not a SUCCEEDED run with no report.
    """
    await _seed(factory)
    run, model, _ = await _report(
        factory,
        agent_api,
        PLAN,
        HAND_OFF,
        Reply(
            calls=[
                (
                    "query_entity",
                    {"continues": False, "entity": "title", "sort": "nope"},
                )
            ]
        ),
        Reply(["조회 실패"]),
        Reply(calls=[("submit_report", {"title": "t", "root": "x", "elements": []})]),
        Reply(calls=[("submit_report", UNLABELLED)]),
        Reply(["포기합니다."]),
    )

    assert (run.status, run.error_code) == ("FAILED", "agent_report_missing")
    refusals = [m for m in model.seen[5] if isinstance(m, ToolMessage)]
    assert "screen_empty" in refusals[-1].text
    invalid = json.loads([m for m in model.seen[6] if isinstance(m, ToolMessage)][-1].text)
    assert (invalid["error"]["code"], invalid["error"]["problems"]) == (
        "screen_invalid",
        ["m (Metric): 'label' is a required property"],
    )
    async with factory() as session:
        steps = await AgentRunService(session).list_run_steps(run.id)
    assert [(s.status, s.summary) for s in steps] == [
        ("SUCCEEDED", "조회"),
        ("FAILED", "r1 · tool_arguments_invalid"),
    ]


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("error", "code"),
    [
        (GoogleGenerativeAIError("quota"), "service_unavailable"),
        (RuntimeError("a bug"), "agent_run_failed"),
    ],
)
async def test_a_failing_model_ends_the_run_failed_with_what_went_wrong(
    factory, agent_api, error: Exception, code: str
) -> None:
    """A provider refusal and a bug are told apart by code; the detail says which."""
    await _seed(factory)
    run, _, _ = await _report(factory, agent_api, Reply(error=error))

    assert (run.status, run.error_code, run.error_detail) == ("FAILED", code, str(error))


@pytest.mark.asyncio
async def test_a_rate_limit_or_outage_is_waited_out_and_one_that_lasts_fails_the_run(
    factory, agent_api, monkeypatch: pytest.MonkeyPatch
) -> None:
    """A report can wait where a chat cannot: a refused call is retried after a pause.

    Measured on gemini-2.5-flash's free tier: the fifth call of a report was
    refused with 429; on gemini-3.1-flash-lite the first call met 503 "high
    demand". A limit that outlasts every retry ends the run as the provider's
    failure, not as a bug.
    """
    monkeypatch.setattr(report_module, "RATE_LIMIT_FIRST_WAIT_SECONDS", 0.01)
    monkeypatch.setattr(report_module, "RATE_LIMIT_MAX_WAIT_SECONDS", 0.01)
    await _seed(factory)
    submit = {"title": "t", "root": "t", "elements": [{"id": "t", "type": "Table"}]}
    waited, _, _ = await _report(
        factory,
        agent_api,
        Reply(error=ModelRateLimitError("429")),
        PLAN,
        HAND_OFF,
        *COLLECT,
        Reply(calls=[("submit_report", submit)]),
    )
    assert waited.status == "SUCCEEDED"
    outage, _, _ = await _report(
        factory,
        agent_api,
        Reply(error=ModelAPIError("503")),
        PLAN,
        HAND_OFF,
        *COLLECT,
        Reply(calls=[("submit_report", submit)]),
    )
    assert outage.status == "SUCCEEDED"

    monkeypatch.setattr(report_module, "RATE_LIMIT_RETRIES", 1)
    lasting, _, _ = await _report(
        factory,
        agent_api,
        Reply(error=ModelRateLimitError("429")),
        Reply(error=ModelRateLimitError("429")),
    )
    assert (lasting.status, lasting.error_code) == ("FAILED", "service_unavailable")


@pytest.mark.asyncio
async def test_a_run_whose_asker_is_no_user_fails_before_it_reads(factory, agent_api) -> None:
    """A run reads as its asker; an asker the user table lacks has no bearer and the run fails."""
    await _seed(factory)
    runner = _runner(factory, agent_api, ScriptedModel(replies=[Reply(["x"])]))
    await runner.start()
    try:
        ghost = await runner.request(_asked("분석", None), None, "ghost")
        run = await _ended(factory, ghost)
    finally:
        await runner.aclose()
    assert (run.status, run.error_code) == ("FAILED", "agent_run_failed")


@pytest.mark.asyncio
async def test_no_active_model_fails_the_run_as_the_chat_would(factory, agent_api) -> None:
    """No model is the chat's own `service_unavailable`, not a crash of the runner."""
    await _seed(factory, active=False)
    unconfigured, _, _ = await _report(factory, agent_api)
    assert (unconfigured.status, unconfigured.error_code) == ("FAILED", "service_unavailable")


@pytest.mark.asyncio
async def test_no_prompt_rows_fail_the_run_as_no_model_does(factory, agent_api) -> None:
    """A writer with no rules is not asked at all: the same `service_unavailable` ending."""
    await _seed(factory, prompts=())
    unwritten, model, _ = await _report(factory, agent_api, Reply(["쓰지 않는다"]))
    assert (unwritten.status, unwritten.error_code) == ("FAILED", "service_unavailable")
    assert model.seen == []


@pytest.mark.asyncio
async def test_no_summary_row_fails_the_run_as_any_missing_role_does(factory, agent_api) -> None:
    """The summarizer's wording is read with the others as the run starts; none is no report."""
    await _seed(factory, prompts=("AGENT", "REPORT", "COLLECTOR"))
    unwritten, model, _ = await _report(factory, agent_api, Reply(["쓰지 않는다"]))
    assert (unwritten.status, unwritten.error_code) == ("FAILED", "service_unavailable")
    assert model.seen == []


class _LimitOnCue:
    """The runner's `asyncio`, whose run limit lands when the test says, not by the clock.

    A 0.2s limit landed wherever a busy `make verify` had got to - inside a
    query, it took the suite's one SQLite connection with it (`no such table:
    agent_run`). The limit is real, only its moment is the test's.
    """

    def __init__(self) -> None:
        self.limit: asyncio.Timeout | None = None

    def __getattr__(self, name: str) -> Any:
        return getattr(asyncio, name)

    def timeout(self, delay: float | None) -> asyncio.Timeout:
        self.limit = asyncio.timeout(None)
        return self.limit

    async def stall(self) -> None:
        """A provider that stops answering, and the limit landing on it."""
        assert self.limit is not None
        self.limit.reschedule(asyncio.get_running_loop().time())
        await asyncio.sleep(60)


@pytest.mark.asyncio
async def test_a_run_out_of_time_fails_with_its_code(
    factory, agent_api, monkeypatch: pytest.MonkeyPatch
) -> None:
    """A stalled provider does not hold the queue: the run ends at its limit."""
    await _seed(factory)
    # The limit lands while the model is answering, as a stalled provider's would -
    # not inside a query, which would take the suite's one SQLite connection with it.
    clock = _LimitOnCue()
    monkeypatch.setattr(runner_module, "asyncio", clock)
    late, _, _ = await _report(factory, agent_api, Reply(["x"], hook=clock.stall))
    assert (late.status, late.error_code) == ("FAILED", "agent_run_timeout")


async def _reached(reached: asyncio.Event) -> None:
    """The held model call began - bounded as `_ended` is.

    Unbounded, a run that ended before its first model call left this waiting
    for ever: a full suite under `make verify` sat at 99 % for 17 minutes with
    every worker idle, and the gate never finished.
    """
    async with asyncio.timeout(10):
        await reached.wait()


def _held() -> tuple[asyncio.Event, asyncio.Event, Callable[[], Awaitable[None]]]:
    """A hook that says it was reached and then waits to be released."""
    reached, release = asyncio.Event(), asyncio.Event()

    async def hook() -> None:
        reached.set()
        await release.wait()

    return reached, release, hook


@pytest.mark.asyncio
async def test_a_stop_ends_the_run_in_flight_and_a_queued_run_never_starts(
    factory, agent_api
) -> None:
    """The request writes STOPPED; the runner cancels its own run and keeps working.

    A run stopped while it waited is skipped when its turn comes, and a
    `cancel` naming another run leaves the one in flight alone.
    """
    await _seed(factory)
    reached, _, hook = _held()
    runner = _runner(factory, agent_api, ScriptedModel(replies=[Reply(hook=hook)]))
    await runner.start()
    try:
        working = await runner.request(_asked("a", None), None, "api-actor")
        waiting = await runner.request(_asked("b", None), None, "api-actor")
        await _reached(reached)
        runner.cancel(waiting)
        for agent_run_id in (waiting, working):
            async with factory() as session:
                await AgentRunService(session).update_finished_run(
                    agent_run_id, "STOPPED", "api-actor", stopped_by="api-actor"
                )
        runner.cancel(working)
        stopped = await _ended(factory, working)
        skipped = await _ended(factory, waiting)
        # The cancelled task clears `current` on its way out; under a loaded
        # worker that took longer than a fixed 50 ms (a flaky failure, measured).
        async with asyncio.timeout(5):
            while runner.current is not None or not runner.queue.empty():
                await asyncio.sleep(0.01)
    finally:
        await runner.aclose()

    assert (stopped.status, stopped.stopped_by, stopped.error_code) == (
        "STOPPED",
        "api-actor",
        None,
    )
    assert (skipped.status, skipped.started_at) == ("STOPPED", None)
    assert runner.current is None and runner.queue.empty()


@pytest.mark.asyncio
async def test_a_run_stopped_by_another_process_stops_at_its_next_step(factory, agent_api) -> None:
    """The row is the signal: between steps the runner reads it and writes no second ending."""
    await _seed(factory)
    runner = _runner(factory, agent_api, ScriptedModel(replies=[]))
    agent_run_id: list[UUID] = []

    async def stop_elsewhere() -> None:
        async with factory() as session:
            await AgentRunService(session).update_finished_run(
                agent_run_id[0], "STOPPED", "other", stopped_by="other"
            )

    runner.models.chat.replies.extend(  # type: ignore[attr-defined]
        [Reply(calls=[("write_todos", {"todos": []})], hook=stop_elsewhere), Reply(["never"])]
    )
    await runner.start()
    try:
        agent_run_id.append(await runner.request(_asked("a", None), None, "api-actor"))
        run = await _ended(factory, agent_run_id[0])
        await asyncio.sleep(0.05)
    finally:
        await runner.aclose()

    assert (run.status, run.stopped_by) == ("STOPPED", "other")
    assert len(runner.models.chat.seen) == 1, "no model call after the stop"  # type: ignore[attr-defined]


@pytest.mark.asyncio
async def test_a_shutdown_leaves_the_run_for_the_next_startup_to_settle(factory, agent_api) -> None:
    """Closing mid-run writes no ending; the next process's start marks it INTERRUPTED."""
    await _seed(factory)
    reached, _, hook = _held()
    runner = _runner(factory, agent_api, ScriptedModel(replies=[Reply(hook=hook)]))
    await runner.start()
    agent_run_id = await runner.request(_asked("a", None), None, "api-actor")
    await _reached(reached)
    await runner.aclose()
    await _status(factory, agent_run_id, "RUNNING")

    successor = _runner(factory, agent_api, ScriptedModel(replies=[]))
    assert await successor.start() == 1
    await successor.aclose()
    run = await _ended(factory, agent_run_id)
    assert (run.status, run.error_code) == ("INTERRUPTED", "agent_run_interrupted")


def _asked(question: str, conversation_id: str | None) -> AgentRunCreateRequest:
    """A report asked as the chat asks one: a question about every title."""
    subject = AgentRunSubject(entity="title")
    return AgentRunCreateRequest(
        question=question, subject=subject, conversation_id=conversation_id
    )
