# ============================================================
# Imports
# ============================================================

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Any, Literal

from anthropic import APIError as AnthropicError
from anthropic import BadRequestError as AnthropicBadRequest
from langchain_anthropic import ChatAnthropic
from langchain_core.exceptions import ModelError
from langchain_core.language_models import BaseChatModel
from langchain_google_genai import ChatGoogleGenerativeAI
from langchain_google_genai._common import GoogleGenerativeAIError
from langchain_openai import ChatOpenAI
from openai import OpenAIError
from pydantic import PrivateAttr, SecretStr, model_validator


# ============================================================
# Constants
# ============================================================

# The SDK retries a failed call on its own before our code sees it. One retry
# covers a dropped connection; more would stack on top of a timeout sized for a
# cold model load (`llm.timeout_ms`) and leave the reader staring at nothing.
LLM_MAX_RETRIES = 1

# What a provider's own failure is, per wire format - the one thing the agent
# layer may not know by name, since it would mean importing the SDK there.
# `ModelError` is LangChain's own family (rate limit, auth, timeout); the
# Anthropic SDK's `APIError` is what its connection and status failures are.
PROVIDER_FAILURES: tuple[type[Exception], ...] = (
    ModelError,
    GoogleGenerativeAIError,
    OpenAIError,
    AnthropicError,
)

# Gemini's thinking budget per switch: none spent, or as much as the model
# decides (`-1`). Measured on gemini-2.5-flash, one tool call: 54 thought
# tokens and 1.4s with the model's default, which is what `DEFAULT` sends.
GEMINI_THINKING_BUDGET = {True: -1, False: 0}

# Claude's thinking per switch: adaptive lets the model size it (Claude 4.6
# and later), disabled spends none. Claude Sonnet 5.5 refuses `disabled` and
# turns up-front thinking off with `between_tools` instead (`ClaudeChat`).
ANTHROPIC_THINKING = {True: {"type": "adaptive"}, False: {"type": "disabled"}}

# What `ClaudeChat` sends in place of a setting the model refused, keyed by
# the setting. The refusals are platform.claude.com's own 400 bodies: Claude
# Opus 5.5, Sonnet 5.5, Fable 5.1 and Mythos 5.1 answer a forced
# `tool_choice` with `tool_choice: type "tool" and "any" are not supported for
# this model.` (tool-use/define-tools), and Sonnet 5.5 answers `disabled`
# thinking with `To turn thinking off on this model, send "thinking":
# {"type": "between_tools"} ...` (models/sonnet-5-5/migration-guide).
CLAUDE_FORCED_CHOICES = frozenset({"any", "tool"})
CLAUDE_UNFORCED_CHOICE = {"type": "auto"}
CLAUDE_THINKING_OFF = {"type": "between_tools"}

# A replayed thinking block is accepted only while the `system`, the `tools`
# and every message before it are as they were when it was made (Sonnet 5.5,
# Opus 5.5, Fable 5.1 - api/errors "Thinking block no longer matches the
# conversation"). The harness keeps that prefix fixed; what it cannot - a
# summary folding old messages - is answered with this 400, naming the first
# stale block, and the documented repair is the request again with the
# thinking blocks dropped from that message on.
CLAUDE_STALE_THINKING = re.compile(
    r"messages\.(\d+)\.content\.\d+: Invalid `signature` in `thinking` block"
)
CLAUDE_THINKING_BLOCKS = frozenset({"thinking", "redacted_thinking"})

type LlmProviderKind = Literal["GEMINI", "OPENAI_COMPATIBLE", "ANTHROPIC"]

# How hard a model reasons, in the one vocabulary all three clients take
# (`reasoning_effort`): Claude's `output_config.effort`, Gemini's
# `thinking_level`, an OpenAI-compatible server's `reasoning_effort`. Claude
# Sonnet 5.5 takes `between_tools` - thinking OFF - only up to `high`, which is
# why the scale stops there.
type ReasoningEffort = Literal["low", "medium", "high"]


# ============================================================
# Classes
# ============================================================


@dataclass(frozen=True, slots=True)
class LlmConnection:
    """Everything a chat model is built from, in no table's shape.

    `core` knows no domain, so the `llm` row is mapped to this by the agent
    layer. `version` is the row's revision: a model built from an older one is
    replaced, which is how an operator's edit reaches the next call without a
    restart. `enable_thinking` None sends no switch at all, as `reasoning_effort`
    and `max_output_tokens` None send none of theirs: the model's own default.
    """

    llm_id: str
    version: int
    provider: LlmProviderKind
    base_url: str
    model: str
    api_token: str | None
    timeout_ms: int
    enable_thinking: bool | None
    reasoning_effort: ReasoningEffort | None
    max_output_tokens: int | None


