# ============================================================
# Imports
# ============================================================

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from typing import Any, cast

from langchain.agents.middleware import ModelRetryMiddleware, TodoListMiddleware
from langchain_core.exceptions import ModelAPIError, ModelRateLimitError
from langchain_core.language_models import BaseChatModel
from langgraph.graph.state import CompiledStateGraph
from opentelemetry.trace import Tracer

from app.agent.harness.answer import SCREEN_EMPTY_CODE, SCREEN_INVALID_CODE, refused
from app.agent.harness.build import deep_agent, subagent
from app.agent.harness.role import TASK_TOOL_NAME, TODOS_TOOL_NAME, Accepted, Answer, Steps
from app.agent.memory.state import ConversationMemory
from app.agent.reads.toolkit import INSPECT_TOOL_NAME, Toolkit
from app.agent.registry import DOMAIN
from app.agent.roles.prompt import collector_prompt, composed, report_prompt, summary_prompt
from app.agent.screen.catalog import COMPONENTS_TOOL_NAME, describe_tool
from app.agent.screen.place import ELEMENTS_SCHEMA, Screen, place_elements
from app.core.widths import TITLE_LENGTH
from app.engine.query import today_kst
from app.models.agent.prompt import AgentPrompt
from app.models.component import Component


# ============================================================
# Constants
# ============================================================

#: The collector's name. deepagents adds its own `general-purpose` subagent -
#: mounted with every filesystem tool - unless one of that name is given, so
#: the collector takes the name and the default never exists.
COLLECTOR = "general-purpose"

COLLECTOR_DESCRIPTION = DOMAIN.collector_description

#: The summarizer's name: the writer hands it a bound result's ref with `task`,
#: and it answers with what that result means, in words.
SUMMARIZER = "summarizer"

SUMMARIZER_DESCRIPTION = (
    "결과 요약 담당. 수집 담당이 받아 온 결과의 ref 와 무엇을 해석할지 지시하면 그 결과를 "
    "읽고 한두 문단의 해석을 말로 돌려준다. 새로 조회하지 않는다 - 조회는 수집 담당에게 맡긴다."
)

SUBMIT_TOOL_NAME = "submit_report"

SUBMIT_DESCRIPTION = (
    "완성한 보고서를 제출한다. 분석의 마지막에 한 번 부른다. 오류가 오면 error.problems 를 "
    "고쳐서 다시 부른다."
)

# The screen is typed: the root's id and the elements, each with its `type`,
# `children` and `props`. Never a JSONL text: measured on gemini-3.1-flash-lite,
# a report wrote its patches comma-joined on one line four times running and
# ended with no report. And `props` is a JSON text or an object, both declared:
# the same model, given `props: {"type": "object"}` alone with no properties to
# name (each component's differ), handed over `'{level:1,text:'` - a cut
# string - four times running, where given a string field it wrote the whole
# object as well-formed JSON every time; and claude-sonnet-5-5, given the string
# alone, sent an object and was refused once a turn (measured 2026-10-20). Given
# both, each keeps its own. The desk parses a string and takes an object as is.
SUBMIT_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "title": {"type": "string", "description": "보고서 제목", "maxLength": 200},
        **ELEMENTS_SCHEMA,
    },
    "required": ["title", *ELEMENTS_SCHEMA],
}

# The planner's run is three steps in a fixed order, each offering its own
# tools and no other (`_planner_steps`): the plan is written once, the reading
# is the collector's (`task`), and only with a result in hand may the planner
# look into one (`inspect_ref`), ask for a component's schema and submit.
# Measured before the steps, on one report: the plan written three times, a
# schema asked for before any data, and a submit that never came. Every step
# is sent all three steps' tools; a step is told its own and refused the rest.
PLAN_TOOLS = (TODOS_TOOL_NAME,)
COLLECT_TOOLS = (TASK_TOOL_NAME,)
WRITE_TOOLS = (TASK_TOOL_NAME, INSPECT_TOOL_NAME, COMPONENTS_TOOL_NAME, SUBMIT_TOOL_NAME)

