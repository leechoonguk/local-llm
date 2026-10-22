# ============================================================
# Imports
# ============================================================

from __future__ import annotations

import json
from collections.abc import Awaitable, Callable, Mapping
from typing import Any

from jsonschema import Draft202012Validator
from jsonschema.exceptions import ValidationError
from langchain.agents.middleware import (
    AgentMiddleware,
    AgentState,
    ModelRequest,
    ModelResponse,
)
from langchain.agents.middleware.types import ToolCallRequest, hook_config
from langchain_core.messages import AIMessage, HumanMessage, RemoveMessage, ToolCall, ToolMessage
from langchain_core.tools import BaseTool
from langgraph.graph.message import REMOVE_ALL_MESSAGES
from langgraph.types import Command

from app.agent.harness.answer import (
    ANSWER_REPEATED_CODE,
    ARGUMENTS_INVALID_CODE,
    NOT_OFFERED_CODE,
    PROBLEM_MAX_CHARS,
    UNREAD_CLAIM,
    answered,
    dumps,
    handing_back,
    of_text,
    parsed,
    refused,
)
from app.agent.harness.role import TASK_TOOL_NAME, Accepted, Answer, Offer, Steps
from app.core.tracing import traced_prompt
from app.models.agent.prompt import AgentPrompt


# ============================================================
# Constants
# ============================================================

#: What the last call a run may make is told when its role answers in words:
#: its tools are still in the request, every call to one is refused, and it
#: answers from what it gathered.
CLOSING_NOTE = (
    "이번이 마지막 호출이다. 툴은 더 부를 수 없다 - 부르면 거절된다. 지금까지 받은 결과로 답을 "
    "쓴다 - 충분하지 않으면 무엇을 찾았고 무엇을 더 좁혀 물어야 하는지 한두 문장으로 말한다."
)

#: The same, when its role answers through a tool: that tool alone is taken.
CLOSING_ANSWER_NOTE = (
    "이번이 마지막 호출이다. {tool} 만 부를 수 있다 - 다른 툴은 거절된다. 지금까지 받은 결과로 "
    "답을 {tool} 로 낸다 - 충분하지 않으면 찾은 것만으로 낸다."
)

#: What a call the closing call made is answered with, when nothing may run it.
CLOSING_REFUSAL = "마지막 호출이라 툴을 부를 수 없다 - 지금까지 받은 결과로 답한다"

#: What a role is told when its answer was refused: the answer alone is taken now.
ANSWER_STEP_NOTE = (
    "{tool} 가 거절되었다. 이제 {tool} 만 부를 수 있다 - 다른 툴은 거절된다. "
    "error.problems 를 고쳐 {tool} 를 다시 부른다."
)

#: What a workflow's step is told as it begins (`Steps`): the tools it may call.
STEP_NOTE = "이 단계에서 부를 수 있는 툴: {tools}. 다른 툴은 거절된다."

#: What a role that answers through a tool is told when it wrote words instead:
#: words alone end nothing, the answer is the tool's.
ANSWER_REMINDER = "답은 {tool} 로 낸다 - 문장만으로는 끝나지 않는다. {tool} 를 부른다."

#: The `name` of every message the harness itself adds to a run - a note, a
#: reminder - so no reader takes one for the reader's question. Each is added
#: to the run's state, never to one request alone: a request is the thread so
#: far, and a note sent once and gone from the next request is a history the
#: next replayed thinking block was not made after.
INSTRUCTION_NAME = "harness"

#: Where an instruction says what it is (`_told`): the closing note, the
#: answer step's note, or a step's - which carries the step's tools.
INSTRUCTION_KEY = "instruction"
CLOSING_MARK = "closing"
ANSWER_STEP_MARK = "answer_step"
STEP_MARK = "step"
STEP_TOOLS_KEY = "step_tools"

#: The JSON type of a sent value, by its Python type - `bool` before `int`,
#: which it is a subclass of.
JSON_TYPES: tuple[tuple[str, type | tuple[type, ...]], ...] = (
    ("null", type(None)),
    ("boolean", bool),
    ("integer", int),
    ("number", float),
    ("string", str),
    ("array", list),
    ("object", dict),
)

#: The state key `ModelCallLimitMiddleware` counts a run's model calls under.
RUN_CALLS_KEY = "run_model_call_count"

#: The mark a reply carries when the closing call made it: a call it makes
#: is refused - but once a run its reads are run (`CLOSING_READ_KEY`).
CLOSING_KEY = "closing"

#: The mark a closing reply carries when its reads are run once instead of refused:
#: one per run, so the closing call after it has what it asked for.
CLOSING_READ_KEY = "closing_read"


# ============================================================
# Classes
# ============================================================


