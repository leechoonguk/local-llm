"""The conversation's memory: where the checkpointer connects, and what it refuses."""

from __future__ import annotations

import pytest

from app.agent.memory.state import checkpoint_conninfo
from app.core.exceptions import AgentCheckpointerUnavailableError


def test_the_checkpointer_connects_to_the_apps_own_database_as_psycopg_names_it() -> None:
    """The app's SQLAlchemy URL, its driver dropped - credentials, host and database kept."""
    conninfo = checkpoint_conninfo("postgresql+asyncpg://app:s3cret@db:5432/app")

    assert conninfo == "postgresql://app:s3cret@db:5432/app"


def test_a_database_that_is_no_postgresql_has_no_checkpointer() -> None:
    """No fallback: a saver in process memory would lose every conversation on restart."""
    with pytest.raises(AgentCheckpointerUnavailableError, match="needs PostgreSQL, not sqlite"):
        checkpoint_conninfo("sqlite+aiosqlite://")
