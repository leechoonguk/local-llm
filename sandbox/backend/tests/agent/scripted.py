"""A scripted LangChain chat model for the agent tests.

The agents talk to a model through LangChain's chat-model interface and nothing
else; scripting that seam keeps the graph, the tools, the stream and the
repairs under test without a network. Each `Reply` is one model call: its
text streamed in the pieces given, then its tool calls, then - when set - the
error the provider raised mid-answer.

How a script is consumed - the facts a failing scripted test turns on:

- One list serves the whole run. Every agent the run builds (the planner and
  each subagent it delegates to) takes the next `Reply` from the same list, in
  the order the calls happen, so a test counts the calls of all of them.
- A tool call the graph refuses (an argument the tool does not take, a value
  its schema rejects) still used its `Reply`; the refusal reaches the next call
  as an error `ToolMessage`, and the run goes on.
- When the list runs out, every further call answers an empty `Reply()` - a
  run that ends with no answer has usually run past its script.
- `model.offers[i]` is what call `i` was offered. An agent whose tools were
  all narrowed away binds nothing, and its calls read `offers=[]` - an empty
  list on a role that should hold a tool is the role's `offered`, not the test.

So when a scripted run fails, `print(model.transcript())` first - one line
per call: its index, the role that made it (the first line of its system
prompt after the lines every role's prompt shares), the tools it was offered,
what the `Reply` it used said and called (or that the script had run out), the
tool results it was answering (each tool's name, status, error code and ref,
then the keys of its `result` with each value in short - two hand-offs read
apart by their notes), and the refusal it was answering, in full - and read
the script against those lines instead of counting calls by hand. A failing
test prints it on its own: every model the test built adds a "scripted model
transcript" section to the failure report (`tests/conftest.py`).
`model.seen` keeps every message verbatim for the line you need in full.
`model.seen[i]` is the whole conversation call `i` was sent, every earlier
tool result still in it: the results call `i` answers are its `ToolMessage`s
after its last `AIMessage` - the line's "answering" - while the first
`ToolMessage` of `seen[i]` is the run's first result, whichever call made it.
"""

from __future__ import annotations

import json
from collections.abc import AsyncIterator, Awaitable, Callable, Iterator, Sequence
from dataclasses import dataclass
from typing import Any

from langchain_core.callbacks import AsyncCallbackManagerForLLMRun, CallbackManagerForLLMRun
from langchain_core.language_models import BaseChatModel
from langchain_core.messages import (
    AIMessage,
    AIMessageChunk,
    BaseMessage,
    SystemMessage,
    ToolMessage,
)
from langchain_core.outputs import ChatGeneration, ChatGenerationChunk, ChatResult
from pydantic import PrivateAttr


@dataclass(frozen=True, slots=True)
class Reply:
    """One model call's answer: text pieces, then tool calls `(name, args)`, then an error.

    `hook`, when set, is awaited before the reply streams - a test's way to
    hold a run mid-flight or change the world between two model calls.
    """

    pieces: Sequence[str] = ()
    calls: Sequence[tuple[str, dict[str, Any]]] = ()
    error: Exception | None = None
    hook: Callable[[], Awaitable[None]] | None = None


#: The title every scripted answer carries - the server draws it as the screen's heading.
SAID_TITLE = "답"


def said(text: str) -> dict[str, Any]:
    """A `show_screen` call of one sentence: a greeting, or a report's hand-off."""
    element = {"id": "t", "type": "Text", "props": json.dumps({"text": text})}
    return {"title": SAID_TITLE, "root": "t", "elements": [element]}


#: The models built since the last test ended - the failure report prints their transcripts.
_BUILT: list[ScriptedModel] = []


def take_transcripts() -> str:
    """The transcripts of the models built since the last call, each under a header."""
    built = [model for model in _BUILT if model.seen]
    _BUILT.clear()
    return "\n".join(
        f"model {index} ({len(model.seen)} calls):\n{model.transcript()}"
        for index, model in enumerate(built)
    )