class OfferedTools(AgentMiddleware):
    """Offers the model only the tools named, whatever the harness mounted - the same in every call.

    A deep agent always mounts its filesystem tools (`ls`, `read_file`,
    `write_file`, `edit_file`, `delete`, `glob`, `grep`) and, with any
    subagent, `task` - the middleware that adds them is protected and cannot be
    left out. Our agents read the database through declared tools and nothing
    else, so what the model is *offered* is narrowed here, on every model call.
    Measured on deepagents 0.7.19: the request carried the seven filesystem
    tools and `task` beside the one declared tool; after this, only the one.

    Hiding is not refusing: the tool node still holds every mounted tool, and a
    model that names `task` from memory ran the general-purpose subagent - all
    tools, no guards (measured, before this). So a call to a name not offered
    is answered with an error message and never reaches its tool - one that
    names the tools there are: measured on gemini-3.1-flash-lite, a turn called
    `title:library_search_titles` (an entity's own tool, never
    offered), read a bare refusal, and spent a second call finding `query_entity`.

    A workflow whose steps are a fixed order (plan, collect, write - `Steps`)
    offers each step's tools and no other, so the order is the structure's
    rather than a rule's prose - measured, a planner told the order wrote its
    plan three times and asked for component schemas before it had any data.
    The request still carries every step's tools: a step is told what it may
    call as it begins (`STEP_NOTE`) and a call outside it is refused. Cutting
    the request's `tools` per step changed the prefix every replayed thinking
    block is bound to (measured on conversation 9ca9c4a4, a closing call cut
    to one tool was refused by the API).
    """

    def __init__(self, offer: Offer) -> None:
        super().__init__()
        self.offer = offer
        self.mounted = frozenset(offer.tools if isinstance(offer, Steps) else offer)

    def names(self, state: Mapping[str, Any]) -> frozenset[str]:
        """What is offered in this state."""
        if isinstance(self.offer, Steps):
            return frozenset(self.offer.step(state))
        return self.mounted

    def before_model(self, state: AgentState, runtime: Any) -> dict[str, Any] | None:
        """The synchronous path of the step's note below."""
        return self._stepped(state)

    async def abefore_model(self, state: AgentState, runtime: Any) -> dict[str, Any] | None:
        return self._stepped(state)

    def wrap_model_call(
        self,
        request: ModelRequest,
        handler: Callable[[ModelRequest], ModelResponse],
    ) -> ModelResponse:
        """The synchronous path, so `invoke` narrows exactly as `ainvoke` does."""
        return handler(self._narrowed(request))

    async def awrap_model_call(
        self,
        request: ModelRequest,
        handler: Callable[[ModelRequest], Awaitable[ModelResponse]],
    ) -> ModelResponse:
        return await handler(self._narrowed(request))

    def wrap_tool_call(
        self,
        request: ToolCallRequest,
        handler: Callable[[ToolCallRequest], ToolMessage | Command[Any]],
    ) -> ToolMessage | Command[Any]:
        """The synchronous path of the refusal below."""
        refused = self._refused(request)
        return handler(request) if refused is None else refused

    async def awrap_tool_call(
        self,
        request: ToolCallRequest,
        handler: Callable[[ToolCallRequest], Awaitable[ToolMessage | Command[Any]]],
    ) -> ToolMessage | Command[Any]:
        refused = self._refused(request)
        return await handler(request) if refused is None else refused

    def _refused(self, request: ToolCallRequest) -> ToolMessage | None:
        """An error answer for a call to a tool this state does not offer, else None."""
        name = request.tool_call["name"]
        names = self.names(request.state)
        if name in names:
            return None
        return ToolMessage(
            content=dumps(refused(name, NOT_OFFERED_CODE, options=sorted(names))),
            tool_call_id=request.tool_call["id"] or "",
            name=name,
            status="error",
        )

    def _narrowed(self, request: ModelRequest) -> ModelRequest:
        """The request's tools cut to what this agent ever offers - never to one step's."""
        return request.override(
            tools=[tool for tool in request.tools if _tool_name(tool) in self.mounted]
        )

    def _stepped(self, state: Mapping[str, Any]) -> dict[str, Any] | None:
        """The step's note when the step's tools differ from the last a note named, else None."""
        if not isinstance(self.offer, Steps):
            return None
        names = sorted(self.names(state))
        told = next(
            (
                message.additional_kwargs.get(STEP_TOOLS_KEY)
                for message in reversed(_run(state))
                if _is_instruction(message, STEP_MARK)
            ),
            None,
        )
        if told == names:
            return None
        note = _instruction(STEP_NOTE.format(tools=", ".join(names)), STEP_MARK)
        note.additional_kwargs[STEP_TOOLS_KEY] = names
        return {"messages": [note]}