# Model calls a report may make: the planner's plan, hand-offs, looks and the
# submit; the collector's reads per hand-off; the summarizer's looks and its
# answer per hand-off - it reads what is bound and speaks, so it needs fewer.
# Past any of them, that agent ends.
PLANNER_MODEL_CALLS = 30
COLLECTOR_MODEL_CALLS = 12
SUMMARIZER_MODEL_CALLS = 6

# A report is a dozen model calls in a minute or two, and a provider's rate
# limit is per minute: measured on gemini-2.5-flash's free tier, the fifth call
# of a report was refused (429, limit 5 per minute) and the run failed on it.
# A background run can wait where a chat turn cannot, so the report agents -
# not the chat - wait out a rate limit: 10s, 20s, 40s, then 60s twice, past
# any per-minute window. A provider's own server failure (5xx, `ModelAPIError`)
# is waited out the same way: measured on gemini-3.1-flash-lite, a report died
# on its first call to "503 UNAVAILABLE ... high demand, usually temporary".
# Any other failure - a refused request, a bug - ends the run at once.
RATE_LIMIT_RETRIES = 5
RATE_LIMIT_FIRST_WAIT_SECONDS = 10.0
RATE_LIMIT_MAX_WAIT_SECONDS = 60.0


# ============================================================
# Classes
# ============================================================


@dataclass(frozen=True, slots=True)
class Report:
    """What `submit_report` accepted: the title, and the report as one screen with its data.

    One representation: the chat draws the screen and the PDF is drawn from
    the same spec, so prose is a `Heading`/`Text` element like everything else.
    The run's `structured_response` is its JSON (`of_answer` reads it back).
    """

    title: str
    spec: dict[str, Any]

    @classmethod
    def of_answer(cls, value: dict[str, Any]) -> Report:
        """The report an accepted `submit_report` ended its run on."""
        return cls(title=str(value["title"]), spec=dict(value["spec"]))


class ReportDesk:
    """Where the writer hands its report in, and what the run stores when it ends.

    The screen goes through the chat's own repairs (`Screen`) and is stored
    with the data it binds - every result the run's tools returned, by ref -
    so the report renders the same tomorrow, whatever the tables hold then. A
    screen that places nothing is refused back to the model, not stored empty.
    The desk is the planner's answer (`answer`): an accepted report ends the
    run on it.
    """

    def __init__(self, catalog: Sequence[Component], tracer: Tracer, toolkit: Toolkit) -> None:
        self.components = {component.code: component for component in catalog}
        self.tracer = tracer
        self.toolkit = toolkit

    def answer(self) -> Answer:
        return Answer(
            name=SUBMIT_TOOL_NAME,
            description=SUBMIT_DESCRIPTION,
            schema=SUBMIT_SCHEMA,
            check=self._submit,
        )

    async def _submit(self, arguments: dict[str, Any]) -> Accepted | dict[str, Any]:
        elements: list[dict[str, Any]] = list(arguments.get("elements") or [])
        if not elements:
            problem = "elements 가 비었다 - 보고서의 요소를 모두 보낸다"
            return refused(SUBMIT_TOOL_NAME, SCREEN_EMPTY_CODE, problems=[problem])
        placed = Screen(self.components, self.tracer, self.toolkit.state, self.toolkit.read)
        _pieces, problems = place_elements(
            placed,
            str(arguments["root"]),
            elements,
            self.toolkit.entities.reader_words(),
            # A report interprets what it read; its prose is not held claim by claim.
            claims=False,
        )
        if problems:
            return refused(SUBMIT_TOOL_NAME, SCREEN_INVALID_CODE, problems=problems)
        # A whole tree was placed, its root among its elements: the spec is there.
        spec = cast("dict[str, Any]", placed.spec(self.toolkit.state))
        title = str(arguments["title"])[:TITLE_LENGTH]
        return Accepted(
            value={"title": title, "spec": spec},
            result={"title": title, "elements": len(spec["elements"])},
        )


