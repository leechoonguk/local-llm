# ============================================================
# Imports
# ============================================================

from __future__ import annotations

import asyncio
import json
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass
from datetime import datetime
from typing import Any, Literal

import httpx2
from openinference.instrumentation import get_attributes_from_context, using_metadata
from openinference.instrumentation.langchain import LangChainInstrumentor
from openinference.semconv.resource import ResourceAttributes
from openinference.semconv.trace import SpanAttributes
from opentelemetry.exporter.otlp.proto.http.trace_exporter import OTLPSpanExporter
from opentelemetry.sdk.resources import Resource
from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.sdk.trace.export import BatchSpanProcessor
from opentelemetry.trace import NoOpTracer, Tracer

from app.core.exceptions import TracingUnavailableError
from app.core.settings import Settings


# ============================================================
# Constants
# ============================================================

# How many of the newest matching spans one log read asks Phoenix for. Phoenix
# pages by cursor and reports no total, and a screen's pager needs one: the log
# is the newest this-many, counted and windowed here.
SPAN_READ_LIMIT = 500

# A log read is a screen waiting; Phoenix answers locally in milliseconds.
SPAN_READ_TIMEOUT_SECONDS = 10.0


# The metadata keys a model call is stamped with by the `agent_prompt` row whose
# rules it carries - what the row's call log filters by.
PROMPT_ID_METADATA = "agent_prompt_id"
PROMPT_VERSION_METADATA = "agent_prompt_version"

# The instrumentation scope every agent span is filed under in Phoenix.
AGENT_TRACER_NAME = "app.agent"

# How long a flush waits for the batch to reach Phoenix before giving up; a
# local export takes milliseconds, and a missed flush only delays the log.
FLUSH_TIMEOUT_MILLIS = 2000


# ============================================================
# Classes
# ============================================================


#: How a traced span ended, in Phoenix's words - a model call's, an expansion's.
SpanStatus = Literal["OK", "ERROR", "UNSET"]


@dataclass(frozen=True, slots=True)
class TracedSpan:
    """One span as Phoenix returns it, reduced to what a log screen shows."""

    trace_id: str
    span_id: str
    name: str
    started_at: datetime
    ended_at: datetime
    status: SpanStatus
    attributes: dict[str, Any]


class SpanFlusher:
    """Pushes the spans still batched to Phoenix now, for a screen about to read them back.

    The batch processor exports every few seconds, so a log refetched right
    after the action that traced it did not have it yet - measured on the
    component preview, whose uses log showed the new expansion only on a later
    read. The flush runs off the event loop: the SDK's export is blocking.
    """

    def __init__(self, provider: TracerProvider | None) -> None:
        self.provider = provider

    async def flush(self) -> None:
        if self.provider is None:
            return
        await asyncio.to_thread(self.provider.force_flush, FLUSH_TIMEOUT_MILLIS)


class PhoenixSpans:
    """Reads spans back from our own Phoenix, newest first.

    Not an external provider (rule://backend-integration): Phoenix is
    infrastructure this stack runs over plain http, which is why it is read
    with its own client here rather than through a database-managed operation.
    """

    def __init__(self, client: httpx2.AsyncClient, project_name: str) -> None:
        self.client = client
        self.project_name = project_name

    async def list_spans(
        self, *, span_kind: str, attributes: dict[str, str], name: str | None = None
    ) -> list[TracedSpan]:
        """The newest `SPAN_READ_LIMIT` spans of one kind carrying every given attribute."""
        query = httpx2.QueryParams(
            {
                "span_kind": span_kind,
                "limit": SPAN_READ_LIMIT,
                # Repeated: Phoenix ANDs one `attribute=<key>:<value>` per filter.
                "attribute": [f"{key}:{value}" for key, value in attributes.items()],
            }
        )
        if name is not None:
            query = query.add("name", name)
        try:
            response = await self.client.get(
                f"/v1/projects/{self.project_name}/spans", params=query
            )
            response.raise_for_status()
        except httpx2.HTTPError as exc:
            detail = f"Phoenix span read failed: {exc}"
            raise TracingUnavailableError("unreachable", detail) from exc
        spans = [_span(raw) for raw in response.json()["data"]]
        return sorted(spans, key=lambda span: span.started_at, reverse=True)

    async def aclose(self) -> None:
        await self.client.aclose()