class CallOrder(AgentMiddleware):
    """A thread read back as it was sent: each reply's tool answers in the order of its calls.

    A run sends the answers of one reply's parallel calls in the order of the
    calls; the checkpointer keeps them in the order they finished, and the
    next run on the thread read them back that way. Measured on Claude Sonnet
    5.5 (conversation 0b053cdc): the second turn sent `describe_components`
    before `describe_entities` where the first had sent them the other way,
    and the prompt cache read the thread only up to there - the history a
    replayed thinking block was made after had changed. So as a run begins,
    answers out of their calls' order are put back in it; a thread already in
    order is left as it is.
    """

    def before_agent(self, state: AgentState, runtime: Any) -> dict[str, Any] | None:
        """The synchronous path of the reorder below."""
        return _in_call_order(state)

    async def abefore_agent(self, state: AgentState, runtime: Any) -> dict[str, Any] | None:
        return _in_call_order(state)


class TypedArguments(AgentMiddleware):
    """Every call is held to its tool's own schema before it runs (contract clause 1).

    LangChain validates a tool whose schema is a model; one whose schema is a
    hand-written JSON schema (`query_entity`, `request_report`) is called with
    whatever the model sent - and a role's answer is held the same way, by
    `CheckedAnswer`. Measured on oMLX
    Qwen3.6-35B: an element sent as a string reached `place_elements`, which
    read it as an object, and the report run died on `'str' object has no
    attribute 'get'`. A call its schema does not admit is refused instead,
    each violation by its path, and the tool never sees it.
    """

    def wrap_tool_call(
        self,
        request: ToolCallRequest,
        handler: Callable[[ToolCallRequest], ToolMessage | Command[Any]],
    ) -> ToolMessage | Command[Any]:
        """The synchronous path of the refusal below."""
        refused = _untyped(request)
        return handler(request) if refused is None else refused

    async def awrap_tool_call(
        self,
        request: ToolCallRequest,
        handler: Callable[[ToolCallRequest], Awaitable[ToolMessage | Command[Any]]],
    ) -> ToolMessage | Command[Any]:
        refused = _untyped(request)
        return await handler(request) if refused is None else refused


class UniformAnswers(AgentMiddleware):
    """Every tool answer the model reads is one object of the one shape - harness tools too.

    The declared tools, the control tools and the refusals build their
    answers in the shape (`app/agent/harness/answer.py`); the harness's own tools do
    not: `write_todos` answers a sentence, `task` its subagent's last words,
    and a framework limit a line of text. This wraps whatever is not yet an
    answer - the plan as `todos`, a subagent's hand-back as the answers it was
    given (`results`) beside its words (`note`), a text as `text`, a failed
    message's text as a `tool_failed` refusal - so the model reads one format
    from every tool (rule://backend-agent, One Answer Shape). Measured before:
    the planner read seven shapes in one run, and a collector's prose
    hand-back dropped the refs it had bound.
    """

    def wrap_tool_call(
        self,
        request: ToolCallRequest,
        handler: Callable[[ToolCallRequest], ToolMessage | Command[Any]],
    ) -> ToolMessage | Command[Any]:
        """The synchronous path, so `invoke` answers exactly as `ainvoke` does."""
        name = request.tool_call["name"]
        if name != TASK_TOOL_NAME:
            return _uniform(handler(request), name, [])
        with handing_back() as gathered:
            outcome = handler(request)
        return _uniform(outcome, name, gathered)

    async def awrap_tool_call(
        self,
        request: ToolCallRequest,
        handler: Callable[[ToolCallRequest], Awaitable[ToolMessage | Command[Any]]],
    ) -> ToolMessage | Command[Any]:
        name = request.tool_call["name"]
        if name != TASK_TOOL_NAME:
            # Only a subagent's run gathers: a gathering around each of its own
            # calls would keep their answers from the `task` that ran them.
            return _uniform(await handler(request), name, [])
        with handing_back() as gathered:
            outcome = await handler(request)
        return _uniform(outcome, name, gathered)


