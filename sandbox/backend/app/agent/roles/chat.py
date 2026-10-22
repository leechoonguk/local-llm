# ============================================================
# Imports
# ============================================================

from __future__ import annotations

import hashlib
from collections.abc import AsyncGenerator, AsyncIterator, Sequence
from dataclasses import dataclass
from typing import Any, cast
from uuid import UUID

from langchain.agents.middleware import (
    AgentMiddleware,
    ModelRetryMiddleware,
)
from langchain_core.exceptions import ModelAPIError, ModelRateLimitError
from langchain_core.language_models import BaseChatModel
from langchain_core.messages import AIMessage, HumanMessage
from langchain_core.tools import BaseTool, StructuredTool
from langgraph.config import get_stream_writer
from langgraph.graph.state import CompiledStateGraph
from langgraph.types import StreamPart
from openinference.semconv.trace import OpenInferenceSpanKindValues, SpanAttributes
from opentelemetry.trace import Tracer

from app.agent.harness.answer import (
    REPORT_FILED_CODE,
    SCREEN_INVALID_CODE,
    answered,
    dumps,
    refused,
)
from app.agent.harness.build import Checkpointer, deep_agent, recursion_limit, settled_answer
from app.agent.harness.guards import INSTRUCTION_NAME
from app.agent.harness.role import Accepted, Answer
from app.agent.memory.state import ConversationMemory, chat_thread
from app.agent.reads.entity import QUERY_TOOL_NAME
from app.agent.reads.executor import Executor
from app.agent.reads.toolkit import Toolkit
from app.agent.registry import DOMAIN
from app.agent.roles.prompt import composed, system_prompt, turn_context
from app.agent.roles.runner import AgentRunner
from app.agent.screen.catalog import COMPONENTS_TOOL_NAME, describe_tool
from app.agent.screen.place import ELEMENTS_SCHEMA, Screen, bound_refs, place_elements, tangled
from app.agent.screen.spec import ROOT_PATH, Patch, element_path
from app.core.exceptions import AgentAnswerMissingError, LlmUnavailableError
from app.core.llm import is_provider_failure
from app.core.tracing import traced_llm
from app.core.widths import TITLE_LENGTH
from app.engine.query import today_kst
from app.models.agent.prompt import AgentPrompt
from app.models.component import Component
from app.schemas.agent.chat import AgentChatPhase
from app.schemas.agent.run import QUESTION_MAX_LENGTH, AgentRunCreateRequest, AgentRunSubject
from app.schemas.component import BINDING_KEY


# ============================================================
# Constants
# ============================================================

#: The chat's one tool that is not a read: it hands a long analysis to the runner.
REPORT_TOOL_NAME = "request_report"

#: The chat's answer: the screen - its words are elements of it.
SHOW_TOOL_NAME = "show_screen"

REPORT_TOOL_DESCRIPTION = (
    "조회 한두 번으로 끝나지 않는 긴 분석(예: 한 대상의 3년치 추이를 분석한 보고서)을 "
    f"백그라운드 보고서로 맡긴다. 맡긴 뒤에는 {SHOW_TOOL_NAME} 에 보고서 작성을 "
    "시작했다는 한 문장을 본문 텍스트 요소 하나로 담아 답한다. 진행 상황은 화면의 보고서 카드가 "
    "보여준다."
)

#: The server's own elements around every answer: the Stack that holds the
#: model's tree, the answer's title above it, and the footnote under it
#: (`Toolkit.footnote`) behind a divider.
TURN_ELEMENT_ID = "_turn"
TITLE_ELEMENT_ID = "_title"
RULE_ELEMENT_ID = "_rule"
FOOTNOTE_ELEMENT_ID = "_footnote"
SERVER_ELEMENT_IDS = frozenset(
    {TURN_ELEMENT_ID, TITLE_ELEMENT_ID, RULE_ELEMENT_ID, FOOTNOTE_ELEMENT_ID}
)

#: The heading level a chat answer's title is drawn at: one below a report's
#: own headline, since an answer is one turn of a conversation, not a document.
TITLE_LEVEL = 2


