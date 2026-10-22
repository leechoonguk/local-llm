"""Composite expansion: filled params, scoped ids, children, and the traced span."""

from __future__ import annotations

from uuid import uuid4

import pytest
from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.sdk.trace.export import SimpleSpanProcessor
from opentelemetry.sdk.trace.export.in_memory_span_exporter import InMemorySpanExporter
from opentelemetry.trace import StatusCode

from app.agent.screen.composite import expand_component
from app.core.exceptions import ComponentError
from app.models.component import Component


def _tracer() -> tuple[InMemorySpanExporter, TracerProvider]:
    exporter = InMemorySpanExporter()
    provider = TracerProvider()
    provider.add_span_processor(SimpleSpanProcessor(exporter))
    return exporter, provider


def _composite() -> Component:
    """A card whose title is a prop and whose table rows are bound under a state path prop."""
    return Component(
        id=uuid4(),
        code="RecordCard",
        kind="COMPOSITE",
        props_schema={
            "type": "object",
            "properties": {"title": {"type": "string"}, "source": {"type": "string"}},
            "required": ["title", "source"],
        },
        spec={
            "root": "card",
            "elements": {
                "card": {
                    "type": "Card",
                    "props": {"title": {"$param": "title"}},
                    "children": ["t"],
                },
                "t": {
                    "type": "Table",
                    "props": {
                        "columns": [{"key": "name", "label": "이름"}],
                        "rows": {"$state": {"$param": "source", "append": "/data/items"}},
                    },
                },
            },
        },
    )


def test_a_composite_becomes_scoped_primitives_with_its_params_filled() -> None:
    """Two placements of one composite must not share an element id, and a prop reaches its slot.

    The state path is built from a prop (`append`), which is how a composite is
    pointed at one tool result without knowing its ref in advance.
    """
    exporter, provider = _tracer()
    component = _composite()

    spec = expand_component(
        provider.get_tracer("t"), component, {"title": "부적합", "source": "/sr"}, "el1"
    )

    assert spec.root == "el1"
    assert spec.elements["el1"] == {
        "type": "Card",
        "props": {"title": "부적합"},
        "children": ["el1/t"],
    }
    assert spec.elements["el1/t"]["props"]["rows"] == {"$state": "/sr/data/items"}
    assert spec.elements["el1/t"]["children"] == []
    [span] = exporter.get_finished_spans()
    assert span.name == "component.expand"
    assert span.attributes is not None
    assert span.attributes["agent.component_id"] == str(component.id)
    # The uses log reads this status: UNSET showed a working expansion as undecided.
    assert span.status.status_code is StatusCode.OK
    # The template itself is untouched: the next expansion starts from the same row.
    assert component.spec is not None
    assert component.spec["elements"]["card"]["props"]["title"] == {"$param": "title"}


def test_a_primitive_is_one_element_and_bad_props_are_refused_on_a_failed_span() -> None:
    """A model that invents or omits a prop is refused before the browser sees a blank."""
    exporter, provider = _tracer()
    primitive = Component(
        id=uuid4(),
        code="Text",
        kind="PRIMITIVE",
        props_schema={"type": "object", "required": ["text"]},
        spec=None,
    )

    spec = expand_component(provider.get_tracer("t"), primitive, {"text": "안녕"}, "p")
    assert spec.model_dump() == {
        "root": "p",
        "elements": {"p": {"type": "Text", "props": {"text": "안녕"}, "children": []}},
    }

    with pytest.raises(ComponentError) as raised:
        expand_component(provider.get_tracer("t"), primitive, {}, "p")
    assert raised.value.code == "component_props_invalid"
    assert exporter.get_finished_spans()[-1].status.status_code is StatusCode.ERROR