class AnswersThrough(AgentMiddleware):
    """A role with an answer ends through it, and only through it.

    Every model call must call a tool or the answer (`tool_choice="any"`,
    which a `ToolStrategy` forces on its own); a reply of words alone is
    answered with `ANSWER_REMINDER` and the model is asked again, for a
    provider that does not hold the choice - oMLX does not (probed: asked
    with `tool_choice="required"`, Qwen3.6-35B answered in prose). An
    accepted answer is the run's `structured_response`, which ends the loop
    where it lands - no closing sentence nobody reads. Measured on oMLX
    Qwen3.6-35B: three chat turns of eighteen ended in words before ever
    calling `show_screen`, and the reader got no screen; measured on gemini, a
    planner answered an accepted `submit_report` with one more `write_todos`
    and a closing sentence - two model calls of nine.

    Once the answer has been refused in this run, the role is in its answer
    step: it is told so (`ANSWER_STEP_NOTE`, once a run) and any call but the
    answer is refused as not offered - the request's tools stay what they
    were, so the history every replayed thinking block was made after stays
    whole. Measured on oMLX Qwen3.6-35B: after a refused screen, five
    turns of eighteen spent their calls on more reads and
    `describe_components` and ran out before the screen was sent again. The
    run is the thread's messages from `run_from` on (`ConversationMemory`): a
    checkpointer thread holds every earlier turn's answer, and none of those
    puts this turn in its answer step. Nor does a refusal whose every problem
    is a claim no result holds (`UNREAD_CLAIM`): its fix may be the read the
    run never made.
    """

    def __init__(self, answer: str, offered: Callable[[Mapping[str, Any]], frozenset[str]]) -> None:
        super().__init__()
        self.answer = answer
        self.offered = offered

    def before_model(self, state: AgentState, runtime: Any) -> dict[str, Any] | None:
        """The synchronous path of the answer step's note below."""
        return self._stepped(state)

    async def abefore_model(self, state: AgentState, runtime: Any) -> dict[str, Any] | None:
        return self._stepped(state)

    def wrap_model_call(
        self,
        request: ModelRequest,
        handler: Callable[[ModelRequest], ModelResponse],
    ) -> ModelResponse:
        """The synchronous path, so `invoke` is held exactly as `ainvoke` is."""
        return handler(_any_tool(request))

    async def awrap_model_call(
        self,
        request: ModelRequest,
        handler: Callable[[ModelRequest], Awaitable[ModelResponse]],
    ) -> ModelResponse:
        return await handler(_any_tool(request))

    def wrap_tool_call(
        self,
        request: ToolCallRequest,
        handler: Callable[[ToolCallRequest], ToolMessage | Command[Any]],
    ) -> ToolMessage | Command[Any]:
        """The synchronous path of the refusal below."""
        refused = self._off_step(request)
        return handler(request) if refused is None else refused

    async def awrap_tool_call(
        self,
        request: ToolCallRequest,
        handler: Callable[[ToolCallRequest], Awaitable[ToolMessage | Command[Any]]],
    ) -> ToolMessage | Command[Any]:
        refused = self._off_step(request)
        return await handler(request) if refused is None else refused

    @hook_config(can_jump_to=["model"])
    def after_model(self, state: AgentState, runtime: Any) -> dict[str, Any] | None:
        """The synchronous path of the reminder below."""
        return self._reminded(state)

    @hook_config(can_jump_to=["model"])
    async def aafter_model(self, state: AgentState, runtime: Any) -> dict[str, Any] | None:
        return self._reminded(state)

    def _answering(self, state: Mapping[str, Any]) -> bool:
        """Whether this run's answer was refused while this state offers it."""
        if self.answer not in self.offered(state):
            return False
        return any(
            isinstance(message, ToolMessage)
            and message.name == self.answer
            and message.status == "error"
            and not _unread_only(message)
            for message in _run(state)
        )

    def _stepped(self, state: Mapping[str, Any]) -> dict[str, Any] | None:
        """The answer step's note as the step begins, once a run, else None."""
        if not self._answering(state) or _instructed(state, ANSWER_STEP_MARK):
            return None
        note = ANSWER_STEP_NOTE.format(tool=self.answer)
        return {"messages": [_instruction(note, ANSWER_STEP_MARK)]}

    def _off_step(self, request: ToolCallRequest) -> ToolMessage | None:
        """A refusal for a call other than the answer in the answer step, else None."""
        name = request.tool_call["name"]
        if not self._answering(request.state) or _closing_read(request.state):
            return None
        return ToolMessage(
            content=dumps(refused(name, NOT_OFFERED_CODE, options=[self.answer])),
            tool_call_id=request.tool_call["id"] or "",
            name=name,
            status="error",
        )

    def _reminded(self, state: AgentState) -> dict[str, Any] | None:
        """The model asked again when it answered in words with no call, else nothing."""
        last = state["messages"][-1] if state["messages"] else None
        if (
            not isinstance(last, AIMessage)
            or last.tool_calls
            or state.get("structured_response") is not None
        ):
            return None
        told = ANSWER_REMINDER.format(tool=self.answer)
        return {"messages": [_instruction(told)], "jump_to": "model"}


