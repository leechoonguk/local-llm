# ============================================================
# Imports
# ============================================================

from __future__ import annotations

import copy
from typing import Any

from jsonschema import Draft202012Validator
from openinference.semconv.trace import OpenInferenceSpanKindValues, SpanAttributes
from opentelemetry.trace import Status, StatusCode, Tracer

from app.core.exceptions import COMPONENT_PROPS_INVALID_CODE, ComponentError
from app.models.component import Component
from app.schemas.component import PARAM_KEY, ComponentPreviewResponse


# ============================================================
# Constants
# ============================================================

#: The span every expansion is recorded as; the component's uses log reads it back.
EXPAND_SPAN_NAME = "component.expand"

#: The span attribute that files an expansion under its component row.
COMPONENT_ID_ATTRIBUTE = "agent.component_id"

#: Where an instance's element ids and a template's own ids are joined.
ID_SEPARATOR = "/"


# ============================================================
# Functions
# ============================================================


def expand_component(
    tracer: Tracer, component: Component, props: dict[str, Any], instance_id: str
) -> ComponentPreviewResponse:
    """One placed component as primitives only: the flat spec the browser is sent.

    A primitive is itself - one element. A composite is its template with every
    `{"$param": "<prop>"}` replaced by the prop's value (`"append"` concatenates
    a suffix, for a state path built from a prop); its root takes the instance
    id and every other element is prefixed with it, so two placements of one
    composite never share an element. The props are checked against the component's own
    schema first: a model that invents a prop is refused here, not rendered
    as a blank.
    """
    with tracer.start_as_current_span(
        EXPAND_SPAN_NAME,
        attributes={
            COMPONENT_ID_ATTRIBUTE: str(component.id),
            SpanAttributes.OPENINFERENCE_SPAN_KIND: OpenInferenceSpanKindValues.CHAIN.value,
        },
    ) as span:
        errors = sorted(Draft202012Validator(component.props_schema).iter_errors(props), key=str)
        if errors:
            span.set_status(Status(StatusCode.ERROR, errors[0].message))
            raise ComponentError(
                f"props for {component.code} do not fit its schema: {errors[0].message}",
                COMPONENT_PROPS_INVALID_CODE,
            )
        # Said, not left UNSET: the uses log reads a status, and an unset one
        # read as neither success nor failure for every expansion that worked.
        span.set_status(Status(StatusCode.OK))
        if component.spec is None:
            element = {"type": component.code, "props": props, "children": []}
            return ComponentPreviewResponse(root=instance_id, elements={instance_id: element})
        template = _filled(copy.deepcopy(component.spec), props)
        root = template["root"]
        elements = {
            _scoped(instance_id, root, element_id): _scoped_children(instance_id, root, element)
            for element_id, element in template["elements"].items()
        }
        return ComponentPreviewResponse(root=instance_id, elements=elements)


def _filled(value: Any, props: dict[str, Any]) -> Any:
    """`value` with every `$param` placeholder replaced by the prop it names."""
    if isinstance(value, dict):
        if PARAM_KEY in value:
            filled = props.get(value[PARAM_KEY])
            suffix = value.get("append")
            return filled if suffix is None else f"{filled}{suffix}"
        return {key: _filled(item, props) for key, item in value.items()}
    if isinstance(value, list):
        return [_filled(item, props) for item in value]
    return value


def _scoped(instance_id: str, root: str, element_id: str) -> str:
    """A template id in the instance's id space; the root takes the instance id itself.

    So a parent that lists the instance as a child reaches the expansion with
    no renaming, and the template's other elements cannot collide with another
    placement's.
    """
    if element_id == root:
        return instance_id
    return f"{instance_id}{ID_SEPARATOR}{element_id}"


def _scoped_children(instance_id: str, root: str, element: dict[str, Any]) -> dict[str, Any]:
    """The element with its child references moved into the instance's id space."""
    children = element.get("children", [])
    return {**element, "children": [_scoped(instance_id, root, child) for child in children]}