# The screen is a typed call, never patch lines in the prose: measured on
# oMLX Qwen3.6-35B, a turn that had the rows said "표로 보여주겠습니다" and
# wrote no patch; on gemini-3.1-flash-lite, patches arrived fenced in ```json
# against a rule that said not to. A model produces what a schema forces, not
# what a rule describes (rule://backend-agent-contract). The call is the turn's
# `response_format`, and the screen its check places is streamed as it lands,
# as a tool's `/state` page is. And the words travel with it: the turn ends
# through this answer alone (`AnswersThrough`) - measured on Qwen, three turns
# of eighteen ended in words before ever drawing.
SHOW_DESCRIPTION = (
    "답을 낸다 - 턴은 이 툴로 끝난다. 답은 title 과, root 와 elements 로 보내는 화면 하나다. "
    "title 은 무엇에 대한 답인지 한 줄이고 서버가 화면 맨 위에 제목으로 단다 - 본문에 같은 "
    "제목을 다시 쓰지 않는다. 읽는 사람에게 하는 한두 문장은 본문 텍스트 컴포넌트 요소로 "
    "elements 에 넣는다 - 인사·되묻기도 그 요소 하나짜리 화면이다. 데이터는 ref 에 바인딩한다: "
    '목록 {"$state":"/<ref>/data/items"}, 건수 {"$state":"/<ref>/total"}. 오류가 오면 '
    "error.problems 를 고쳐 다시 부른다."
)

# A screen without a title read as a block in a stream of blocks: measured
# against the report beside it in one conversation, the report had a headline
# and the answers had none, so a reader scrolling back could not tell one
# answer's subject from the next without reading its body. The title is
# required for the reason the screen is - a model writes what a schema forces.
SHOW_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "title": {
            "type": "string",
            "description": "답의 제목 - 무엇에 대한 답인지 한 줄 (예: 영어로 쓴 역사책)",
            "maxLength": TITLE_LENGTH,
        },
        **ELEMENTS_SCHEMA,
    },
    "required": ["title", *ELEMENTS_SCHEMA],
}

# How many model calls one turn may make. A turn is a question and a screen:
# a lookup, a call or two for data, an inspect, and the closing call for the
# answer (`ClosingCall`, offered `show_screen` alone). Measured at 5: a question that
# chained a lookup, a ranking and a lookup of the winner (three data steps)
# spent every call on tools and closed with "ask again by name". Past the
# limit the turn ends with what was written, never loops for a minute.
MODEL_CALLS = 6

#: What a turn that ended with no answer says over the rows it read (`_unanswered_screen`).
UNANSWERED_SCREEN_TITLE = "읽은 결과"
UNANSWERED_SCREEN_NOTE = "답을 끝맺지 못해, 이번에 읽은 결과를 그대로 보여 드립니다"
UNANSWERED_RESULTS = 3

# A provider's refusal is retried twice, for a chat that cannot wait the way a
# report does (`RATE_LIMIT_*` in `report.py`): a short pause, then one the
# length of a rate limit's window. Measured on gemini-3.1-flash-lite: a 503
# "high demand, usually temporary" on the second call of a turn lost the whole
# turn, and a 429 (`ModelRateLimitError`, no `ModelAPIError`) "retry in 18s"
# on the first call gave the reader a failure bubble at once where twenty
# seconds later the same turn answers. One middleware, because LangChain
# refuses two of the same class: 2s, then 2s × 10 = 20s.
PROVIDER_RETRIES = 2
PROVIDER_RETRY_WAIT_SECONDS = 2.0
PROVIDER_RETRY_BACKOFF = 10.0


# ============================================================
# Classes
# ============================================================


@dataclass(frozen=True, slots=True)
class ReportRequested:
    """The turn handed a long analysis to a background report run - the chat's `run` event."""

    agent_run_id: str


@dataclass(frozen=True, slots=True)
class TurnSettled:
    """The turn as it ended: its prose and its whole screen with the data it binds.

    The last piece of every turn that ended, so the caller files it in the
    transcript the reader reopens - a turn's patches arrive one by one, and
    only the turn itself holds what they added up to.
    """

    text: str
    spec: dict[str, Any] | None


#: What the model turned to when its call ended - the chat's `step` event.
#: `reading`: it called a read; `answering`: it turned to the screen (asked
#: the catalog, or wrote words it is reminded to send as one); `revising`: its
#: screen was refused and the next call sends it fixed.
TurnPhase = AgentChatPhase


