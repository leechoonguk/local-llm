"""An `agent_prompt` row for the agent-layer tests, unsaved - the agents read only its fields."""

from __future__ import annotations

from uuid import uuid4

from app.models.agent.prompt import AgentPrompt


def prompt_row(code: str = "CHAT", rules: str = "규칙 본문", version: int = 1) -> AgentPrompt:
    """A row as the service would hand one over - id and version set, never flushed."""
    return AgentPrompt(id=uuid4(), code=code, title="t", rules=rules, active=True, version=version)
