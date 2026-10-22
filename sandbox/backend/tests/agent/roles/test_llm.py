"""Agent llm mapping: the row becomes a chat model, and a test ask returns the model's text."""

from __future__ import annotations

from typing import Any
from uuid import uuid4

import pytest
from langchain_google_genai._common import GoogleGenerativeAIError

from app.agent.roles.llm import ask_llm, chat_model
from app.core.exceptions import LlmUnavailableError
from app.core.llm import LlmConnection
from app.models.llm import Llm
from tests.agent.scripted import Reply, ScriptedModel


class _Models:
    """Stands in for the lifespan's cache and records the connection it was asked for."""

    def __init__(self, model: ScriptedModel) -> None:
        self.chat = model
        self.connections: list[LlmConnection] = []

    def model(self, connection: LlmConnection) -> ScriptedModel:
        self.connections.append(connection)
        return self.chat


def _row(thinking_mode: str, api_token: str | None = "k") -> Llm:
    return Llm(
        id=uuid4(),
        version=3,
        code="gemini-2-5-flash",
        provider="GEMINI",
        base_url="https://generativelanguage.googleapis.com",
        model="gemini-2.5-flash",
        api_token=api_token,
        timeout_ms=1000,
        thinking_mode=thinking_mode,
        reasoning_effort="DEFAULT",
        max_output_tokens=None,
    )


def test_thinking_mode_maps_to_the_transport_switch() -> None:
    """`DEFAULT` must send nothing; the row's revision is the cache key's second half."""
    models = _Models(ScriptedModel(replies=[]))
    for mode in ("DEFAULT", "ON", "OFF"):
        chat_model(models, _row(mode))  # type: ignore[arg-type]

    assert [c.enable_thinking for c in models.connections] == [None, True, False]
    assert {(c.provider, c.version) for c in models.connections} == {("GEMINI", 3)}


def test_reasoning_effort_and_max_output_tokens_reach_the_connection() -> None:
    """`DEFAULT` sends no effort; a set one is the lowercase word, the cap passes straight."""
    models = _Models(ScriptedModel(replies=[]))
    for effort, cap in (("DEFAULT", None), ("LOW", 1), ("MEDIUM", 512), ("HIGH", 128_000)):
        row = _row("OFF")
        row.reasoning_effort, row.max_output_tokens = effort, cap
        chat_model(models, row)  # type: ignore[arg-type]

    assert [c.reasoning_effort for c in models.connections] == [None, "low", "medium", "high"]
    assert [c.max_output_tokens for c in models.connections] == [None, 1, 512, 128_000]


def test_a_hosted_row_without_a_token_is_unconfigured_before_any_model_is_built() -> None:
    """The vendor SDKs raise a TypeError/ValidationError for a missing key - a 500, measured."""
    models = _Models(ScriptedModel(replies=[]))
    with pytest.raises(LlmUnavailableError) as raised:
        chat_model(models, _row("OFF", api_token=None))  # type: ignore[arg-type]
    assert raised.value.reason == "unconfigured"
    assert models.connections == []


@pytest.mark.asyncio
async def test_ask_llm_answers_with_the_text_and_maps_a_provider_failure() -> None:
    """A test ask is one message; a provider refusal is the domain error the router maps."""
    answered: Any = _Models(ScriptedModel(replies=[Reply(["po", "ng"])]))
    answer = await ask_llm(answered, _row("OFF"), "ping")
    assert (answer.text, answer.duration_ms >= 0) == ("pong", True)
    assert answered.chat.seen[0][0].text == "ping"

    down: Any = _Models(ScriptedModel(replies=[Reply(error=GoogleGenerativeAIError("x"))]))
    with pytest.raises(LlmUnavailableError):
        await ask_llm(down, _row("OFF"), "ping")

    broken: Any = _Models(ScriptedModel(replies=[Reply(error=RuntimeError("a bug"))]))
    with pytest.raises(RuntimeError):
        await ask_llm(broken, _row("OFF"), "ping")