@dataclass(frozen=True, slots=True)
class TurnStep:
    """Where the turn is between two patches - the chat's `step` event.

    Measured on oMLX Qwen3.6-35B (a 107s turn): the last read returned at 28s,
    then the model wrote its answer as words, asked the catalog, sent three
    screens `show_screen` refused and a fourth it took - 76s in which nothing
    reached the wire and the reader's line said "1단계 완료" throughout. Each
    model call that ends says what it turned to; a phase is sent when it changes.
    """

    phase: TurnPhase


@dataclass(frozen=True, slots=True)
class _Answered:
    """The turn's answer was accepted - the run's `structured_response` landed."""


@dataclass(frozen=True, slots=True)
class _ToolPatch:
    """A tool's patch - a `/state` page, or an element `show_screen` placed - as the server wrote
    it, on the wire as it is.
    """

    patch: Patch


# ============================================================
# Functions
# ============================================================


async def run_turn(
    *,
    model: BaseChatModel,
    llm_id: str,
    executor: Executor,
    agent_prompt: AgentPrompt,
    prompt: AgentPrompt,
    catalog: Sequence[Component],
    tracer: Tracer,
    message: str,
    checkpointer: Checkpointer,
    runner: AgentRunner,
    actor: str,
) -> AsyncGenerator[Patch | ReportRequested | TurnStep | TurnSettled]:
    """One chat turn on a deep agent: patches as they land, state - one AGENT span.

    The model calls the declared tools by function call; each result is filed
    under a ref and patched into `/state/<ref>` as the tool returns (the
    graph's `custom` stream), while the model is answered with the envelope
    only. A provider failure is the domain's `LlmUnavailableError`.

    The conversation is the checkpointer's thread (`chat_thread`):
    the turn sends its question alone, and the thread holds every earlier
    message, the refs it bound and the subject it is on (`ConversationMemory`);
    deepagents' summarization keeps its length. The turn ends with
    `TurnSettled`, which the caller files in the reader's transcript.
    """
    context = executor.context
    with tracer.start_as_current_span(
        "agent.turn",
        attributes={
            SpanAttributes.OPENINFERENCE_SPAN_KIND: OpenInferenceSpanKindValues.AGENT.value,
            SpanAttributes.SESSION_ID: context.conversation_id,
            SpanAttributes.USER_ID: hashlib.sha256(context.user_id.encode()).hexdigest()[:16],
            SpanAttributes.INPUT_VALUE: message,
            "agent.store": executor.store.backend,
        },
    ) as span:
        thread_id = chat_thread(context.user_id, context.conversation_id)
        thread = {"configurable": {"thread_id": thread_id}}
        # Read before the graph is built: the prompt names the refs the thread
        # holds, which a summarized history may no longer show.
        saved = await checkpointer.aget_tuple(thread)  # type: ignore[arg-type] - a RunnableConfig is this dict
        held = {} if saved is None else saved.checkpoint["channel_values"]
        refs, subject = dict(held.get("refs") or {}), dict(held.get("subject") or {})
        # The toolkit's state is the screen's: each bound call's page by ref, set
        # as the call returns - before the model can bind it.
        toolkit = Toolkit(executor, stream=True)
        components = {component.code: component for component in catalog}
        turn = Screen(components, tracer, toolkit.state, toolkit.read, today_kst())
        report = _report_tool(runner, toolkit, context.conversation_id, llm_id, actor)
        agent = deep_agent(
            model=model,
            tools=[*toolkit.tools(), describe_tool(catalog), report],
            prompt=prompt,
            system_prompt=system_prompt(
                composed(agent_prompt, prompt), catalog, list(executor.tools.values())
            ),
            name=DOMAIN.chat_name,
            offered=[*toolkit.names(), COMPONENTS_TOOL_NAME, REPORT_TOOL_NAME, SHOW_TOOL_NAME],
            answer=_screen_answer(turn, toolkit),
            model_calls=MODEL_CALLS,
            middleware=[ConversationMemory(toolkit), *_turn_middleware()],
            checkpointer=checkpointer,
        )
        opening = await _context(executor, refs, subject, await _stopped(agent, thread))
        asked = [_question(opening, message)]
        answered = reported = False
        try:
            with traced_llm(llm_id):
                async for piece in _streamed(agent, asked, thread_id, context.conversation_id):
                    if isinstance(piece, _Answered):
                        answered = True
                        continue
                    if isinstance(piece, _ToolPatch):
                        yield piece.patch
                        continue
                    if isinstance(piece, ReportRequested):
                        reported = True
                    yield piece
        except Exception as exc:
            if not is_provider_failure(exc):
                raise
            raise LlmUnavailableError("unreachable", f"LLM call failed: {exc}") from exc
        if not answered and not reported:
            shown = _unanswered_screen(turn, toolkit)
            if shown is None:
                raise AgentAnswerMissingError(
                    f"the turn ended without an answer {SHOW_TOOL_NAME} took"
                )
            for piece in shown:
                yield piece
        text = turn.text()
        spec = turn.spec(toolkit.state)
        span.set_attribute(SpanAttributes.OUTPUT_VALUE, text)
        yield TurnSettled(text=text, spec=spec)


