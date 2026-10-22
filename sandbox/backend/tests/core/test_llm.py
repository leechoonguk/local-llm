"""LLM models: one LangChain chat model per row version, per wire format, and the refusals."""

from __future__ import annotations

from typing import Any

import httpx2
import pytest
from anthropic import APIConnectionError, BadRequestError
from langchain_anthropic import ChatAnthropic
from langchain_core.exceptions import ModelRateLimitError
from langchain_google_genai import ChatGoogleGenerativeAI
from langchain_google_genai._common import GoogleGenerativeAIError
from langchain_openai import ChatOpenAI
from pydantic import SecretStr

from app.core.llm import ClaudeChat, LlmConnection, LlmModels, is_provider_failure


# platform.claude.com's own 400 bodies for the two refused settings.
FORCED_CHOICE_REFUSAL = 'tool_choice: type "tool" and "any" are not supported for this model.'
DISABLED_THINKING_REFUSAL = (
    'To turn thinking off on this model, send "thinking": {"type": "between_tools"} '
    'instead of {"type": "disabled"}.'
)


def _connection(**overrides: Any) -> LlmConnection:
    """A connection to a model nobody serves; nothing here sends a request."""
    fields: dict[str, Any] = {
        "llm_id": "llm-1",
        "version": 1,
        "provider": "OPENAI_COMPATIBLE",
        "base_url": "http://127.0.0.1:9/v1",
        "model": "m",
        "api_token": None,
        "timeout_ms": 1500,
        "enable_thinking": None,
        "reasoning_effort": None,
        "max_output_tokens": None,
    }
    return LlmConnection(**(fields | overrides))


def test_an_openai_compatible_row_sends_the_thinking_switch_only_when_set() -> None:
    """`DEFAULT` sends no chat-template field: a hosted OpenAI refuses the key.

    Chat completions, not the Responses API - oMLX and vLLM serve only the
    first - and a keyless server is sent a placeholder bearer, since the SDK
    will not start without one.
    """
    default = LlmModels().model(_connection())
    off = LlmModels().model(_connection(enable_thinking=False, api_token="t"))

    assert isinstance(default, ChatOpenAI) and isinstance(off, ChatOpenAI)
    assert default.extra_body is None
    assert off.extra_body == {"chat_template_kwargs": {"enable_thinking": False}}
    assert (default.use_responses_api, default.request_timeout) == (False, 1.5)
    assert isinstance(default.openai_api_key, SecretStr)
    assert default.openai_api_key.get_secret_value() == "unused"


def test_a_gemini_row_maps_the_switch_to_a_thinking_budget() -> None:
    """Off is a zero budget, on lets the model decide (-1), `DEFAULT` leaves the model's own."""
    budgets = [
        LlmModels().model(_connection(provider="GEMINI", api_token="k", enable_thinking=switch))
        for switch in (None, True, False)
    ]

    assert all(isinstance(model, ChatGoogleGenerativeAI) for model in budgets)
    assert [model.thinking_budget for model in budgets] == [None, -1, 0]  # type: ignore[attr-defined]


def test_an_anthropic_row_maps_the_switch_to_adaptive_or_disabled_thinking() -> None:
    """`DEFAULT` sends no thinking field, on lets Claude size it, off disables it.

    The row's key is the Console key and its base URL the endpoint - the
    timeout and retry policy are the other providers' own.
    """
    models = [
        LlmModels().model(
            _connection(
                provider="ANTHROPIC",
                base_url="https://api.anthropic.com",
                model="claude-sonnet-4-6",
                api_token="k",
                enable_thinking=switch,
            )
        )
        for switch in (None, True, False)
    ]

    assert all(isinstance(model, ChatAnthropic) for model in models)
    assert [model.thinking for model in models] == [  # type: ignore[attr-defined]
        None,
        {"type": "adaptive"},
        {"type": "disabled"},
    ]
    first = models[0]
    assert isinstance(first, ChatAnthropic)
    assert first.anthropic_api_key.get_secret_value() == "k"
    assert (first.anthropic_api_url, first.default_request_timeout, first.max_retries) == (
        "https://api.anthropic.com",
        1.5,
        1,
    )


def test_an_anthropic_row_off_on_sonnet_5_5_turns_thinking_off_with_between_tools() -> None:
    """Sonnet 5.5 refuses `disabled` (LangChain refuses it before sending): off is `between_tools`.

    Measured before: the OFF switch - the create form's default - raised
    `ValueError` on the first chat turn, a 500 rather than any answer.
    """
    model = LlmModels().model(
        _connection(
            provider="ANTHROPIC", model="claude-sonnet-5-5", api_token="k", enable_thinking=False
        )
    )

    assert isinstance(model, ClaudeChat)
    assert model.thinking == {"type": "between_tools"}
    assert model._get_request_payload([("user", "hi")])["thinking"] == {"type": "between_tools"}


