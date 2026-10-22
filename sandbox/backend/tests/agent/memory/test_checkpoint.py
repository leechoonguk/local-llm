"""The lifespan's checkpointer: a database that is no PostgreSQL fails the start."""

from __future__ import annotations

import pytest

from app.agent.memory.checkpoint import open_checkpointer
from app.core.exceptions import AgentCheckpointerUnavailableError


@pytest.mark.asyncio
async def test_a_start_on_a_database_that_is_no_postgresql_fails_before_any_connection() -> None:
    """No pool is opened and no saver falls back to process memory: the start names the cause."""
    with pytest.raises(AgentCheckpointerUnavailableError, match="not sqlite"):
        await open_checkpointer("sqlite+aiosqlite://")