def _turn_middleware() -> Sequence[AgentMiddleware[Any, Any, Any]]:
    """What a turn is held to beside the offer and the call limit: two retries of the provider."""
    return [
        ModelRetryMiddleware(
            max_retries=PROVIDER_RETRIES,
            retry_on=(ModelAPIError, ModelRateLimitError),
            on_failure="error",
            initial_delay=PROVIDER_RETRY_WAIT_SECONDS,
            backoff_factor=PROVIDER_RETRY_BACKOFF,
        ),
    ]


async def _context(
    executor: Executor, refs: dict[str, str], subject: dict[str, Any], stopped: str | None
) -> str:
    """The turn's context: the calls earlier turns left behind, the subject, a stopped question."""
    earlier: dict[str, dict[str, Any]] = {}
    for ref, call_id in refs.items():
        call = await executor.store.load_call(call_id, executor.context.user_id)
        if call is not None:
            earlier[ref] = call
    tools = list(executor.tools.values())
    return turn_context(earlier, subject, today_kst(), tools, stopped)


def _question(opening: str, message: str) -> HumanMessage:
    """The turn's one input message: its context, then the question - the question last.

    One message, so the run begins where it lands (`run_from`); two blocks, so
    the question is read back as it was asked (`_asked`).
    """
    return HumanMessage(
        content=[{"type": "text", "text": opening}, {"type": "text", "text": message}]
    )


async def _stopped(
    agent: CompiledStateGraph[Any, Any, Any, Any], thread: dict[str, Any]
) -> str | None:
    """The thread's last question, when the run that asked it never ended - else None.

    A run the reader stopped - or one that failed - leaves the graph with a
    step still to take (`next`), its question and whatever it read in the
    thread, and no answer. The question stays as it was asked; the next turn's
    context says it went unanswered (`STOPPED_NOTE`). Rewriting it in place
    would change a message every later thinking block was made after:
    measured on conversation 9ca9c4a4, every turn after a failed one was
    refused before its first call.
    """
    held = await agent.aget_state(thread)  # type: ignore[arg-type] - a RunnableConfig is this dict
    if not held.next:
        return None
    asked = [
        m
        for m in held.values.get("messages") or []
        if isinstance(m, HumanMessage) and m.name != INSTRUCTION_NAME
    ]
    return _asked(asked[-1]) if asked else None


def _asked(message: HumanMessage) -> str:
    """The question a turn's input message carries: its last text block (`_question`).

    A thread from before the turn's context was its own block holds the
    question as the message's whole text - one block, the same answer.
    """
    texts = [block["text"] for block in message.content_blocks if block["type"] == "text"]
    return texts[-1] if texts else message.text