class ClaudeChat(ChatAnthropic):
    """`ChatAnthropic` that learns which of two settings its model refuses, and stops sending them.

    The harness forces a tool call (`tool_choice="any"`, and LangChain forces
    one under a `ToolStrategy` on its own), and the `OFF` switch sends
    `disabled` thinking. Older Claude models take both; the current ones
    answer each with a documented 400. The Models API names neither refusal
    (its `capabilities` have no tool-choice field), and a model's id is not
    to be read for its line, so the refusal itself is the signal: the first
    request carrying the setting is refused once, the instance remembers, and
    the same request is sent again with `auto` (the harness's reminder then
    holds a reply of words, as for a provider that ignores the choice) or with
    `between_tools`. One instance lives per row version (`LlmModels`), so a
    model is refused once per edit, not once per call. A model refusing both
    settings answers them one at a time, so a request is sent again for as
    long as each refusal is a new one - at most twice, since each is learned
    once.

    A replayed thinking block whose earlier history changed is refused too
    (`CLAUDE_STALE_THINKING`); that request is sent once more with the thinking
    blocks dropped from the message the refusal names on. Nothing is learned:
    the next request carries its own history, and the harness keeps that
    history's prefix fixed, so the repair is for what it cannot keep.

    LangChain refuses `disabled` thinking itself, before any request, for the
    models it knows refuse it (a `ValueError` naming the model - Sonnet 5.5,
    Fable 5), so for those the instance sends `between_tools` from the start
    (`_thinking_off_taken`): the server never sees the request to refuse it.
    """

    _refuses_forced_choice: bool = PrivateAttr(default=False)
    _refuses_disabled_thinking: bool = PrivateAttr(default=False)

    @model_validator(mode="after")
    def _thinking_off_taken(self) -> ClaudeChat:
        """`between_tools` in place of `disabled` where LangChain's own check refuses `disabled`."""
        if self.thinking != ANTHROPIC_THINKING[False]:
            return self
        try:
            self._assert_valid_model_configuration({})
        except ValueError:
            self.thinking = CLAUDE_THINKING_OFF
        return self

    def _create(self, payload: dict) -> Any:
        sent = payload
        while True:
            try:
                return super()._create(self._accepted(sent))
            except AnthropicBadRequest as exc:
                again = self._again(exc, payload, sent)
                if again is None:
                    raise
                sent = again

    async def _acreate(self, payload: dict) -> Any:
        sent = payload
        while True:
            try:
                return await super()._acreate(self._accepted(sent))
            except AnthropicBadRequest as exc:
                again = self._again(exc, payload, sent)
                if again is None:
                    raise
                sent = again

    def _again(self, exc: AnthropicBadRequest, payload: dict, sent: dict) -> dict | None:
        """What to send after `exc` refused `sent` - a learned setting, or a stale block dropped.

        None - `exc` is raised - when it is neither, or when `sent` was already
        the repaired `payload`: a repair is sent once, never looped.
        """
        if self._learned(exc, sent):
            return sent
        return None if sent is not payload else _without_stale_thinking(exc, payload)

    def _accepted(self, payload: dict) -> dict:
        """The payload without the settings this model is known to refuse."""
        choice = payload.get("tool_choice")
        forced = isinstance(choice, dict) and choice.get("type") in CLAUDE_FORCED_CHOICES
        if self._refuses_forced_choice and forced:
            payload = {**payload, "tool_choice": CLAUDE_UNFORCED_CHOICE}
        if self._refuses_disabled_thinking and payload.get("thinking") == ANTHROPIC_THINKING[False]:
            payload = {**payload, "thinking": CLAUDE_THINKING_OFF}
        return payload

    def _learned(self, exc: AnthropicBadRequest, payload: dict) -> bool:
        """Whether `exc` refuses a setting `payload` sent that was not yet known to be refused."""
        said = exc.message
        choice = payload.get("tool_choice")
        if (
            not self._refuses_forced_choice
            and isinstance(choice, dict)
            and choice.get("type") in CLAUDE_FORCED_CHOICES
            and "tool_choice" in said
            and "not supported" in said
        ):
            self._refuses_forced_choice = True
            return True
        if (
            not self._refuses_disabled_thinking
            and payload.get("thinking") == ANTHROPIC_THINKING[False]
            and CLAUDE_THINKING_OFF["type"] in said
        ):
            self._refuses_disabled_thinking = True
            return True
        return False