class ClosingCall(AgentMiddleware):
    """The last model call a run may make is told it is the last, and may only answer.

    A role answers through its answer (the chat's `show_screen`, the
    planner's `submit_report`) or, with none, in words. Measured: a business
    lookup took four searches and a detail read, the fifth call was the last
    the limit allowed, the model spent it on another tool call, and the turn
    ended with results bound and not a word said - a blank bubble. So the
    closing call is told it closes (`CLOSING_ANSWER_NOTE`, or `CLOSING_NOTE`
    when this step does not offer the answer: a planner with nothing collected
    yet has no report to submit, and closes in words), and every call its
    reply makes is refused (`CLOSING_REFUSAL`) - the answer is not a tool call
    the tool node runs, so it alone goes through.

    The note is a message of the run, added once as the first closing call
    begins; the request's `tools` and `system` stay what every call of the run
    was sent. Measured on Claude Sonnet 5.5 (conversation 9ca9c4a4): a closing
    call cut to `show_screen` alone with the note appended to the system
    prompt was refused - "the `system` prompt and the `tools` list both
    differ from when this block was created" - and the turn answered nothing.

    Once a run, a closing reply of reads alone has them run (`CLOSING_READ_KEY`,
    `_read_once`), answer step or not, and the next call closes over their
    result: measured on oMLX Qwen3.6-35B, a closing call that wanted one more
    read sent it eight times over four closing calls, 50s, before the turn
    ended unanswered. Every call after the last is closing too, until the
    run's limit (`ANSWER_RETRIES` past its budget): a refused screen sent
    again fixed, a refused read answered by the answer.
    """

    def __init__(
        self,
        model_calls: int,
        answer: str | None,
        offered: Callable[[Mapping[str, Any]], frozenset[str]],
    ) -> None:
        super().__init__()
        self.last = model_calls - 1
        self.answer = answer
        self.offered = offered

    def before_model(self, state: AgentState, runtime: Any) -> dict[str, Any] | None:
        """The synchronous path of the closing note below."""
        return self._noted(state)

    async def abefore_model(self, state: AgentState, runtime: Any) -> dict[str, Any] | None:
        return self._noted(state)

    def wrap_model_call(
        self,
        request: ModelRequest,
        handler: Callable[[ModelRequest], ModelResponse],
    ) -> ModelResponse:
        """The synchronous path, so `invoke` closes exactly as `ainvoke` does."""
        reply = handler(request)
        return self._marked(request.state, reply)

    async def awrap_model_call(
        self,
        request: ModelRequest,
        handler: Callable[[ModelRequest], Awaitable[ModelResponse]],
    ) -> ModelResponse:
        reply = await handler(request)
        return self._marked(request.state, reply)

    def wrap_tool_call(
        self,
        request: ToolCallRequest,
        handler: Callable[[ToolCallRequest], ToolMessage | Command[Any]],
    ) -> ToolMessage | Command[Any]:
        """The synchronous path of the refusal below."""
        refused = self._refused(request)
        return handler(request) if refused is None else refused

    async def awrap_tool_call(
        self,
        request: ToolCallRequest,
        handler: Callable[[ToolCallRequest], Awaitable[ToolMessage | Command[Any]]],
    ) -> ToolMessage | Command[Any]:
        refused = self._refused(request)
        return await handler(request) if refused is None else refused

    def _closing(self, state: Mapping[str, Any]) -> bool:
        """Whether the call about to be made is a closing call.

        A run whose last reads all came back empty or refused gets the closing
        call's place for one read more: measured on "식품첨가물제조엄 영업중인 곳
        몇개?", the last exploring call read `business_state~영업중` (0 rows),
        and the closing call wrote `status=ACTIVE` five times over as calls
        nothing ran - the answer said the 2,979 of every status instead. A
        role that answers in words (the collector) hands back what it found.
        """
        calls = int(state.get(RUN_CALLS_KEY, 0))
        empty = (
            calls == self.last and self.answer is not None and _came_back_empty(state, self.answer)
        )
        return calls >= self.last and not empty

    def _answer(self, state: Mapping[str, Any]) -> str | None:
        """The answer the closing call may give here, or None when it answers in words."""
        if self.answer is None or self.answer not in self.offered(state):
            return None
        return self.answer

    def _noted(self, state: Mapping[str, Any]) -> dict[str, Any] | None:
        """The closing note as the first closing call begins, once a run, else None."""
        if not self._closing(state) or _instructed(state, CLOSING_MARK):
            return None
        answer = self._answer(state)
        note = CLOSING_NOTE if answer is None else CLOSING_ANSWER_NOTE.format(tool=answer)
        return {"messages": [_instruction(note, CLOSING_MARK)]}

    def _marked(self, state: Mapping[str, Any], reply: ModelResponse) -> ModelResponse:
        """A closing call's reply marked as one - its reads, once a run, marked to run."""
        if not self._closing(state):
            return reply
        for message in reply.result:
            if isinstance(message, AIMessage):
                message.additional_kwargs[CLOSING_KEY] = True
        _read_once(state, reply, self._answer(state))
        return reply

    def _refused(self, request: ToolCallRequest) -> ToolMessage | None:
        """A refusal for a call a closing reply made, unless it is the run's one read."""
        messages = list(request.state.get("messages") or [])
        last = messages[-1] if messages else None
        if not isinstance(last, AIMessage) or not last.additional_kwargs.get(CLOSING_KEY):
            return None
        if last.additional_kwargs.get(CLOSING_READ_KEY):
            return None
        answer = self._answer(request.state)
        name = request.tool_call["name"]
        return ToolMessage(
            content=dumps(
                refused(
                    name,
                    NOT_OFFERED_CODE,
                    problems=[CLOSING_REFUSAL],
                    options=[] if answer is None else [answer],
                )
            ),
            tool_call_id=request.tool_call["id"] or "",
            name=name,
            status="error",
        )