class ScriptedModel(BaseChatModel):
    """Plays one `Reply` per call and records what each call was sent and offered."""

    replies: list[Reply]
    _seen: list[list[BaseMessage]] = PrivateAttr(default_factory=list)
    _offers: list[list[str]] = PrivateAttr(default_factory=list)
    _calls: list[tuple[list[str], Reply | None]] = PrivateAttr(default_factory=list)
    _bound: bool = PrivateAttr(default=False)

    @property
    def _llm_type(self) -> str:
        return "scripted"

    @property
    def seen(self) -> list[list[BaseMessage]]:
        """The messages each call was sent, oldest call first."""
        return self._seen

    @property
    def offered(self) -> list[str]:
        """The tool names the last call was offered."""
        return self._offers[-1]

    @property
    def offers(self) -> list[list[str]]:
        """The tool names each call was offered, oldest call first."""
        return self._offers

    def model_post_init(self, context: Any, /) -> None:
        """Registers the model for the failure report of the test that built it."""
        super().model_post_init(context)
        _BUILT.append(self)

    def transcript(self) -> str:
        """One line per call: index, role, offers, its reply's text and calls, what it answered.

        The calls made after the script ran out fold into one line past the
        first. Measured: a transcript that listed each of them was read as the
        model trying again, and the script was given eight more of the same
        call instead of the one reply that ends the run.
        """
        shared = _shared_head([_system(messages) for messages in self._seen])
        calls = list(enumerate(zip(self._seen, self._calls, strict=True)))
        spent = [index for index, (_, (_, reply)) in calls if reply is None][1:]
        lines = [
            _call_line(index, messages, offered, reply, shared)
            for index, (messages, (offered, reply)) in calls
            if index not in spent
        ]
        if spent:
            lines.append(
                f"#{spent[0]}-#{spent[-1]} the same, {len(spent)} more calls: the run kept asking"
                " because no reply had ended it. End the script with the reply that ends the run"
                " - the role's answer tool where one is offered, text where it answers in text."
            )
        return "\n".join(lines)

    def bind_tools(self, tools: Sequence[Any], **kwargs: Any) -> ScriptedModel:
        """Record the tool names the agent offered this call; the script answers regardless."""
        self._offers.append([getattr(tool, "name", None) or tool["name"] for tool in tools])
        self._bound = True
        return self

    def _generate(
        self,
        messages: list[BaseMessage],
        stop: list[str] | None = None,
        run_manager: CallbackManagerForLLMRun | None = None,
        **kwargs: Any,
    ) -> ChatResult:
        return _result(self._next(messages))

    async def _agenerate(
        self,
        messages: list[BaseMessage],
        stop: list[str] | None = None,
        run_manager: AsyncCallbackManagerForLLMRun | None = None,
        **kwargs: Any,
    ) -> ChatResult:
        reply = self._next(messages)
        if reply.hook is not None:
            await reply.hook()
        return _result(reply)

    def _stream(
        self,
        messages: list[BaseMessage],
        stop: list[str] | None = None,
        run_manager: CallbackManagerForLLMRun | None = None,
        **kwargs: Any,
    ) -> Iterator[ChatGenerationChunk]:
        yield from _chunks(self._next(messages))

    async def _astream(
        self,
        messages: list[BaseMessage],
        stop: list[str] | None = None,
        run_manager: AsyncCallbackManagerForLLMRun | None = None,
        **kwargs: Any,
    ) -> AsyncIterator[ChatGenerationChunk]:
        reply = self._next(messages)
        if reply.hook is not None:
            await reply.hook()
        for chunk in _chunks(reply):
            if run_manager is not None and isinstance(chunk.message.content, str):
                await run_manager.on_llm_new_token(chunk.message.content, chunk=chunk)
            yield chunk

    def _next(self, messages: list[BaseMessage]) -> Reply:
        self._seen.append(list(messages))
        reply = self.replies.pop(0) if self.replies else None
        if not self._bound:
            # An agent left with no tool binds nothing before it calls. Its call is
            # recorded as offered none, so `offers[i]` stays call `i` and the line
            # does not show the tools of whichever agent called before it.
            self._offers.append([])
        self._bound = False
        self._calls.append((list(self._offers[-1]), reply))
        return reply or Reply()


def _system(messages: list[BaseMessage]) -> str:
    return next((m.text for m in messages if isinstance(m, SystemMessage)), "").strip()


def _shared_head(systems: list[str]) -> int:
    """How many leading lines every distinct system prompt of the run shares."""
    distinct = [s.splitlines() for s in dict.fromkeys(s for s in systems if s)]
    if len(distinct) < 2:
        return 0
    shared = 0
    for lines in zip(*distinct, strict=False):
        if len(set(lines)) > 1:
            break
        shared += 1
    return shared