def test_models_reuse_a_model_until_the_row_is_edited() -> None:
    """An edit in the admin screen reaches the next call; an unchanged row reuses its model.

    A model per turn would open a connection pool per message; a model kept
    past an edit would keep calling the old endpoint until a restart.
    """
    models = LlmModels()

    first = models.model(_connection(version=1))
    again = models.model(_connection(version=1))
    edited = models.model(_connection(version=2, model="other"))

    assert again is first
    assert edited is not first
    assert isinstance(edited, ChatOpenAI) and edited.model_name == "other"


def test_a_provider_failure_is_the_unreachable_refusal_and_nothing_else_is() -> None:
    """The chat maps only a provider's own failure to `service_unavailable`; a bug stays a bug."""
    assert is_provider_failure(GoogleGenerativeAIError("quota"))
    assert is_provider_failure(ModelRateLimitError("429"))
    assert is_provider_failure(APIConnectionError(request=httpx2.Request("POST", "https://x")))
    assert not is_provider_failure(RuntimeError("a bug"))


def _refusal(message: str) -> BadRequestError:
    request = httpx2.Request("POST", "https://api.anthropic.com/v1/messages")
    return BadRequestError(message, response=httpx2.Response(400, request=request), body=None)


def _claude(
    monkeypatch: pytest.MonkeyPatch, refusals: dict[str, str]
) -> tuple[ClaudeChat, list[dict]]:
    """A Claude model whose wire refuses each setting in `refusals` with its 400 body.

    The wire is `ChatAnthropic`'s own `_create`/`_acreate`, so what is recorded
    is exactly what would have been sent.
    """
    sent: list[dict] = []

    def wire(_: ChatAnthropic, payload: dict) -> dict:
        sent.append(payload)
        choice = payload.get("tool_choice", {}).get("type")
        if "tool_choice" in refusals and choice in ("any", "tool"):
            raise _refusal(refusals["tool_choice"])
        if "thinking" in refusals and payload.get("thinking") == {"type": "disabled"}:
            raise _refusal(refusals["thinking"])
        return payload

    async def awire(model: ChatAnthropic, payload: dict) -> dict:
        return wire(model, payload)

    monkeypatch.setattr(ChatAnthropic, "_create", wire)
    monkeypatch.setattr(ChatAnthropic, "_acreate", awire)
    # A model LangChain does not know, so the refusal is the server's alone.
    model = LlmModels().model(
        _connection(provider="ANTHROPIC", model="claude-next", api_token="k", enable_thinking=False)
    )
    assert isinstance(model, ClaudeChat)
    return model, sent


