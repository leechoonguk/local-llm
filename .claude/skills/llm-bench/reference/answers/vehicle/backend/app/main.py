# ============================================================
# Imports
# ============================================================

from collections.abc import AsyncGenerator, Awaitable, Callable
from contextlib import asynccontextmanager
from time import perf_counter
from typing import Any
from uuid import uuid4

import httpx2
import structlog
from fastapi import APIRouter, FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.openapi.utils import get_openapi
from redis.asyncio import Redis
from redis.exceptions import RedisError
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.middleware.trustedhost import TrustedHostMiddleware
from starlette.responses import JSONResponse, Response
from starlette.types import ASGIApp

from app.agent.memory.checkpoint import close_checkpointer, open_checkpointer
from app.agent.reads.api import AgentApi
from app.agent.reads.store import ToolStore
from app.agent.roles.runner import AgentRunner
from app.agent.roles.turns import TurnRunner
from app.core.cache import RedisCache
from app.core.database import engine
from app.core.exceptions import setup_exception_handler
from app.core.llm import LlmModels
from app.core.logging import configure_logging
from app.core.scheduler import SCHEDULER_ACTOR, BatchScheduler
from app.core.settings import API_V1_PREFIX, settings
from app.core.tracing import agent_tracer, open_phoenix_spans, start_tracing, stop_tracing
from app.dependencies.core import get_session_factory
from app.engine.glossary import describe_openapi
from app.routers import (
    agent,
    agent_library,
    auth,
    batch,
    component,
    health,
    integration,
    library,
    llm,
    user,
    vehicle,
)
from app.services.batch.run import BatchRunService
from app.services.batch.schedule import BatchScheduleService


# ============================================================
# Constants
# ============================================================

SAFE_METHODS = frozenset({"GET", "HEAD", "OPTIONS"})

configure_logging(settings.env)
logger = structlog.get_logger(__name__)


# ============================================================
# Middleware
# ============================================================


class SecurityHeaders(BaseHTTPMiddleware):
    async def dispatch(
        self,
        request: Request,
        call_next: Callable[[Request], Awaitable[Response]],
    ) -> Response:
        response = await call_next(request)
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Referrer-Policy"] = "no-referrer"
        response.headers["X-XSS-Protection"] = "1; mode=block"
        return response


class CsrfProtection(BaseHTTPMiddleware):
    """Reject unsafe browser requests from untrusted origins.

    Bearer credentials are not sent automatically by browsers, so this API
    does not issue a CSRF token. Origin validation and Fetch Metadata protect
    state-changing endpoints without breaking non-browser Bearer clients.
    """

    def __init__(self, app: ASGIApp) -> None:
        super().__init__(app)
        self.trusted_origins = frozenset(
            origin.rstrip("/") for origin in settings.cors_origins if origin != "*"
        )

    async def dispatch(
        self,
        request: Request,
        call_next: Callable[[Request], Awaitable[Response]],
    ) -> Response:
        if request.method in SAFE_METHODS:
            return await call_next(request)

        origin = request.headers.get("Origin")
        trusted_origin = origin is not None and origin.rstrip("/") in self.trusted_origins
        fetch_site = request.headers.get("Sec-Fetch-Site")
        if (origin is not None and not trusted_origin) or (
            fetch_site == "cross-site" and not trusted_origin
        ):
            return JSONResponse(
                status_code=403,
                content={"detail": "CSRF validation failed"},
                headers={"Vary": "Origin, Sec-Fetch-Site"},
            )

        response = await call_next(request)
        response.headers["Vary"] = "Origin, Sec-Fetch-Site"
        return response


# ============================================================
# Lifespan
# ============================================================


async def _start_workers(agent_runner: AgentRunner) -> BatchScheduler:
    """Start the scheduler and the report runner, settling what a dead process left.

    Off in tests, like Redis and tracing: a suite drives both by hand.
    """
    # The schedule is data, not code: every trigger comes from a `batch` row,
    # so a restart converges on whatever the table says — including the rows
    # another process disabled while this one was down.
    scheduler = BatchScheduler()
    # Anything still RUNNING belongs to a process that is gone: this one has
    # started no job yet. Nothing else can close those rows, so a killed run
    # would claim to be running for as long as the table lives.
    async with AsyncSession(engine) as session:
        batch_run_service = BatchRunService(session)
        interrupted = await batch_run_service.update_interrupted_runs(SCHEDULER_ACTOR)
    if interrupted:
        logger.warning("batch_runs_interrupted", count=interrupted)
    async with AsyncSession(engine) as session:
        batch_schedule_service = BatchScheduleService(session)
        for job in await batch_schedule_service.list_enabled_batches():
            scheduler.sync(job.id, job.code, job.cron, enabled=job.enabled)
    scheduler.start()
    # Anything still QUEUED or RUNNING belongs to a process that is gone, and
    # its queue went with it.
    settled = await agent_runner.start()
    if settled:
        logger.warning("agent_runs_interrupted", count=settled)
    return scheduler