class PromptStamp(AgentMiddleware):
    """Stamps every model call with the `agent_prompt` row and version whose rules it carries.

    Per call, not per run: a report's planner and collector are two prompts in
    one run, and a context set around the run would file the collector's calls
    under the planner's row. The row's call log (`GET /agent/{id}/calls`) is
    this stamp read back, and its version is how an edit's effect is read off
    that log - the calls before and after it carry different numbers.
    """

    def __init__(self, prompt: AgentPrompt) -> None:
        super().__init__()
        self.prompt_id = str(prompt.id)
        self.version = prompt.version

    def wrap_model_call(
        self,
        request: ModelRequest,
        handler: Callable[[ModelRequest], ModelResponse],
    ) -> ModelResponse:
        """The synchronous path, so `invoke` is stamped exactly as `ainvoke` is."""
        with traced_prompt(self.prompt_id, self.version):
            return handler(request)

    async def awrap_model_call(
        self,
        request: ModelRequest,
        handler: Callable[[ModelRequest], Awaitable[ModelResponse]],
    ) -> ModelResponse:
        with traced_prompt(self.prompt_id, self.version):
            return await handler(request)


class CheckedAnswer(AgentMiddleware):
    """The answer a model call gave, held to its schema and its role's check, or refused.

    LangChain parses a JSON-schema answer as it came (`_parse_with_schema`
    returns the dict untouched), so the schema is held here, by path, as
    `TypedArguments` holds a tool's; then the role's own `check` places it.
    Accepted, the call is answered `answered(name, result)` and the run ends
    on its `structured_response`. Refused - by the schema, the check, a reply
    that sent the answer twice (`answer_repeated`) or a step that does not
    offer it (`tool_not_offered`) - the call is answered with the refusal in
    the one shape and the reply's other calls are dropped: a refused answer
    puts the role in its answer step, which runs nothing else (`AnswersThrough`),
    and a reply's answer message would end the run once its other calls ran.

    The innermost guard: what every other guard reads of the reply - the
    closing call's retry, the reminder, the call limit - is the checked one.
    """

    def __init__(
        self, answer: Answer, offered: Callable[[Mapping[str, Any]], frozenset[str]]
    ) -> None:
        super().__init__()
        self.answer = answer
        self.offered = offered

    async def awrap_model_call(
        self,
        request: ModelRequest,
        handler: Callable[[ModelRequest], Awaitable[ModelResponse]],
    ) -> ModelResponse:
        return await self._checked(request, await handler(request))

    async def _checked(self, request: ModelRequest, response: ModelResponse) -> ModelResponse:
        name = self.answer.name
        replies = [message for message in response.result if isinstance(message, AIMessage)]
        reply = replies[0] if replies else None
        calls = [] if reply is None else [call for call in reply.tool_calls if call["name"] == name]
        if reply is None or not calls:
            return response
        offered = self.offered(request.state)
        if name not in offered:
            refusal = refused(name, NOT_OFFERED_CODE, options=sorted(offered))
            return _told(reply, [(call, refusal) for call in calls], None)
        if len(calls) > 1:
            problem = f"{name} 는 한 응답에 한 번만 부른다 - 답 하나로 다시 부른다"
            refusal = refused(name, ANSWER_REPEATED_CODE, problems=[problem])
            return _told(reply, [(call, refusal) for call in calls], None)
        call = calls[0]
        call["args"] = _decoded(self.answer.schema, call["args"])
        problems = _violations(self.answer.schema, call["args"])
        checked = (
            refused(name, ARGUMENTS_INVALID_CODE, problems=problems)
            if problems
            else await self.answer.check(call["args"])
        )
        if isinstance(checked, Accepted):
            return _told(reply, [(call, answered(name, checked.result))], checked.value)
        return _told(reply, [(call, checked)], None)


# ============================================================
# Functions
# ============================================================