def _call_line(
    index: int, messages: list[BaseMessage], offered: list[str], reply: Reply | None, shared: int
) -> str:
    lines = _system(messages).splitlines()
    own = [line for line in lines[shared:] if line.strip()]
    role = (own or lines or ["(no system prompt)"])[0].strip()[:80]
    if reply is None:
        used = "(script exhausted: no reply left, so the call got an empty answer)"
    else:
        said = "".join(reply.pieces)
        parts = [f"says {_short(said)!r}"] if said else []
        used = ", ".join(parts + [name for name, _ in reply.calls]) or "(no text, no tool call)"
        if reply.error is not None:
            used += f" then raises {type(reply.error).__name__}"
    line = f"#{index} role={role!r} offers=[{', '.join(offered)}] -> {used}"
    answered = [m for m in _since_last_answer(messages) if isinstance(m, ToolMessage)]
    results = [m for m in answered if m.status != "error"]
    refusals = [m for m in answered if m.status == "error"]
    if results:
        line += " | answering results: " + ", ".join(_result_label(m) for m in results)
    if refusals:
        line += " | answering refusal: " + " / ".join(" ".join(m.text.split()) for m in refusals)
    return line


def _result_label(message: ToolMessage) -> str:
    """A tool result as `name status [code] [ref] [{result keys}]`.

    A body that is no envelope reads as its name. Measured: two hand-offs that
    both read `task ok` were taken for each other, and a result's keys were
    guessed one failing run at a time.
    """
    name = message.name or "(unnamed tool)"
    try:
        body = json.loads(message.text)
    except ValueError:
        return name
    if not isinstance(body, dict) or "status" not in body:
        return name
    error = body.get("error")
    code = f" {error['code']}" if isinstance(error, dict) and "code" in error else ""
    ref = f" {body['ref']}" if isinstance(body.get("ref"), str) else ""
    return f"{name} {body['status']}{code}{ref}{_shape(body.get('result'))}"


#: How much of a text, and how many keys of a result, one transcript line carries.
_SHORT_TEXT = 40
_SHORT_KEYS = 6


def _short(text: str) -> str:
    flat = " ".join(text.split())
    return flat if len(flat) <= _SHORT_TEXT else flat[:_SHORT_TEXT] + "…"


def _shape(result: Any) -> str:
    """A result's keys, each with its value in short: a text's head, a container's size."""
    if not isinstance(result, dict) or not result:
        return ""
    shown = [f"{key}: {_value(value)}" for key, value in list(result.items())[:_SHORT_KEYS]]
    if len(result) > _SHORT_KEYS:
        shown.append(f"+{len(result) - _SHORT_KEYS} more")
    return " {" + ", ".join(shown) + "}"


def _value(value: Any) -> str:
    if isinstance(value, str):
        return repr(_short(value))
    if isinstance(value, list):
        return f"[{len(value)} item{'' if len(value) == 1 else 's'}]"
    if isinstance(value, dict):
        return f"{{{len(value)} key{'' if len(value) == 1 else 's'}}}"
    return json.dumps(value)


def _since_last_answer(messages: list[BaseMessage]) -> list[BaseMessage]:
    """The messages after the last model answer - the tool results this call is the reply to."""
    last = max((i for i, m in enumerate(messages) if isinstance(m, AIMessage)), default=-1)
    return messages[last + 1 :]


def _result(reply: Reply) -> ChatResult:
    if reply.error is not None:
        raise reply.error
    message = AIMessage(content="".join(reply.pieces), tool_calls=_tool_calls(reply))
    return ChatResult(generations=[ChatGeneration(message=message)])


def _tool_calls(reply: Reply) -> list[dict[str, Any]]:
    return [
        {"name": name, "args": args, "id": f"call-{index}", "type": "tool_call"}
        for index, (name, args) in enumerate(reply.calls)
    ]


def _chunks(reply: Reply) -> Iterator[ChatGenerationChunk]:
    # A reply with nothing to say still streams one empty chunk: a stream with
    # no chunk at all is an error in LangChain, not an empty answer.
    for piece in reply.pieces or ([] if reply.calls or reply.error else [""]):
        yield ChatGenerationChunk(message=AIMessageChunk(content=piece))
    if reply.calls:
        yield ChatGenerationChunk(
            message=AIMessageChunk(
                content="",
                tool_call_chunks=[
                    {
                        "name": name,
                        "args": json.dumps(args, ensure_ascii=False),
                        "id": f"call-{index}",
                        "index": index,
                        "type": "tool_call_chunk",
                    }
                    for index, (name, args) in enumerate(reply.calls)
                ],
            )
        )
    if reply.error is not None:
        raise reply.error