@asynccontextmanager
async def _lifespan(app: FastAPI) -> AsyncGenerator[None]:
    scheduler: BatchScheduler | None = None
    redis_client: Redis | None = None
    integration_http_client = httpx2.AsyncClient(
        timeout=httpx2.Timeout(
            settings.integration_timeout_seconds,
            connect=settings.integration_connect_timeout_seconds,
        ),
        # An unbounded pool turns one slow provider into every worker waiting on
        # a socket. The ceiling is what keeps a provider outage local.
        limits=httpx2.Limits(max_connections=100, max_keepalive_connections=20),
    )
    app.state.integration_http_client = integration_http_client
    if settings.redis_url is not None and settings.env != "test":
        try:
            redis_client = Redis.from_url(
                settings.redis_url,
                decode_responses=True,
                # A pooled connection that died during a failover is otherwise
                # handed to a request and fails it once per connection.
                health_check_interval=30,
            )
            await redis_client.ping()
            app.state.redis_cache = RedisCache(redis_client)
            logger.info("redis_cache_connected")
        except RedisError:
            logger.warning("redis_cache_unavailable")
            if redis_client is not None:
                await redis_client.aclose()
            app.state.redis_cache = None
    else:
        app.state.redis_cache = None

    # Tracing wraps the LLM SDK's client class, so every model call from here
    # on is an LLM span in Phoenix. Off in tests and with no Phoenix URL - a
    # suite must not export to a collector.
    tracer_provider = start_tracing(settings) if settings.env != "test" else None
    app.state.tracer_provider = tracer_provider
    # The model is not configured here: each turn reads the active `llm` row,
    # and this cache keeps one chat model per row, rebuilt when the row changes.
    llm_models = LlmModels()
    app.state.llm_models = llm_models
    # The chat's conversations are checkpointer threads in PostgreSQL; a suite
    # hands the app a saver of its own.
    agent_checkpointer = (
        await open_checkpointer(settings.database_url) if settings.env != "test" else None
    )
    app.state.agent_checkpointer = agent_checkpointer
    # The chat's tools and a report's reads call the agent API in-process, as
    # the asker, through the app's own ASGI - one client for the app's life.
    agent_api = AgentApi(app)
    app.state.agent_api = agent_api
    # Background reports the chat hands off run here, one at a time, on the
    # same model cache and tool store the chat uses.
    agent_runner = AgentRunner(
        get_session_factory(),
        llm_models,
        ToolStore(None if app.state.redis_cache is None else app.state.redis_cache.client),
        agent_tracer(tracer_provider),
        agent_api,
    )
    app.state.agent_runner = agent_runner
    # Chat turns run here past the request that started them: a closed tab
    # loses its subscription, not the turn.
    turn_runner = TurnRunner(get_session_factory())
    app.state.turn_runner = turn_runner
    # Reads spans back for the `llm` and `component` log screens.
    phoenix_spans = open_phoenix_spans(settings) if settings.env != "test" else None
    app.state.phoenix_spans = phoenix_spans

    if settings.env != "test":
        scheduler = await _start_workers(agent_runner)
    app.state.scheduler = scheduler

    yield
    await turn_runner.aclose()
    await agent_runner.aclose()
    await agent_api.aclose()
    await close_checkpointer(agent_checkpointer)
    await integration_http_client.aclose()
    if scheduler is not None:
        scheduler.shutdown()
    if redis_client is not None:
        await redis_client.aclose()
    if phoenix_spans is not None:
        await phoenix_spans.aclose()
    stop_tracing(tracer_provider)


# ============================================================
# App Setup
# ============================================================

app = FastAPI(
    title=settings.app_name,
    version="1.0.0",
    description="Fast API Standard backend",
    lifespan=_lifespan,
)
setup_exception_handler(app)
# Host header first: a request for an unknown host is refused before any other
# middleware spends work on it, and before a generated URL can be poisoned.
app.add_middleware(TrustedHostMiddleware, allowed_hosts=settings.allowed_hosts)
app.add_middleware(CsrfProtection)
app.add_middleware(SecurityHeaders)


@app.middleware("http")
async def request_context(
    request: Request,
    call_next: Callable[[Request], Awaitable[Response]],
) -> Response:
    request_id = request.headers.get("X-Request-ID") or str(uuid4())
    request.state.request_id = request_id
    started = perf_counter()
    structlog.contextvars.clear_contextvars()
    structlog.contextvars.bind_contextvars(
        request_id=request_id,
        method=request.method,
        path=request.url.path,
    )
    status_code = 500
    try:
        response = await call_next(request)
        status_code = response.status_code
    except Exception:
        logger.exception("request_failed", status_code=500)
        raise
    finally:
        logger.info(
            "request_completed",
            status_code=status_code,
            duration_ms=round((perf_counter() - started) * 1000, 2),
        )
        structlog.contextvars.clear_contextvars()
    response.headers["X-Request-ID"] = request_id
    return response


app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def _openapi() -> dict[str, Any]:
    """The generated schema with every declared field's meaning written in.

    Built once, on the first request for it, after every router is mounted:
    `describe_openapi` fills each property and parameter the glossary declares
    (app.engine.glossary) and leaves a hand-written description alone - what an
    agent choosing a tool argument reads a field's meaning from.
    """
    if app.openapi_schema is None:
        app.openapi_schema = describe_openapi(
            get_openapi(
                title=app.title,
                version=app.version,
                description=app.description,
                routes=app.routes,
            )
        )
    return app.openapi_schema


app.openapi = _openapi


# ============================================================
# Router Registration
# ============================================================

app.include_router(health.router)

api_router = APIRouter(prefix=API_V1_PREFIX)
api_router.include_router(batch.router)
api_router.include_router(integration.router)
api_router.include_router(library.router)
api_router.include_router(agent_library.router)
api_router.include_router(llm.router)
api_router.include_router(component.router)
api_router.include_router(agent.router)
api_router.include_router(user.router)
api_router.include_router(vehicle.router)
api_router.include_router(auth.router)
app.include_router(api_router)