def _uniform(
    outcome: ToolMessage | Command[Any], name: str, gathered: list[dict[str, Any]]
) -> ToolMessage | Command[Any]:
    """A tool's outcome with every message it carries turned into the one shape."""
    if isinstance(outcome, ToolMessage):
        return _shaped(outcome, name, None, gathered)
    update = outcome.update
    if not isinstance(update, dict):
        return outcome
    todos = update.get("todos")
    messages = [
        _shaped(message, name, todos, gathered) if isinstance(message, ToolMessage) else message
        for message in update.get("messages") or []
    ]
    return Command(graph=outcome.graph, update={**update, "messages": messages}, goto=outcome.goto)


def _shaped(
    message: ToolMessage, name: str, todos: Any, gathered: list[dict[str, Any]]
) -> ToolMessage:
    """One tool message in the one shape; one already in it is left as it is."""
    text = message.text
    if parsed(text) is not None:
        return message
    failed = message.status == "error"
    if failed:
        answer = of_text(name, text, failed=True)
    elif name == TASK_TOOL_NAME:
        answer = answered(name, {"results": gathered, "note": text})
    elif todos is not None:
        answer = answered(name, {"todos": todos})
    else:
        answer = of_text(name, text, failed=False)
    return message.model_copy(update={"name": name, "content": dumps(answer)})


def _in_call_order(state: Mapping[str, Any]) -> dict[str, Any] | None:
    """The thread with each reply's tool answers in its calls' order, or None when they are."""
    messages = list(state.get("messages") or [])
    ordered: list[Any] = []
    index = 0
    while index < len(messages):
        message = messages[index]
        ordered.append(message)
        index += 1
        if not isinstance(message, AIMessage) or len(message.tool_calls) < 2:
            continue
        end = index
        while end < len(messages) and isinstance(messages[end], ToolMessage):
            end += 1
        rank = {call["id"]: place for place, call in enumerate(message.tool_calls)}
        answers = messages[index:end]
        ordered.extend(sorted(answers, key=lambda answer: rank.get(answer.tool_call_id, len(rank))))
        index = end
    if [id(message) for message in ordered] == [id(message) for message in messages]:
        return None
    return {"messages": [RemoveMessage(id=REMOVE_ALL_MESSAGES), *ordered]}


def _run(state: Mapping[str, Any]) -> list[Any]:
    """This run's messages: the thread's from `run_from` on (`ConversationMemory`)."""
    return list(state.get("messages") or [])[int(state.get("run_from") or 0) :]


def _instruction(text: str, mark: str | None = None) -> HumanMessage:
    """A message the harness adds to the run - a note or a reminder - named as the harness's."""
    kwargs = {} if mark is None else {INSTRUCTION_KEY: mark}
    return HumanMessage(content=text, name=INSTRUCTION_NAME, additional_kwargs=kwargs)


def _is_instruction(message: Any, mark: str) -> bool:
    """Whether `message` is the harness's note of this kind."""
    return (
        isinstance(message, HumanMessage) and message.additional_kwargs.get(INSTRUCTION_KEY) == mark
    )


def _instructed(state: Mapping[str, Any], mark: str) -> bool:
    """Whether this run was already told the note of this kind."""
    return any(_is_instruction(message, mark) for message in _run(state))


def _unread_only(message: ToolMessage) -> bool:
    """Whether a refusal's every problem is a claim no result holds."""
    answer = parsed(message.text)
    problems = ((answer or {}).get("error") or {}).get("problems") or []
    return bool(problems) and all(str(p).startswith(UNREAD_CLAIM) for p in problems)


def _came_back_empty(state: Mapping[str, Any], answer: str) -> bool:
    """Whether the last reads of this run were all refused or found no row.

    An answer that bound nothing and refused nothing - a describe, a facets
    lookup - says how to read, not what was found, and is passed over:
    measured, a read that found no row, then a facets lookup and a describe,
    left the closing call wanting the read it was now told how to make.
    """
    last: list[dict[str, Any]] = []
    for message in reversed(_run(state)):
        if isinstance(message, ToolMessage) and message.name == answer:
            return False
        if not isinstance(message, ToolMessage):
            if last:
                break
            continue
        told = parsed(message.text) or {}
        if told.get("status") == "ok" and told.get("ref") is None:
            continue
        last.append(told)
    return bool(last) and all(
        answer.get("status") == "error" or (answer.get("result") or {}).get("total") == 0
        for answer in last
    )


def _any_tool(request: ModelRequest) -> ModelRequest:
    """The request made to call some tool, when it offers any."""
    return request.override(tool_choice="any") if request.tools else request