async def _streamed(
    agent: CompiledStateGraph[Any, Any, Any, Any],
    asked: list[HumanMessage],
    thread_id: str,
    conversation_id: str,
) -> AsyncIterator[_ToolPatch | ReportRequested | TurnStep | _Answered]:
    """The graph's run on the conversation's thread as wire pieces, and its accepted answer.

    A tool's state page, an element `show_screen` placed and a filed report
    are the turn - each written through the `custom` stream; the model's own
    text is not. A role that ends through its answer says what it says there -
    the answer's words are elements of its screen: measured on oMLX
    Qwen3.6-35B, words written before the call were said again in it, and the
    reader read the line twice. The `updates` stream says when the answer was
    accepted - the run's `structured_response` - and what each model call
    turned to when it ended (`_phase`), sent as a `TurnStep` when it changes:
    a read that leaves only the closing call is `answering`, since that call
    can only answer (measured: a closing call spent 48s writing its screen
    under a line that still said a read was running), and after a refused
    screen every call is `revising` - the answer alone is bound then
    (measured: two reads the answer step dropped put the line back to a read
    for 40s while the screen was being resent).

    `metadata.session_id` is the conversation: the LangChain instrumentor
    stamps every graph, model and tool span with `session.id` read off the run's
    metadata - `session_id` before `thread_id` - and LangGraph copies the
    configurable `thread_id` (`chat:<user>:<conversation>`) there. Without it
    those spans carried the thread and Phoenix filed the turn's trace under a
    session of that name, so the chat URL's `?c=` found no session (measured:
    the turn of conversation `9ca7975d…` filed under `chat:<user>:9ca7975d…`).
    """
    said: TurnPhase | None = None
    ended = 0
    async for part in agent.astream(
        {"messages": asked},
        config={
            "configurable": {"thread_id": thread_id},
            "metadata": {"session_id": conversation_id},
            "recursion_limit": recursion_limit(agent, MODEL_CALLS, answered=True),
        },
        stream_mode=["custom", "updates"],
        version="v2",
    ):
        streamed = cast("StreamPart", part)
        if streamed["type"] == "updates":
            if settled_answer(streamed["data"]) is not None:
                yield _Answered()
            elif (phase := _phase(streamed["data"])) is not None:
                ended += 1
                # Once a screen was refused the answer alone is bound: every
                # call after it is the screen sent again, whatever it called.
                if said == "revising":
                    phase = said
                # The call to come is the closing call: it can only answer.
                elif phase == "reading" and ended >= MODEL_CALLS - 1:
                    phase = "answering"
                if phase != said:
                    said = phase
                    yield TurnStep(phase)
            continue
        # What a tool or the answer's check wrote - the only kinds this module writes.
        piece = cast("Patch | ReportRequested", streamed["data"])
        yield _ToolPatch(piece) if isinstance(piece, Patch) else piece


def _phase(update: dict[str, Any]) -> TurnPhase | None:
    """What a model call that ended in this graph update turned to - `None` for any other node.

    A call naming the answer that did not settle the run was refused (an
    accepted one is `_Answered`); a call asking the catalog, or one that wrote
    words alone, is the screen being composed; any other call is a read.
    """
    for node in update.values():
        replies = node.get("messages") if isinstance(node, dict) else None
        for reply in reversed(replies if isinstance(replies, list) else []):
            if not isinstance(reply, AIMessage):
                continue
            called = {call["name"] for call in reply.tool_calls}
            if SHOW_TOOL_NAME in called:
                return "revising"
            if not called or COMPONENTS_TOOL_NAME in called:
                return "answering"
            return "reading"
    return None


def _screen_answer(turn: Screen, toolkit: Toolkit) -> Answer:
    """`show_screen`: the turn's answer - its screen placed through the repairs, wrapped in the
    server's Stack under its title, with the footnote the results call for.

    The same placement as `submit_report` (`place_elements`); what the screen
    refuses goes back to the model as the problems to fix, in the one shape,
    and nothing of it is shown. An accepted answer streams its screen and
    ends the turn. A ref an earlier turn bound is recalled into the state
    before the screen is judged.

    The title and the footnote are the server's: the title is the call's own
    line, drawn as the screen's heading so every answer has one where a
    report has its headline; `Toolkit.footnote` reads every result this turn
    holds, bound or not - measured, a Text-only screen over a ranking said
    neither its years nor its coverage - and sits under a divider, apart from
    what the model said.
    """

    async def check(arguments: dict[str, Any]) -> Accepted | dict[str, Any]:
        root = str(arguments["root"])
        elements: list[dict[str, Any]] = list(arguments["elements"])
        taken = [
            f"{element_id}: 서버가 쓰는 id 다 - 다른 id 를 쓴다"
            for element in elements
            if (element_id := element.get("id")) in SERVER_ELEMENT_IDS
        ]
        if taken:
            return refused(SHOW_TOOL_NAME, SCREEN_INVALID_CODE, problems=taken)
        await toolkit.recall(bound_refs(elements))
        pieces, problems = place_elements(turn, root, elements, toolkit.entities.reader_words())
        if problems:
            return refused(SHOW_TOOL_NAME, SCREEN_INVALID_CODE, problems=problems)
        title = str(arguments["title"]).strip()[:TITLE_LENGTH]
        pieces, problems = _framed(turn, toolkit, title, pieces)
        if problems:
            return refused(SHOW_TOOL_NAME, SCREEN_INVALID_CODE, problems=problems)
        writer = get_stream_writer()
        for piece in pieces:
            writer(piece)
        return Accepted(value={"text": turn.text()}, result={"elements": len(turn.elements)})

    return Answer(
        name=SHOW_TOOL_NAME, description=SHOW_DESCRIPTION, schema=SHOW_SCHEMA, check=check
    )


