# ============================================================
# Imports
# ============================================================

from __future__ import annotations

import re
from datetime import datetime
from typing import Literal
from uuid import UUID

from openinference.semconv.trace import SpanAttributes
from pydantic import BaseModel, ConfigDict, Field

from app.core.tracing import SpanStatus, TracedSpan
from app.core.widths import MESSAGE_LENGTH, ROW_CODE_LENGTH
from app.models.llm import Llm


# ============================================================
# Constants
# ============================================================

DESCRIPTION_MAX_LENGTH = 512
BASE_URL_MAX_LENGTH = 512
MODEL_MAX_LENGTH = 128
API_TOKEN_MAX_LENGTH = 2048

# An http(s) origin plus the API's path prefix: `http://127.0.0.1:9090/v1` for
# an OpenAI-compatible server (the SDK appends `/chat/completions`), the bare
# `https://generativelanguage.googleapis.com` for Gemini. http is allowed - oMLX
# serves on the host's loopback and a compose network is plain http.
BASE_URL_PATTERN = r"^https?://[^\s/?#]+(/[^\s?#]*)?$"

# A cold oMLX model load measured 50s before the first token; ten minutes is
# past any answer a reader waits for.
TIMEOUT_MS_MAX = 600_000

# The most tokens one answer may be capped to; past any model's output window.
MAX_OUTPUT_TOKENS_MAX = 128_000

#: `ck_llm_provider` - the wire formats `app/core/llm.py` speaks.
LlmWireFormat = Literal["OPENAI_COMPATIBLE", "GEMINI", "ANTHROPIC"]

#: The wire formats a vendor serves under one public model id. Such a row's code
#: is that id's slug, and the vendor refuses a call without the row's key - so
#: it is never switched on without one. An `OPENAI_COMPATIBLE` server (oMLX,
#: vLLM) may take no key, and the same model served twice needs two codes.
HOSTED_WIRE_FORMATS: frozenset[LlmWireFormat] = frozenset({"GEMINI", "ANTHROPIC"})

#: `ck_llm_thinking_mode` - `DEFAULT` sends no switch at all.
LlmThinkingMode = Literal["DEFAULT", "ON", "OFF"]

#: `ck_llm_reasoning_effort` - `DEFAULT` sends no effort at all.
LlmReasoningEffort = Literal["DEFAULT", "LOW", "MEDIUM", "HIGH"]


# ============================================================
# Classes
# ============================================================


class LlmBase(BaseModel):
    """The fields every direction shares. No `api_token`: a response never carries it."""

    model_config = ConfigDict(extra="forbid")

    code: str
    description: str | None = None
    provider: LlmWireFormat = "OPENAI_COMPATIBLE"
    base_url: str
    model: str
    timeout_ms: int = 180_000
    thinking_mode: LlmThinkingMode = "DEFAULT"
    reasoning_effort: LlmReasoningEffort = "DEFAULT"
    max_output_tokens: int | None = Field(default=None, ge=1, le=MAX_OUTPUT_TOKENS_MAX)
    active: bool = False

    @staticmethod
    def model_slug(model: str) -> str:
        """`model` as a code: lower case, every run of other characters one hyphen.

        `claude-sonnet-5-5` stays itself, `gemini-3.1-flash-lite` becomes
        `gemini-3-1-flash-lite`, `Qwen3.6-35B-A3B-5bit` `qwen3-6-35b-a3b-5bit`.
        """
        return re.sub(r"[^a-z0-9]+", "-", model.lower()).strip("-")

    @staticmethod
    def code_follows_model(code: str, provider: str, model: str) -> bool:
        """Whether `code` is the one the registration standard derives from the row's model.

        A hosted model's code is its id's slug - one row per model, and the
        version is always in the name. An `OPENAI_COMPATIBLE` row prefixes where
        it is served (`omlx-qwen3-6-35b-a3b-5bit`), because one model may be
        served by two servers.
        """
        slug = LlmBase.model_slug(model)
        if provider in HOSTED_WIRE_FORMATS:
            return code == slug
        return code.endswith(f"-{slug}") and len(code) > len(slug) + 1