def _read_once(state: Mapping[str, Any], reply: ModelResponse, answer: str | None) -> bool:
    """Whether a closing reply that calls reads alone has them run, once a run - marked so.

    Measured on oMLX Qwen3.6-35B: a closing call wanted the read that answers
    the question (삼양식품's records, a 설탕 ranking for its chart) and sent it
    again on every closing call, each refused, until the turn ended with no
    answer. Run once, the closing call after it answers over its result.
    """
    calls = [
        call
        for message in reply.result
        if isinstance(message, AIMessage)
        for call in message.tool_calls
    ]
    if answer is None or not calls or any(call["name"] == answer for call in calls):
        return False
    if any(
        isinstance(message, AIMessage) and message.additional_kwargs.get(CLOSING_READ_KEY)
        for message in _run(state)
    ):
        return False
    for message in reply.result:
        if isinstance(message, AIMessage):
            message.additional_kwargs[CLOSING_READ_KEY] = True
    return True


def _closing_read(state: Mapping[str, Any]) -> bool:
    """Whether the calls about to run are a closing call's one read (`_read_once`)."""
    messages = list(state.get("messages") or [])
    last = messages[-1] if messages else None
    return isinstance(last, AIMessage) and bool(last.additional_kwargs.get(CLOSING_READ_KEY))


def _untyped(request: ToolCallRequest) -> ToolMessage | None:
    """A refusal for a call its tool's JSON schema does not admit, else None."""
    tool = request.tool
    if tool is None or not isinstance(tool.args_schema, dict):
        return None
    request.tool_call["args"] = _decoded(tool.args_schema, request.tool_call["args"])
    problems = _violations(tool.args_schema, request.tool_call["args"])
    if not problems:
        return None
    name = request.tool_call["name"]
    return ToolMessage(
        content=dumps(refused(name, ARGUMENTS_INVALID_CODE, problems=problems)),
        tool_call_id=request.tool_call["id"] or "",
        name=name,
        status="error",
    )


def _decoded(schema: dict[str, Any], arguments: dict[str, Any]) -> dict[str, Any]:
    """The arguments with each top-level value sent as the JSON text of its type read as it.

    A JSON text is no guess: `"[\"a\", \"b\"]"` is the array it spells. Measured
    on oMLX Qwen3.6-35B, which writes the closing call's arguments with no tool
    bound: `where` sent as the text of its array, eight times in one turn, and
    `elements` the same way in a report. A bare string stays a string - the
    schema then refuses it by path.
    """
    properties = schema.get("properties") or {}
    decoded = dict(arguments)
    for name, value in arguments.items():
        kind = (properties.get(name) or {}).get("type")
        if not isinstance(value, str) or kind in (None, "string"):
            continue
        try:
            read = json.loads(value)
        except ValueError:
            continue
        if _json_type(read) == kind or (kind == "number" and _json_type(read) == "integer"):
            decoded[name] = read
    return decoded


def _violations(schema: dict[str, Any], arguments: dict[str, Any]) -> list[str]:
    """Every way `arguments` break `schema`, by path - none when the schema admits them."""
    validator = Draft202012Validator(schema)
    errors = sorted(validator.iter_errors(arguments), key=lambda error: error.json_path)
    return [_violation(error)[:PROBLEM_MAX_CHARS] for error in errors]


def _told(
    reply: AIMessage,
    answers: list[tuple[ToolCall, dict[str, Any]]],
    value: dict[str, Any] | None,
) -> ModelResponse:
    """The reply with its answer calls answered; a refused answer keeps no other call."""
    if value is None:
        reply.tool_calls = [call for call, _answer in answers]
    told = [
        ToolMessage(
            content=dumps(answer),
            tool_call_id=call["id"] or "",
            name=call["name"],
            status="success" if answer["status"] == "ok" else "error",
        )
        for call, answer in answers
    ]
    return ModelResponse(result=[reply, *told], structured_response=value)


def _violation(error: ValidationError) -> str:
    """One schema violation as the model can act on: where, what was expected, what was sent.

    jsonschema's own message for a wrong type quotes the whole value first and
    the reason last. Measured on oMLX Qwen3.6-35B: `elements` sent as a JSON
    string of the array was refused with a message cut inside the quoted
    value, the model read no reason, and sent it the same way twice more.
    """
    if error.validator == "type":
        sent = _json_type(error.instance)
        return f"{error.json_path}: {error.validator_value} 이어야 한다 - {sent} 를 보냈다"
    return f"{error.json_path}: {error.message}"


def _json_type(value: Any) -> str:
    """The JSON type `value` was sent as - a tool call's arguments are parsed JSON, so one is."""
    return next(name for name, kind in JSON_TYPES if isinstance(value, kind))


def _tool_name(tool: BaseTool | dict[str, Any]) -> str:
    """A tool's name, whether mounted as a tool object or as a provider dict."""
    return tool.name if isinstance(tool, BaseTool) else str(tool.get("name", ""))
