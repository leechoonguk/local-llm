# ============================================================
# Imports
# ============================================================

from __future__ import annotations

from time import perf_counter
from typing import cast

from langchain_core.language_models import BaseChatModel

from app.core.exceptions import LlmUnavailableError
from app.core.llm import (
    LlmConnection,
    LlmModels,
    LlmProviderKind,
    ReasoningEffort,
    is_provider_failure,
)
from app.core.tracing import traced_llm
from app.models.llm import Llm
from app.schemas.llm import HOSTED_WIRE_FORMATS, LlmTestResponse


# ============================================================
# Constants
# ============================================================

#: `thinking_mode` as the transport's switch: `DEFAULT` sends none at all.
THINKING_SWITCH: dict[str, bool | None] = {"DEFAULT": None, "ON": True, "OFF": False}

#: `reasoning_effort` as the transport's effort: `DEFAULT` sends none at all.
REASONING_EFFORT: dict[str, ReasoningEffort | None] = {
    "DEFAULT": None,
    "LOW": "low",
    "MEDIUM": "medium",
    "HIGH": "high",
}


# ============================================================
# Functions
# ============================================================


def chat_model(models: LlmModels, llm: Llm) -> BaseChatModel:
    """The chat model for one `llm` row - the cached one, or a new one after the row was edited.

    A hosted row with no key is refused here, as `unconfigured`, rather than
    by the vendor's SDK: measured, `ChatAnthropic` and `ChatGoogleGenerativeAI`
    raise a `TypeError` / `ValidationError` for it, which is no provider
    failure and reached the caller as a 500.
    """
    if llm.provider in HOSTED_WIRE_FORMATS and llm.api_token is None:
        raise LlmUnavailableError(
            "unconfigured", f"{llm.code} is a {llm.provider} model with no API token"
        )
    return models.model(
        LlmConnection(
            llm_id=str(llm.id),
            version=llm.version,
            provider=cast(LlmProviderKind, llm.provider),
            base_url=llm.base_url,
            model=llm.model,
            api_token=llm.api_token,
            timeout_ms=llm.timeout_ms,
            enable_thinking=THINKING_SWITCH[llm.thinking_mode],
            reasoning_effort=REASONING_EFFORT[llm.reasoning_effort],
            max_output_tokens=llm.max_output_tokens,
        )
    )


async def ask_llm(models: LlmModels, llm: Llm, message: str) -> LlmTestResponse:
    """Ask the row's model one message, no tools: the admin screen's connection test.

    The call goes through the same model the agents use, traced under the row's
    `llm_id`, so it lands in the row's own call log.
    """
    model = chat_model(models, llm)
    started = perf_counter()
    try:
        with traced_llm(str(llm.id)):
            answer = await model.ainvoke(message)
    except Exception as exc:
        if not is_provider_failure(exc):
            raise
        raise LlmUnavailableError("unreachable", f"LLM call failed: {exc}") from exc
    return LlmTestResponse(text=answer.text, duration_ms=int((perf_counter() - started) * 1000))
