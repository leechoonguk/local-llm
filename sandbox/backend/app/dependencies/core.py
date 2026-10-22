# ============================================================
# Imports
# ============================================================

from collections.abc import AsyncIterator, Awaitable, Callable
from typing import Annotated

from fastapi import Depends, Request
from opentelemetry.trace import Tracer
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.agent.harness.build import Checkpointer
from app.agent.reads.api import AgentApi
from app.agent.reads.store import ToolStore
from app.agent.roles.runner import AgentRunner
from app.agent.roles.turns import TurnRunner
from app.core.cache import RedisCache
from app.core.database import engine
from app.core.llm import LlmModels
from app.core.scheduler import BatchScheduler
from app.core.tracing import PhoenixSpans, SpanFlusher, agent_tracer


# ============================================================
# Constants
# ============================================================

async_session_factory = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)


# ============================================================
# Functions
# ============================================================


async def get_session() -> AsyncIterator[AsyncSession]:
    """Inject an AsyncSession for the request lifecycle.

    Transaction commit/rollback is managed explicitly in service layers
    via `session.commit()` / `session.rollback()`.
    """
    session = async_session_factory()
    try:
        yield session
    finally:
        await session.close()


# ============================================================
# Dependencies
# ============================================================

SessionDep = Annotated[AsyncSession, Depends(get_session)]


async def get_cache(request: Request) -> RedisCache | None:
    return request.app.state.redis_cache


CacheDep = Annotated[RedisCache | None, Depends(get_cache)]


async def get_scheduler(request: Request) -> BatchScheduler | None:
    """The running scheduler, or None where none runs (tests, worker-less runs)."""
    return request.app.state.scheduler


SchedulerDep = Annotated[BatchScheduler | None, Depends(get_scheduler)]


async def get_llm_models(request: Request) -> LlmModels:
    """The per-row chat models the lifespan owns."""
    return request.app.state.llm_models


LlmModelsDep = Annotated[LlmModels, Depends(get_llm_models)]


async def get_phoenix_spans(request: Request) -> PhoenixSpans | None:
    """The span reader, or None where Phoenix is not configured (tests, no URL)."""
    return request.app.state.phoenix_spans


PhoenixSpansDep = Annotated[PhoenixSpans | None, Depends(get_phoenix_spans)]


async def get_tracer(request: Request) -> Tracer:
    """The agent's tracer from the lifespan's provider - a no-op one when tracing is off."""
    return agent_tracer(request.app.state.tracer_provider)


TracerDep = Annotated[Tracer, Depends(get_tracer)]


async def get_span_flusher(request: Request) -> SpanFlusher:
    """The flush of the lifespan's provider - a no-op when tracing is off."""
    return SpanFlusher(request.app.state.tracer_provider)


SpanFlusherDep = Annotated[SpanFlusher, Depends(get_span_flusher)]


async def get_tool_store(request: Request) -> ToolStore:
    """The agent's tool store on the lifespan's Redis client - process memory when there is none.

    One store per request over the shared client: the store keeps a memory
    fallback of its own, and a fallback shared across users would be the
    cross-user leak the ownership check exists to close.
    """
    cache = request.app.state.redis_cache
    return ToolStore(None if cache is None else cache.client)


ToolStoreDep = Annotated[ToolStore, Depends(get_tool_store)]


def get_session_factory() -> async_sessionmaker[AsyncSession]:
    """The factory tools open their own sessions from - one per concurrent bind.

    Read at call time, not import time: the test suite swaps
    `async_session_factory` for its in-memory engine.
    """
    return async_session_factory


SessionFactoryDep = Annotated[async_sessionmaker[AsyncSession], Depends(get_session_factory)]


async def get_agent_runner(request: Request) -> AgentRunner:
    """The lifespan's report runner - the one queue every background report waits in."""
    return request.app.state.agent_runner


AgentRunnerDep = Annotated[AgentRunner, Depends(get_agent_runner)]


async def get_turn_runner(request: Request) -> TurnRunner:
    """The lifespan's turn runner - every chat turn in flight, past its request."""
    return request.app.state.turn_runner


TurnRunnerDep = Annotated[TurnRunner, Depends(get_turn_runner)]


async def get_agent_checkpointer(request: Request) -> Checkpointer:
    """The lifespan's checkpointer - the chat's conversations, one thread each."""
    return request.app.state.agent_checkpointer


AgentCheckpointerDep = Annotated[Checkpointer, Depends(get_agent_checkpointer)]


async def get_agent_api(request: Request) -> AgentApi:
    """The lifespan's in-process client of the agent API - what every tool call goes through."""
    return request.app.state.agent_api


AgentApiDep = Annotated[AgentApi, Depends(get_agent_api)]


async def get_disconnected(request: Request) -> Callable[[], Awaitable[bool]]:
    """Whether the client has gone - what a long response asks before each costly step."""
    return request.is_disconnected


DisconnectedDep = Annotated[Callable[[], Awaitable[bool]], Depends(get_disconnected)]