class LlmCreateRequest(LlmBase):
    """A model an operator registers. Lengths mirror the columns."""

    code: str = Field(min_length=1, max_length=ROW_CODE_LENGTH, pattern=r"^[a-z0-9][a-z0-9-]*$")
    description: str | None = Field(default=None, max_length=DESCRIPTION_MAX_LENGTH)
    base_url: str = Field(max_length=BASE_URL_MAX_LENGTH, pattern=BASE_URL_PATTERN)
    model: str = Field(min_length=1, max_length=MODEL_MAX_LENGTH)
    timeout_ms: int = Field(default=180_000, gt=0, le=TIMEOUT_MS_MAX)
    api_token: str | None = Field(default=None, min_length=1, max_length=API_TOKEN_MAX_LENGTH)


class LlmCreateInternal(LlmBase):
    api_token: str | None = None
    created_by: str


class LlmReadResponse(LlmBase):
    model_config = ConfigDict(from_attributes=True, extra="forbid")

    #: Whether a token is stored. The token itself never leaves the server.
    api_token_set: bool = False

    id: UUID
    created_by: str | None = None
    updated_by: str | None = None
    created_at: datetime
    updated_at: datetime
    version: int


class LlmUpdateRequest(BaseModel):
    """Every field optional, except the row's identity: `code`, `provider`, `model`.

    The code is derived from the provider and the model (`code_follows_model`),
    so another model is another row - registered beside this one, never this
    one rewritten under a code that names something else.

    `api_token` omitted keeps the stored one; a value replaces it; `null`
    clears it - three intents a write-only field needs, and the omission is
    the one a form that never shows the token sends.
    """

    model_config = ConfigDict(extra="forbid")

    description: str | None = Field(default=None, max_length=DESCRIPTION_MAX_LENGTH)
    base_url: str | None = Field(
        default=None, max_length=BASE_URL_MAX_LENGTH, pattern=BASE_URL_PATTERN
    )
    timeout_ms: int | None = Field(default=None, gt=0, le=TIMEOUT_MS_MAX)
    thinking_mode: LlmThinkingMode | None = None
    reasoning_effort: LlmReasoningEffort | None = None
    max_output_tokens: int | None = Field(default=None, ge=1, le=MAX_OUTPUT_TOKENS_MAX)
    active: bool | None = None
    api_token: str | None = Field(default=None, min_length=1, max_length=API_TOKEN_MAX_LENGTH)


class LlmUpdateInternal(LlmUpdateRequest):
    updated_by: str


class LlmTestRequest(BaseModel):
    """What to ask the model once, to prove the row reaches it."""

    model_config = ConfigDict(extra="forbid")

    message: str = Field(min_length=1, max_length=MESSAGE_LENGTH)


class LlmTestResponse(BaseModel):
    """What one short prompt to the model returned, and how long the round-trip took."""

    model_config = ConfigDict(extra="forbid")

    text: str
    duration_ms: int


class LlmCallResponse(BaseModel):
    """One traced model call, read back from Phoenix - not a row of this database.

    The log leg of the operations pattern (rule://product-areas) without a
    table: every call is already an LLM span stamped with the row's id, so a
    second copy here would be a second record of one fact.
    """

    model_config = ConfigDict(extra="forbid")

    #: The span id — unique per call, so a log row has a key the screen can hold.
    id: str
    trace_id: str
    started_at: datetime
    duration_ms: int
    status: SpanStatus
    prompt_token_count: int | None = None
    completion_token_count: int | None = None

    @classmethod
    def from_span(cls, span: TracedSpan) -> LlmCallResponse:
        """One LLM span as a log row; token counts are absent when the server sent no usage."""
        return cls(
            id=span.span_id,
            trace_id=span.trace_id,
            started_at=span.started_at,
            duration_ms=int((span.ended_at - span.started_at).total_seconds() * 1000),
            status=span.status,
            prompt_token_count=span.attributes.get(SpanAttributes.LLM_TOKEN_COUNT_PROMPT),
            completion_token_count=span.attributes.get(SpanAttributes.LLM_TOKEN_COUNT_COMPLETION),
        )


# ============================================================
# Functions
# ============================================================


def to_read(llm: Llm) -> LlmReadResponse:
    return LlmReadResponse.model_validate(llm).model_copy(
        update={"api_token_set": llm.api_token is not None}
    )


def to_read_list(llms: list[Llm]) -> list[LlmReadResponse]:
    return [to_read(llm) for llm in llms]