# ============================================================
# Functions
# ============================================================


def report_agent(
    *,
    model: BaseChatModel,
    toolkit: Toolkit,
    desk: ReportDesk,
    catalog: Sequence[Component],
    agent_prompt: AgentPrompt,
    planner: AgentPrompt,
    collector: AgentPrompt,
    summarizer: AgentPrompt,
) -> CompiledStateGraph[Any, Any, Any, Any]:
    """The report writer: plans with todos, reads through the collector, submits once.

    `planner`, `collector` and `summarizer` are the `REPORT`, `COLLECTOR` and
    `SUMMARY` rows, each read after the common `AGENT` row - three agents, each
    stamped with its own role's row on every model call it makes. The
    summarizer is handed a bound result's ref and answers what it means; it
    only inspects, so it reads nothing new. No checkpointer: a report is one
    run, and its refs live in that run's state alone - the collector's merged
    into the planner's as each hand-off returns (`ConversationMemory`).
    """
    declared = list(toolkit.executor.tools.values())
    today = today_kst()
    reader = subagent(
        name=COLLECTOR,
        description=COLLECTOR_DESCRIPTION,
        prompt=collector,
        system_prompt=collector_prompt(composed(agent_prompt, collector), declared, today),
        tools=toolkit.tools(),
        offered=toolkit.names(),
        # The collector hands back in words: what it bound, by ref.
        answer=None,
        model_calls=COLLECTOR_MODEL_CALLS,
        middleware=[ConversationMemory(toolkit), _rate_limit_retry()],
    )
    inspect = [tool for tool in toolkit.tools() if tool.name == INSPECT_TOOL_NAME]
    interpreter = subagent(
        name=SUMMARIZER,
        description=SUMMARIZER_DESCRIPTION,
        prompt=summarizer,
        system_prompt=summary_prompt(composed(agent_prompt, summarizer), declared, today),
        tools=inspect,
        offered=[INSPECT_TOOL_NAME],
        # The summarizer hands back in words: what the result it read means.
        answer=None,
        model_calls=SUMMARIZER_MODEL_CALLS,
        middleware=[ConversationMemory(toolkit), _rate_limit_retry()],
    )
    return deep_agent(
        model=model,
        tools=[*inspect, describe_tool(catalog)],
        prompt=planner,
        system_prompt=report_prompt(composed(agent_prompt, planner), catalog, declared, today),
        name=DOMAIN.report_name,
        offered=_planner_steps(toolkit),
        answer=desk.answer(),
        model_calls=PLANNER_MODEL_CALLS,
        middleware=[ConversationMemory(toolkit), TodoListMiddleware(), _rate_limit_retry()],
        subagents=[reader, interpreter],
    )


def _planner_steps(toolkit: Toolkit) -> Steps:
    """The step's tools: plan until a plan is written, collect until a read has landed."""

    def step(state: Mapping[str, Any]) -> Sequence[str]:
        if not state.get("todos"):
            return PLAN_TOOLS
        return WRITE_TOOLS if toolkit.answers else COLLECT_TOOLS

    return Steps(tools=sorted({*PLAN_TOOLS, *COLLECT_TOOLS, *WRITE_TOOLS}), step=step)


def _rate_limit_retry() -> ModelRetryMiddleware:
    """Wait out a provider's rate limit or outage with growing pauses; raise anything else."""
    return ModelRetryMiddleware(
        max_retries=RATE_LIMIT_RETRIES,
        retry_on=(ModelRateLimitError, ModelAPIError),
        on_failure="error",
        initial_delay=RATE_LIMIT_FIRST_WAIT_SECONDS,
        max_delay=RATE_LIMIT_MAX_WAIT_SECONDS,
    )