class LlmModels:
    """One LangChain chat model per `llm` row, rebuilt when the row's revision moves.

    A model per turn would open a connection pool per message; one per row is
    reused across turns and across agents (the chat and the report runner speak
    to the same row). The row's `version` is the cache key's second half, so an
    edit made in the admin screen is what the very next call uses.
    """

    def __init__(self) -> None:
        self._models: dict[str, tuple[int, BaseChatModel]] = {}

    def model(self, connection: LlmConnection) -> BaseChatModel:
        """The chat model for this connection, built on first use or after an edit."""
        cached = self._models.get(connection.llm_id)
        if cached is not None and cached[0] == connection.version:
            return cached[1]
        model = _chat_model(connection)
        self._models[connection.llm_id] = (connection.version, model)
        return model


# ============================================================
# Functions
# ============================================================


def _chat_model(connection: LlmConnection) -> BaseChatModel:
    """A LangChain chat model for one connection, in the wire format its row names."""
    timeout = connection.timeout_ms / 1000
    if connection.provider == "GEMINI":
        # Gemini takes a thinking budget or a thinking level, not both: an
        # effort is the level of a model that thinks, and OFF is a zero budget
        # whatever the effort says.
        effort = None if connection.enable_thinking is False else connection.reasoning_effort
        thinking = (
            None
            if connection.enable_thinking is None or effort is not None
            else GEMINI_THINKING_BUDGET[connection.enable_thinking]
        )
        return ChatGoogleGenerativeAI(
            model=connection.model,
            api_key=None if connection.api_token is None else SecretStr(connection.api_token),
            base_url=connection.base_url,
            timeout=timeout,
            max_retries=LLM_MAX_RETRIES,
            thinking_budget=thinking,
            reasoning_effort=effort,
            max_output_tokens=connection.max_output_tokens,
        )
    if connection.provider == "ANTHROPIC":
        claude = ClaudeChat(
            model_name=connection.model,
            stop=None,
            api_key=SecretStr(connection.api_token or ""),
            base_url=connection.base_url,
            timeout=timeout,
            max_retries=LLM_MAX_RETRIES,
            thinking=(
                None
                if connection.enable_thinking is None
                else ANTHROPIC_THINKING[connection.enable_thinking]
            ),
            # `effort` is `reasoning_effort` by its name in LangChain's signature.
            effort=connection.reasoning_effort,
        )
        # The cap only when the row sets one: the API requires `max_tokens`,
        # and LangChain fills it from the model's profile only while unset -
        # passed as None it replaced the default and every request failed
        # before it left (`TypeError: Missing required arguments`).
        if connection.max_output_tokens is not None:
            claude.max_tokens = connection.max_output_tokens
        return claude
    # A chat-template switch, not an OpenAI field: the server renders it into
    # the prompt (Qwen, Gemma templates read `enable_thinking`), and a hosted
    # OpenAI refuses the key - so it is sent only when the row sets it.
    extra_body = (
        None
        if connection.enable_thinking is None
        else {"chat_template_kwargs": {"enable_thinking": connection.enable_thinking}}
    )
    return ChatOpenAI(
        model=connection.model,
        base_url=connection.base_url,
        # The SDK refuses to start without a key; a keyless server (oMLX with
        # auth off) ignores the bearer it is sent.
        api_key=SecretStr(connection.api_token or "unused"),
        timeout=timeout,
        max_retries=LLM_MAX_RETRIES,
        # Chat completions, not the Responses API: an OpenAI-compatible server
        # (oMLX, vLLM) serves the first and not the second.
        use_responses_api=False,
        # The closing usage chunk is what gives the LLM span its token counts.
        stream_usage=True,
        extra_body=extra_body,
        reasoning_effort=connection.reasoning_effort,
        # `max_tokens` by its name in LangChain's signature.
        max_completion_tokens=connection.max_output_tokens,
    )


def _without_stale_thinking(exc: AnthropicBadRequest, payload: dict) -> dict | None:
    """The payload with its thinking blocks dropped from the stale one's message on, else None.

    None when `exc` is no stale-thinking refusal, or when dropping would leave
    a message with no content - that request is refused as it was.
    """
    stale = CLAUDE_STALE_THINKING.search(exc.message)
    if stale is None:
        return None
    first = int(stale.group(1))
    messages = list(payload.get("messages") or [])
    for index in range(first, len(messages)):
        content = messages[index].get("content")
        if not isinstance(content, list):
            continue
        kept = [block for block in content if block.get("type") not in CLAUDE_THINKING_BLOCKS]
        if not kept:
            return None
        messages[index] = {**messages[index], "content": kept}
    return {**payload, "messages": messages}


def is_provider_failure(exc: BaseException) -> bool:
    """Whether `exc` is the provider's own failure - the chat's `service_unavailable` - or a bug."""
    return isinstance(exc, PROVIDER_FAILURES)
