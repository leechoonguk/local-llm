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

So when a scripted run fails, read `model.seen` first - the messages each call
was sent, refusals verbatim - and count the script against it before changing
the code under test.
"""

from __future__ import annotations

import json
from collections.abc import AsyncIterator, Awaitable, Callable, Iterator, Sequence
from dataclasses import dataclass
from typing import Any

from langchain_core.callbacks import AsyncCallbackManagerForLLMRun, CallbackManagerForLLMRun
from langchain_core.language_models import BaseChatModel
from langchain_core.messages import AIMessage, AIMessageChunk, BaseMessage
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


class ScriptedModel(BaseChatModel):
    """Plays one `Reply` per call and records what each call was sent and offered."""

    replies: list[Reply]
    _seen: list[list[BaseMessage]] = PrivateAttr(default_factory=list)
    _offers: list[list[str]] = PrivateAttr(default_factory=list)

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

    def bind_tools(self, tools: Sequence[Any], **kwargs: Any) -> ScriptedModel:
        """Record the tool names the agent offered this call; the script answers regardless."""
        self._offers.append([getattr(tool, "name", None) or tool["name"] for tool in tools])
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
        return self.replies.pop(0) if self.replies else Reply()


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
