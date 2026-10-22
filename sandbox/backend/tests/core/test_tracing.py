"""Phoenix tracing: off without a URL; on, a private provider, LangChain spans, a span reader."""

from __future__ import annotations

from datetime import datetime

import httpx2
import pytest
from openinference.instrumentation.langchain import LangChainInstrumentor
from openinference.semconv.resource import ResourceAttributes
from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.sdk.trace.export import BatchSpanProcessor, SimpleSpanProcessor
from opentelemetry.sdk.trace.export.in_memory_span_exporter import InMemorySpanExporter

from app.core.exceptions import TracingUnavailableError
from app.core.settings import settings
from app.core.tracing import (
    PhoenixSpans,
    SpanFlusher,
    agent_tracer,
    open_phoenix_spans,
    start_tracing,
    stop_tracing,
    traced_llm,
)
from tests.agent.scripted import Reply, ScriptedModel


def _span(trace_id: str, start: str, **overrides: object) -> dict[str, object]:
    """One span in Phoenix's REST shape."""
    return {
        "name": "ChatCompletion",
        "context": {"trace_id": trace_id, "span_id": "s"},
        "span_kind": "LLM",
        "start_time": start,
        "end_time": start,
        "status_code": "OK",
        "status_message": "",
        "attributes": {},
    } | overrides


def test_tracing_is_off_without_a_phoenix_url() -> None:
    """No URL must mean no exporter, no instrumentation and no reader, not a failing export loop.

    The suite and a developer without Phoenix both run with no URL; an
    exporter pointed at nothing would log a failure per batch forever, and an
    instrumented LangChain would span every model call for nobody.
    """
    off = settings.model_copy(update={"phoenix_base_url": None})

    provider = start_tracing(off)

    assert provider is None
    assert open_phoenix_spans(off) is None
    assert not agent_tracer(provider).start_span("turn").is_recording()
    assert not LangChainInstrumentor().is_instrumented_by_opentelemetry
    stop_tracing(provider)


@pytest.mark.asyncio
async def test_tracing_files_model_calls_under_the_project_and_the_row_until_stopped() -> None:
    """On, a model call is an LLM span of the project, stamped with its `llm` row; stopped, none.

    Phoenix files a span under the project its resource names - without the
    attribute every span lands in `default`. The row's call log finds its calls
    by `metadata.llm_id`, which `traced_llm` puts on every span opened inside.
    Stopping must uninstrument, or a restarted lifespan would instrument twice
    and double every LLM span.
    """
    on = settings.model_copy(
        update={
            "phoenix_base_url": "http://phoenix.test",
            "phoenix_project_name": "tests",
            "phoenix_admin_secret": "s" * 32,
        }
    )

    exporter = InMemorySpanExporter()
    provider = start_tracing(on)
    try:
        assert provider is not None
        assert provider.resource.attributes[ResourceAttributes.PROJECT_NAME] == "tests"
        provider.add_span_processor(SimpleSpanProcessor(exporter))
        with traced_llm("llm-1"):
            await ScriptedModel(replies=[Reply(["pong"])]).ainvoke("ping")
        # Never ended, so never exported: the collector above does not exist.
        assert agent_tracer(provider).start_span("turn").is_recording()
    finally:
        # Ends the batch processor too: its exports to the absent collector are dropped.
        stop_tracing(provider)

    llm = next(span for span in exporter.get_finished_spans() if span.name == "ScriptedModel")
    assert llm.attributes is not None
    assert llm.attributes["openinference.span.kind"] == "LLM"
    assert '"llm_id": "llm-1"' in str(llm.attributes["metadata"])
    assert not LangChainInstrumentor().is_instrumented_by_opentelemetry


@pytest.mark.asyncio
async def test_span_reader_asks_for_one_kind_and_every_attribute_and_returns_newest_first() -> None:
    """The log screens see their own spans only, newest first, with the bearer Phoenix demands.

    The attribute filter is what makes a row's log that row's: without it the
    `llm` screen would list every model's calls. Phoenix returns no order the
    screen can rely on, so the reader sorts.
    """
    seen: list[httpx2.Request] = []

    def handler(request: httpx2.Request) -> httpx2.Response:
        seen.append(request)
        return httpx2.Response(
            200,
            json={
                "data": [
                    _span("old", "2026-09-26T10:00:00+00:00"),
                    _span("new", "2026-09-26T11:00:00+00:00"),
                ]
            },
        )

    on = settings.model_copy(
        update={"phoenix_base_url": "http://phoenix.test", "phoenix_admin_secret": "k" * 32}
    )
    reader = open_phoenix_spans(on)
    assert reader is not None
    reader.client._transport = httpx2.MockTransport(handler)

    spans = await reader.list_spans(
        span_kind="LLM", attributes={"metadata.llm_id": "a:b"}, name="ChatCompletion"
    )
    await reader.aclose()

    assert [span.trace_id for span in spans] == ["new", "old"]
    assert spans[0].started_at == datetime.fromisoformat("2026-09-26T11:00:00+00:00")
    request = seen[0]
    assert request.headers["authorization"] == "Bearer " + "k" * 32
    assert request.url.params.get_list("attribute") == ["metadata.llm_id:a:b"]
    assert request.url.params["span_kind"] == "LLM"
    assert request.url.params["name"] == "ChatCompletion"


@pytest.mark.asyncio
async def test_span_reader_turns_a_refused_read_into_a_tracing_refusal() -> None:
    """A Phoenix that refuses the read is a 503 the log screen can word, not an unmapped 500.

    Without an admin secret no bearer is sent, so an auth-enabled Phoenix
    answers 401 - the misconfiguration this refusal exists to surface.
    """
    no_secret = settings.model_copy(
        update={"phoenix_base_url": "http://phoenix.test", "phoenix_admin_secret": None}
    )
    reader = open_phoenix_spans(no_secret)
    assert isinstance(reader, PhoenixSpans)
    assert "authorization" not in reader.client.headers
    reader.client._transport = httpx2.MockTransport(lambda _request: httpx2.Response(401))

    with pytest.raises(TracingUnavailableError):
        await reader.list_spans(span_kind="LLM", attributes={})
    await reader.aclose()


@pytest.mark.asyncio
async def test_a_flush_hands_the_batched_spans_to_the_exporter_now() -> None:
    """A log read right after an action must find its span, not wait for the batch timer.

    Off, the flush is a no-op rather than an error: the preview it follows
    must answer the same with tracing on or off.
    """
    exporter = InMemorySpanExporter()
    provider = TracerProvider()
    provider.add_span_processor(BatchSpanProcessor(exporter, schedule_delay_millis=60_000))
    with provider.get_tracer("t").start_as_current_span("one"):
        pass
    assert exporter.get_finished_spans() == ()

    await SpanFlusher(provider).flush()

    assert [span.name for span in exporter.get_finished_spans()] == ["one"]
    await SpanFlusher(None).flush()
    provider.shutdown()
