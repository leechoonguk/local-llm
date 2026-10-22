# ============================================================
# Imports
# ============================================================

import uuid
from uuid import uuid4

from sqlalchemy import Boolean, CheckConstraint, Integer, String, UniqueConstraint, Uuid, false
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import AuditMixin, Base


# ============================================================
# Classes
# ============================================================


class Llm(Base, AuditMixin):
    """One model the chat agent can speak to: where it is served, and how to call it.

    The row replaces the `LLM_*` environment variables. A model is an
    operator's choice that changes while the app runs - switching from a local
    oMLX to a hosted endpoint, or trying another model - and a restart per
    change was the cost of keeping it in the environment.

    `active` marks the one row the chat uses; the service keeps it to at most
    one by clearing the others in the same transaction. No active row is a
    chat that answers `service_unavailable`, not an app that refuses to boot.

    `api_token` is a credential: stored, sent to the provider, never echoed -
    a response says only whether one is set.

    `provider` is the wire format: `OPENAI_COMPATIBLE` (oMLX, vLLM, OpenAI),
    `GEMINI` (Google's Gemini API) or `ANTHROPIC` (Claude, by a Console API
    key). `base_url` is the endpoint either way - for Gemini,
    `https://generativelanguage.googleapis.com`, for Claude
    `https://api.anthropic.com` - so the column stays required and no provider
    needs a second rule about it.

    `thinking_mode` is how much the model thinks before it answers: `DEFAULT`
    sends nothing, `ON`/`OFF` send the provider's switch - Gemini's thinking
    budget, Claude's adaptive or disabled thinking, or an OpenAI-compatible
    server's `chat_template_kwargs.enable_thinking` (a hosted OpenAI refuses
    that key, which is why `DEFAULT` sends none).
    Measured on oMLX Qwen3.6-35B-A3B, one tool-calling turn: on 338 completion
    tokens / 19.5s, off 29 / 2.3s.

    `reasoning_effort` is how hard the model reasons: `DEFAULT` sends nothing,
    `LOW`/`MEDIUM`/`HIGH` send the provider's effort. `max_output_tokens` caps
    what it may write; null leaves the model's own limit.
    """

    __tablename__ = "llm"
    __table_args__ = (
        UniqueConstraint("code", name="uq_llm_code"),
        CheckConstraint(
            "provider IN ('OPENAI_COMPATIBLE', 'GEMINI', 'ANTHROPIC')", name="ck_llm_provider"
        ),
        CheckConstraint("thinking_mode IN ('DEFAULT', 'ON', 'OFF')", name="ck_llm_thinking_mode"),
        CheckConstraint(
            "reasoning_effort IN ('DEFAULT', 'LOW', 'MEDIUM', 'HIGH')",
            name="ck_llm_reasoning_effort",
        ),
        CheckConstraint(
            "max_output_tokens IS NULL OR max_output_tokens > 0", name="ck_llm_max_output_tokens"
        ),
        # A cold oMLX model load alone measured 50s; zero or less is no timeout.
        CheckConstraint("timeout_ms > 0", name="ck_llm_timeout"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    code: Mapped[str] = mapped_column(String(64))
    description: Mapped[str | None] = mapped_column(String(512), default=None)
    provider: Mapped[str] = mapped_column(String(32))
    base_url: Mapped[str] = mapped_column(String(512))
    model: Mapped[str] = mapped_column(String(128))
    api_token: Mapped[str | None] = mapped_column(String(2048), default=None)
    timeout_ms: Mapped[int] = mapped_column(Integer)
    thinking_mode: Mapped[str] = mapped_column(String(8))
    reasoning_effort: Mapped[str] = mapped_column(
        String(8), default="DEFAULT", server_default="DEFAULT"
    )
    max_output_tokens: Mapped[int | None] = mapped_column(Integer, default=None)
    active: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false())
