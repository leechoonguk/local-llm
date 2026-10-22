"""ToolStore: call ownership, memo, memory fallback."""

from __future__ import annotations

from typing import cast

import pytest
from redis.asyncio import Redis
from redis.exceptions import RedisError

from app.agent.reads.store import ToolStore


class _FakeRedis:
    """Records TTLs; `down` makes every call fail the way an unreachable Redis does."""

    def __init__(self, *, down: bool = False) -> None:
        self.values: dict[str, str] = {}
        self.ttls: dict[str, int] = {}
        self.down = down

    async def get(self, key: str) -> str | None:
        if self.down:
            raise RedisError("down")
        return self.values.get(key)

    async def set(self, key: str, value: str, *, ex: int) -> None:
        if self.down:
            raise RedisError("down")
        self.values[key] = value
        self.ttls[key] = ex


@pytest.mark.asyncio
async def test_a_call_is_readable_only_by_the_user_who_made_it() -> None:
    """A call id travels to the browser; guessing another user's must read nothing.

    The memo is shared across users for global tools, so the ownership check on
    the call is the only thing between one user's result and another's screen.
    """
    fake = _FakeRedis()
    store = ToolStore(cast(Redis, fake))

    await store.save_call("c1", {"user_id": "u1", "tool": "t"}, {"items": [], "total": 0})

    assert await store.load_call("c1", "u1") == {"user_id": "u1", "tool": "t"}
    assert await store.load_result("c1", "u1") == {"items": [], "total": 0}
    assert await store.load_call("c1", "u2") is None
    assert await store.load_result("c1", "u2") is None
    assert fake.ttls["agent:v2:call:c1"] == 24 * 60 * 60
    assert store.backend == "redis"


@pytest.mark.asyncio
async def test_a_memo_answers_the_same_arguments_only() -> None:
    """A fresh memo names the call that answered these arguments; other arguments find none."""
    store = ToolStore(cast(Redis, _FakeRedis()))

    await store.save_memo("global", "tool", "hash", "c1")

    assert await store.load_memo("global", "tool", "hash") == "c1"
    assert await store.load_memo("global", "tool", "other") is None


@pytest.mark.asyncio
async def test_a_failing_redis_leaves_the_turn_on_process_memory() -> None:
    """Redis is speed, not correctness: an outage mid-turn must not fail the answer."""
    reading = ToolStore(cast(Redis, _FakeRedis(down=True)))
    assert await reading.load_call("c1", "u1") is None
    assert reading.backend == "memory"

    writing = ToolStore(cast(Redis, _FakeRedis(down=True)))
    await writing.save_memo("global", "tool", "hash", "c1")
    assert writing.backend == "memory"
    assert await writing.load_memo("global", "tool", "hash") == "c1"
    filing = ToolStore(cast(Redis, _FakeRedis(down=True)))
    await filing.save_call("c1", {"user_id": "u1"}, None)
    assert (filing.backend, await filing.load_call("c1", "u1")) == ("memory", {"user_id": "u1"})
    # A read that meets the outage first answers what memory holds - nothing yet.
    asking = ToolStore(cast(Redis, _FakeRedis(down=True)))
    assert (await asking.load_memo("global", "tool", "hash"), asking.backend) == (None, "memory")
    assert await ToolStore(None).load_call("c1", "u1") is None
