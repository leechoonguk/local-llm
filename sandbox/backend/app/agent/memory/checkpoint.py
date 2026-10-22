# ============================================================
# Imports
# ============================================================

from __future__ import annotations

from langgraph.checkpoint.postgres.aio import AsyncPostgresSaver
from psycopg.rows import dict_row
from psycopg_pool import AsyncConnectionPool

from app.agent.harness.build import Checkpointer
from app.agent.memory.state import checkpoint_conninfo


# ============================================================
# Constants
# ============================================================

#: Where the checkpointer's tables live - created by revision 417, filled by
#: the library's own `setup()`; a schema the app's models never name.
CHECKPOINT_SCHEMA = "agent_checkpoint"

#: The connections the checkpointer holds: a turn writes one checkpoint per
#: superstep, a handful of turns run at once.
CHECKPOINT_POOL_MAX = 10


# ============================================================
# Functions
# ============================================================


async def open_checkpointer(database_url: str) -> AsyncPostgresSaver:
    """The Postgres checkpointer on a pool of its own, its tables set up.

    The lifespan's I/O alone, as `core/database.py` is the engine's: the
    connection string is `checkpoint_conninfo`'s, and the suite hands the app
    a saver of its own.
    """
    pool = AsyncConnectionPool(
        checkpoint_conninfo(database_url),
        max_size=CHECKPOINT_POOL_MAX,
        kwargs={
            "autocommit": True,
            "prepare_threshold": 0,
            "row_factory": dict_row,
            "options": f"-c search_path={CHECKPOINT_SCHEMA}",
        },
        open=False,
    )
    await pool.open()
    saver = AsyncPostgresSaver(pool)  # type: ignore[arg-type] - the pool's connection type is not inferred; it is dict_row's, as `Conn` asks
    await saver.setup()
    return saver


async def close_checkpointer(saver: Checkpointer | None) -> None:
    """Close the pool `open_checkpointer` opened; nothing when none was."""
    if isinstance(saver, AsyncPostgresSaver) and isinstance(saver.conn, AsyncConnectionPool):
        await saver.conn.close()