def _framed(
    turn: Screen, toolkit: Toolkit, title: str, pieces: list[Patch]
) -> tuple[list[Patch], list[str]]:
    """A placed screen wrapped in the server's Stack: its title, the root, the footnote.

    The root is the one `place_elements` placed, never the call's `root`: the
    placement may settle another (`_settled_root`, `_adopted`). Measured: a
    call naming `root` a Stack that listed itself was placed on its Table,
    the frame listed the self-listing Stack, and the stored answer froze the
    reader's tab. The problems are the server's own elements the catalog
    refused, or a framed tree that is no tree (`tangled`) - nothing is
    streamed then.
    """
    root = str(turn.root)
    footnote = toolkit.footnote()
    refused_before = len(turn.refused)
    children = [root]
    if title:
        heading = {
            "type": "Heading",
            "props": {"text": title, "level": TITLE_LEVEL},
            "children": [],
        }
        title_path = element_path(TITLE_ELEMENT_ID)
        pieces += turn.handle(Patch(op="add", path=title_path, value=heading))
        children.insert(0, TITLE_ELEMENT_ID)
    if footnote is not None:
        rule = {"type": "Divider", "props": {}, "children": []}
        pieces += turn.handle(Patch(op="add", path=element_path(RULE_ELEMENT_ID), value=rule))
        note = {"type": "Text", "props": {"text": footnote, "tone": "secondary"}}
        note_path = element_path(FOOTNOTE_ELEMENT_ID)
        pieces += turn.handle(Patch(op="add", path=note_path, value={**note, "children": []}))
        children += [RULE_ELEMENT_ID, FOOTNOTE_ELEMENT_ID]
    wrap = {"type": "Stack", "props": {"direction": "column"}, "children": children}
    pieces += turn.handle(Patch(op="add", path=element_path(TURN_ELEMENT_ID), value=wrap))
    pieces += turn.handle(Patch(op="add", path=ROOT_PATH, value=TURN_ELEMENT_ID))
    # The server's rows are the operator's to keep enabled: a Stack or Text
    # the catalog lacks is dropped silently by `Screen`, and the screen
    # would file with no root - so it is refused like a model's element.
    unplaced = [
        f"{element_id}: 서버 요소의 컴포넌트가 카탈로그에 없다 - 운영자가 켜야 한다"
        for element_id in (*(child for child in children if child != root), TURN_ELEMENT_ID)
        if element_id not in turn.elements
    ]
    problems = turn.refused[refused_before:] + unplaced
    return pieces, problems or tangled(TURN_ELEMENT_ID, turn.elements)