# ============================================================
# Functions
# ============================================================


def start_tracing(settings: Settings) -> TracerProvider | None:
    """Export spans to Phoenix and instrument LangChain, or None when no URL is set.

    Built on the OpenTelemetry SDK directly rather than `phoenix.otel.register`:
    that helper reads a private attribute (`_headers`) the OTLP exporter no
    longer has and raised on every call against exporter 1.45. What it added
    is two facts, both spelled here - the project is the
    `openinference.project.name` resource attribute, and Phoenix's auth reads
    a bearer.

    The provider is kept, not installed globally: the agent takes its tracer
    from it, so nothing else in the process - and no test - inherits an
    exporter pointed at a collector it never asked for. Batching keeps an
    export off the request path.

    LangChain is what is instrumented, not a provider SDK: every model the
    agent speaks to is a LangChain chat model, so one instrumentor spans the
    agent graph, its tools, its subagents and each model call - whichever wire
    format the `llm` row names.
    """
    if settings.phoenix_base_url is None:
        return None
    provider = TracerProvider(
        resource=Resource.create({ResourceAttributes.PROJECT_NAME: settings.phoenix_project_name})
    )
    exporter = OTLPSpanExporter(
        endpoint=f"{settings.phoenix_base_url}/v1/traces", headers=_auth_headers(settings)
    )
    provider.add_span_processor(BatchSpanProcessor(exporter))
    LangChainInstrumentor().instrument(tracer_provider=provider)
    return provider


def stop_tracing(provider: TracerProvider | None) -> None:
    """Flush what is still batched and take the instrumentation off the SDK."""
    if provider is None:
        return
    LangChainInstrumentor().uninstrument()
    provider.shutdown()


def open_phoenix_spans(settings: Settings) -> PhoenixSpans | None:
    """The span reader for the log screens, or None when Phoenix is not configured."""
    if settings.phoenix_base_url is None:
        return None
    client = httpx2.AsyncClient(
        base_url=settings.phoenix_base_url,
        headers=_auth_headers(settings),
        timeout=SPAN_READ_TIMEOUT_SECONDS,
    )
    return PhoenixSpans(client, settings.phoenix_project_name)


def agent_tracer(provider: TracerProvider | None) -> Tracer:
    """The tracer agent spans are started from; a no-op one when tracing is off.

    From the app's own provider, never the global API (a no-op here), and a
    no-op rather than None so no call site branches on whether tracing is on.
    """
    if provider is None:
        return NoOpTracer()
    return provider.get_tracer(AGENT_TRACER_NAME)


@contextmanager
def traced_llm(llm_id: str) -> Iterator[None]:
    """Stamp every model span opened inside with the `llm` row it spoke to.

    The instrumentor reads `metadata` off the context when it starts a span,
    which is how the row's call log (`GET /llm/{id}/calls`) finds its own calls
    in Phoenix among every other span of a turn.
    """
    with using_metadata({"llm_id": llm_id}):
        yield


@contextmanager
def traced_prompt(agent_prompt_id: str, version: int) -> Iterator[None]:
    """Add the `agent_prompt` row and its version to the metadata already on the context.

    Added, not set: `using_metadata` replaces the whole dict, and the `llm_id`
    `traced_llm` put there is what the model row's own log reads.
    """
    current = dict(get_attributes_from_context()).get(SpanAttributes.METADATA)
    metadata = json.loads(current) if isinstance(current, str) else {}
    stamp = {PROMPT_ID_METADATA: agent_prompt_id, PROMPT_VERSION_METADATA: version}
    with using_metadata({**metadata, **stamp}):
        yield


def _auth_headers(settings: Settings) -> dict[str, str] | None:
    """The bearer Phoenix's auth asks every request for, when one is configured."""
    if settings.phoenix_admin_secret is None:
        return None
    return {"authorization": f"Bearer {settings.phoenix_admin_secret}"}


def _span(raw: dict[str, Any]) -> TracedSpan:
    """One span of Phoenix's REST shape."""
    return TracedSpan(
        trace_id=raw["context"]["trace_id"],
        span_id=raw["context"]["span_id"],
        name=raw["name"],
        started_at=datetime.fromisoformat(raw["start_time"]),
        ended_at=datetime.fromisoformat(raw["end_time"]),
        status=raw["status_code"],
        attributes=raw.get("attributes") or {},
    )
