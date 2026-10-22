# ============================================================
# Imports
# ============================================================

from __future__ import annotations

import json
from typing import Any

import structlog
from redis.asyncio import Redis
from redis.exceptions import RedisError


# ============================================================
# Constants
# ============================================================

logger = structlog.get_logger(__name__)

# Every key the agent writes lives under this prefix, spelled here alone
# (check-backend-agent), so a layout change is one file and a bump is one line.
NAMESPACE = "agent:v2"

# A call and its result outlive the turn that made them: a UI action or the
# next turn reads them back. A day covers a conversation left open overnight.
CALL_TTL_SECONDS = 24 * 60 * 60

# The derived tables are rebuilt nightly; an hour-old answer to the same
# question is the same answer, and one hour bounds how stale a memo can be.
MEMO_TTL_SECONDS = 60 * 60


# ============================================================
# Classes
# ============================================================


class ToolStore:
    """The agent's tool calls, their results and memos (rule://backend-agent, Tool Store).

    A conversation names its results by ref in the graph's own state (the
    checkpointer thread); the bodies are here, under their call ids, for a
    day. Redis is speed, never correctness: when it is absent or fails, the
    store keeps working in process memory for as long as the process lives,
    and `backend` says which one answered - the turn span records it.
    """

    @property
    def backend(self) -> str:
        return "redis" if self.redis is not None else "memory"

    def __init__(self, redis: Redis | None) -> None:
        self.redis = redis
        self.memory: dict[str, str] = {}

    async def save_call(
        self, call_id: str, call: dict[str, Any], result: dict[str, Any] | None
    ) -> None:
        """Keep a call's record and, when it produced one, its result body."""
        await self._set(_key("call", call_id), call, CALL_TTL_SECONDS)
        if result is not None:
            await self._set(_key("result", call_id), result, CALL_TTL_SECONDS)

    async def load_call(self, call_id: str, user_id: str) -> dict[str, Any] | None:
        """A call's record, only for the user who made it - a guessed id reads nothing."""
        call = await self._get(_key("call", call_id))
        if call is None or call.get("user_id") != user_id:
            return None
        return call

    async def load_result(self, call_id: str, user_id: str) -> dict[str, Any] | None:
        """A call's result body, under the same ownership check as its record."""
        if await self.load_call(call_id, user_id) is None:
            return None
        return await self._get(_key("result", call_id))

    async def load_memo(self, scope: str, tool: str, args_hash: str) -> str | None:
        """The call that already answered these arguments, if one is still fresh."""
        memo = await self._get(_key("memo", scope, tool, args_hash))
        return None if memo is None else str(memo["call_id"])

    async def save_memo(self, scope: str, tool: str, args_hash: str, call_id: str) -> None:
        memo = {"call_id": call_id}
        await self._set(_key("memo", scope, tool, args_hash), memo, MEMO_TTL_SECONDS)

    async def _get(self, key: str) -> Any | None:
        if self.redis is not None:
            try:
                payload = await self.redis.get(key)
            except RedisError:
                self._fall_back(key)
            else:
                return None if payload is None else json.loads(payload)
        payload = self.memory.get(key)
        return None if payload is None else json.loads(payload)

    async def _set(self, key: str, value: Any, ttl_seconds: int) -> None:
        payload = json.dumps(value, separators=(",", ":"), ensure_ascii=False, default=str)
        if self.redis is not None:
            try:
                await self.redis.set(key, payload, ex=ttl_seconds)
                return
            except RedisError:
                self._fall_back(key)
        self.memory[key] = payload

    def _fall_back(self, key: str) -> None:
        """Redis failed mid-turn: finish on process memory rather than fail the answer."""
        logger.warning("agent_store_redis_failed", key=key)
        self.redis = None


# ============================================================
# Functions
# ============================================================


def _key(*parts: str) -> str:
    return ":".join((NAMESPACE, *parts))