def _unanswered_screen(turn: Screen, toolkit: Toolkit) -> list[Patch] | None:
    """What a turn that read rows and ended with no answer shows: its newest results, as read.

    Measured on oMLX Qwen3.6-35B: "경기도에서 영업 중인 식품제조가공업 업소 몇 곳이야?"
    read 7,950 businesses, then spent its closing calls on a read nothing ran
    and ended `agent_answer_missing` - the reader got a failure over rows the
    turn held. Each of the last `UNANSWERED_RESULTS` results is a line of its
    conditions and its table (which says its whole), so a reader sees which
    read is which. None when no result holds a row, or the screen will not place.
    """
    drawn = toolkit.last_drawn(UNANSWERED_RESULTS)
    if not drawn:
        return None
    elements: list[dict[str, Any]] = [
        {"id": "unanswered-note", "type": "Text", "props": {"text": UNANSWERED_SCREEN_NOTE}}
    ]
    for ref, columns, conditions in drawn:
        said = f"조건: {conditions}" if conditions else "조건 없이 읽은 결과"
        elements += [
            {"id": f"{ref}-said", "type": "Text", "props": {"text": said, "tone": "secondary"}},
            {
                "id": f"{ref}-rows",
                "type": "Table",
                "props": {"rows": {BINDING_KEY: f"/{ref}/data/items"}, "columns": columns},
            },
        ]
    root = {"id": "unanswered", "type": "Stack", "children": [e["id"] for e in elements]}
    pieces, problems = place_elements(turn, "unanswered", [root, *elements], claims=False)
    if problems:
        return None
    pieces, problems = _framed(turn, toolkit, UNANSWERED_SCREEN_TITLE, pieces)
    return None if problems else pieces


def _report_tool(
    runner: AgentRunner, toolkit: Toolkit, conversation_id: str, llm_id: str, actor: str
) -> BaseTool:
    """`request_report`: file the ask with the runner and tell the screen which run to follow.

    The ask is a question and its subject - what the report is about, stated
    as a `query_entity` call and checked as one before anything is filed. A
    subject no query answers is refused with what to change, and no run is
    started on it. One run is filed per turn; the mark is set before the
    first await, so two calls in one reply cannot both file.
    """
    filed: list[AgentRunCreateRequest] = []

    async def request(question: str, subject: dict[str, Any]) -> str:
        if filed:
            problem = "이번 턴에 이미 보고서를 맡겼다 - 보고서 카드가 진행을 보여준다"
            return dumps(refused(REPORT_TOOL_NAME, REPORT_FILED_CODE, problems=[problem]))
        # A call without its subject never gets here: `TypedArguments` holds the
        # schema's `required` and refuses it by path.
        entity, where = str(subject.get("entity", "")), list(subject.get("where") or [])
        refusal = toolkit.refused_subject(REPORT_TOOL_NAME, entity, where)
        if refusal is not None:
            return refusal
        asked = AgentRunCreateRequest(
            question=question[:QUESTION_MAX_LENGTH],
            subject=AgentRunSubject(entity=entity, where=where),
            conversation_id=conversation_id,
        )
        filed.append(asked)
        agent_run_id = await runner.request(asked, UUID(llm_id), actor)
        get_stream_writer()(ReportRequested(agent_run_id=str(agent_run_id)))
        result = {"agent_run_id": str(agent_run_id), "run_status": "QUEUED"}
        return dumps(answered(REPORT_TOOL_NAME, result))

    return StructuredTool.from_function(
        coroutine=request,
        name=REPORT_TOOL_NAME,
        description=REPORT_TOOL_DESCRIPTION,
        args_schema=_report_schema(toolkit.entities.entities()),
    )


def _report_schema(entities: list[str]) -> dict[str, Any]:
    """`request_report`'s arguments: the question, and its subject as a `query_entity` call."""
    return {
        "type": "object",
        "properties": {
            "question": {
                "type": "string",
                "description": (
                    "분석가가 되묻지 않고 수행할 수 있게 구체적으로 다시 쓴 요청 - 분석가는 이 "
                    "대화를 보지 못하므로 그 자체로 읽혀야 한다: 이전 대화가 정한 주제·조건"
                    "(대상의 이름, 기간)을 '그것'이 아니라 이름으로 담는다"
                ),
            },
            "subject": {
                "type": "object",
                "description": (
                    f"보고서가 다루는 대상 - {QUERY_TOOL_NAME} 의 entity 와 where 그대로. "
                    "이전 대화가 정한 조건(대상의 이름, 기간)을 모두 where 에 담는다. "
                    "대상이 전체면 where 는 []"
                ),
                "properties": {
                    "entity": {
                        "type": "string",
                        "enum": entities,
                        "description": f"보고서가 다루는 엔티티 - {QUERY_TOOL_NAME} 의 entity",
                    },
                    "where": {
                        "type": "array",
                        "items": {"type": "string"},
                        "description": f"대상을 좁히는 조건들 - {QUERY_TOOL_NAME} 의 where 그대로",
                    },
                },
                "required": ["entity", "where"],
            },
        },
        "required": ["question", "subject"],
    }