async def test_a_claude_refusing_forced_choice_and_disabled_thinking_is_sent_what_it_takes(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """A Claude refusing forced `tool_choice` and `disabled` thinking: each once, then never sent.

    The refused request goes out again at once with `auto` / `between_tools`,
    and every later request carries them from the start - one refusal per
    model, not one per call. The sync path learns the same way.
    """
    model, sent = _claude(
        monkeypatch, {"tool_choice": FORCED_CHOICE_REFUSAL, "thinking": DISABLED_THINKING_REFUSAL}
    )
    payload = {
        "model": "claude-sonnet-5-5",
        "tool_choice": {"type": "any"},
        "thinking": {"type": "disabled"},
    }

    answered = await model._acreate(payload)
    again = await model._acreate(payload)
    named = model._create({**payload, "tool_choice": {"type": "tool", "name": "show_screen"}})

    taken = {
        "model": "claude-sonnet-5-5",
        "tool_choice": {"type": "auto"},
        "thinking": {"type": "between_tools"},
    }
    assert answered == again == named == taken
    assert len(sent) == 5  # two refusals, then the three requests as taken
    assert [p["tool_choice"]["type"] for p in sent] == ["any", "auto", "auto", "auto", "auto"]


async def test_a_claude_taking_both_settings_keeps_them_and_another_refusal_stays_an_error(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """An older Claude keeps its forced call and `disabled` thinking; any other 400 is raised."""
    model, sent = _claude(monkeypatch, {})
    payload = {"tool_choice": {"type": "any"}, "thinking": {"type": "disabled"}}

    assert model._create(payload) == payload

    refusing, refused = _claude(monkeypatch, {"tool_choice": "messages: roles must alternate"})
    with pytest.raises(BadRequestError):
        refusing._create(payload)
    with pytest.raises(BadRequestError):
        await refusing._acreate(payload)
    assert sent == [payload]
    assert refused == [payload, payload]  # raised as sent, never sent again


STALE_THINKING = (
    "messages.1.content.0: Invalid `signature` in `thinking` block. The block is bound to a "
    "different conversation. Remove the block, or set "
    '`thinking.block_binding.prefix_mismatch_behavior` to "drop_block".'
)


async def test_a_stale_thinking_block_is_dropped_from_the_refused_message_on_and_sent_once_more(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Refused for a replayed thinking block, sent again without the thinking from there on.

    The messages before the one the refusal names keep theirs; a second refusal
    of the same kind is raised - the repair is sent once, never looped.
    Measured on conversation 9ca9c4a4 before: one such refusal ended the turn,
    and every later turn of the conversation with it.
    """
    sent: list[dict] = []

    def wire(_: ChatAnthropic, payload: dict) -> dict:
        sent.append(payload)
        later = [m["content"] for m in payload["messages"][1:] if isinstance(m["content"], list)]
        if any(block.get("type") == "thinking" for blocks in later for block in blocks):
            raise _refusal(STALE_THINKING)
        return payload

    async def awire(model: ChatAnthropic, payload: dict) -> dict:
        return wire(model, payload)

    monkeypatch.setattr(ChatAnthropic, "_create", wire)
    monkeypatch.setattr(ChatAnthropic, "_acreate", awire)
    model = LlmModels().model(_connection(provider="ANTHROPIC", model="claude-next", api_token="k"))
    assert isinstance(model, ClaudeChat)
    thought = {"type": "thinking", "thinking": "…", "signature": "s"}
    call = {"type": "tool_use", "id": "t", "name": "echo", "input": {}}
    payload = {
        "messages": [
            {"role": "assistant", "content": [thought, call]},
            {"role": "user", "content": [{"type": "tool_result", "tool_use_id": "t"}]},
            {"role": "assistant", "content": [thought, call]},
            {"role": "user", "content": "다음 질문"},
        ]
    }

    taken = await model._acreate(payload)

    assert taken["messages"][0] == payload["messages"][0], "before the stale block, as sent"
    assert taken["messages"][2]["content"] == [call]
    assert taken["messages"][3] == payload["messages"][3], "a message of words is kept whole"
    assert len(sent) == 2

    def always(_: ChatAnthropic, payload: dict) -> dict:
        sent.append(payload)
        raise _refusal(STALE_THINKING)

    monkeypatch.setattr(ChatAnthropic, "_create", always)
    with pytest.raises(BadRequestError):
        model._create(payload)
    assert len(sent) == 4, "the repaired request is sent once; its refusal is raised"

    alone = {"role": "assistant", "content": [thought]}
    thinking_only = {"messages": [payload["messages"][0], alone]}
    with pytest.raises(BadRequestError):
        model._create(thinking_only)
    assert len(sent) == 5, "a message that would be left empty is not sent again"


def test_reasoning_effort_and_output_cap_reach_each_wire_format_as_its_own_field() -> None:
    """One effort, three spellings; Gemini's OFF stays a zero budget whatever the effort says."""
    claude = LlmModels().model(
        _connection(
            provider="ANTHROPIC",
            model="claude-sonnet-5-5",
            api_token="k",
            reasoning_effort="medium",
            max_output_tokens=16_000,
        )
    )
    sent = claude._get_request_payload([("user", "hi")])  # type: ignore[attr-defined]
    assert (sent["output_config"], sent["max_tokens"]) == ({"effort": "medium"}, 16_000)
    # No cap on the row: the model's own limit is sent, never none - measured on
    # QA, a row with no cap failed every call before it left.
    uncapped = LlmModels().model(
        _connection(provider="ANTHROPIC", model="claude-sonnet-5-5", api_token="k")
    )
    sent = uncapped._get_request_payload([("user", "hi")])  # type: ignore[attr-defined]
    assert isinstance(sent["max_tokens"], int) and sent["max_tokens"] > 0

    thinking, off = (
        LlmModels().model(
            _connection(
                llm_id=llm_id,
                provider="GEMINI",
                api_token="k",
                enable_thinking=switch,
                reasoning_effort="low",
                max_output_tokens=8_000,
            )
        )
        for llm_id, switch in (("g1", True), ("g2", False))
    )
    assert isinstance(thinking, ChatGoogleGenerativeAI) and isinstance(off, ChatGoogleGenerativeAI)
    assert (thinking.reasoning_effort, thinking.thinking_budget) == ("low", None)
    assert (off.reasoning_effort, off.thinking_budget) == (None, 0)
    assert thinking.max_output_tokens == 8_000

    compatible = LlmModels().model(_connection(reasoning_effort="high", max_output_tokens=4_096))
    assert isinstance(compatible, ChatOpenAI)
    assert (compatible.reasoning_effort, compatible.max_tokens) == ("high", 4_096)
