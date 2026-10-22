# ============================================================
# Imports
# ============================================================

from __future__ import annotations

from datetime import datetime
from typing import Any, Literal, Self
from uuid import UUID

from jsonschema import Draft202012Validator
from jsonschema.exceptions import SchemaError
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.core.tracing import SpanStatus, TracedSpan
from app.core.widths import ROW_CODE_LENGTH
from app.models.component import Component


# ============================================================
# Constants
# ============================================================

CATALOG_DESCRIPTION_MAX_LENGTH = 1024
ACCEPTS_MAX_LENGTH = 128

# The two keys a template value may hold instead of a value, in json-render's
# spec: a binding into the turn's state, read at render (`{"$state": "/r1/total"}`),
# and a composite's prop, filled at expansion (`{"$param": "rows"}`).
BINDING_KEY = "$state"
PARAM_KEY = "$param"

# A component's code is its json-render type name: it starts like a React
# component. Hyphens are allowed for composites, which the browser never looks
# up (they are expanded server-side) - the primitives the registry keys by are
# seeded PascalCase.
TYPE_NAME_PATTERN = r"^[A-Z][A-Za-z0-9-]*$"

#: `ck_component_kind` - who owns the rendering.
ComponentKind = Literal["PRIMITIVE", "COMPOSITE"]


# ============================================================
# Classes
# ============================================================


class ComponentBase(BaseModel):
    """The fields every direction shares - without rules, so an old row stays readable."""

    model_config = ConfigDict(extra="forbid")

    code: str
    kind: ComponentKind
    description: str
    props_schema: dict[str, Any]
    slots: list[str] = Field(default_factory=list)
    spec: dict[str, Any] | None = None
    accepts: str | None = None
    enabled: bool = True


class ComponentCreateRequest(ComponentBase):
    """A composite an operator adds. Its schema and template are checked here.

    Composites only: a primitive is a React component, so it is added with the
    component's file and a seed revision, and `check-frontend-agent-ui` holds
    the two together. Accepted here, a primitive was a row the agent could
    place and nothing could draw. Whether the template's types exist in the
    catalog is the service's question - it needs the table.
    """

    code: str = Field(min_length=1, max_length=ROW_CODE_LENGTH, pattern=TYPE_NAME_PATTERN)
    description: str = Field(min_length=1, max_length=CATALOG_DESCRIPTION_MAX_LENGTH)
    accepts: str | None = Field(default=None, max_length=ACCEPTS_MAX_LENGTH)

    @field_validator("props_schema")
    @classmethod
    def _check_props_schema(cls, value: dict[str, Any]) -> dict[str, Any]:
        problem = _schema_problem(value)
        if problem is not None:
            raise ValueError(problem)
        return value

    @field_validator("spec")
    @classmethod
    def _check_spec(cls, value: dict[str, Any] | None) -> dict[str, Any] | None:
        problem = None if value is None else _spec_problem(value)
        if problem is not None:
            raise ValueError(problem)
        return value

    @model_validator(mode="after")
    def _check_composite(self) -> Self:
        """The vocabulary stays the column's; this door takes a COMPOSITE, with its template."""
        if self.kind != "COMPOSITE":
            raise ValueError("a PRIMITIVE is added with its component and a seed revision")
        if self.spec is None:
            raise ValueError("a COMPOSITE carries its template (spec)")
        return self


class ComponentCreateInternal(ComponentBase):
    created_by: str


class ComponentReadResponse(ComponentBase):
    model_config = ConfigDict(from_attributes=True, extra="forbid")

    id: UUID
    created_by: str | None = None
    updated_by: str | None = None
    created_at: datetime
    updated_at: datetime
    version: int


class ComponentUpdateRequest(BaseModel):
    """Every field optional, except `code` and `kind`: the type name and its owner are identity.

    A primitive's `props_schema`, `slots` and `spec` are the registry's, not the
    operator's - the service refuses them, since the React component would not
    follow an edit made here.
    """

    model_config = ConfigDict(extra="forbid")

    description: str | None = Field(
        default=None, min_length=1, max_length=CATALOG_DESCRIPTION_MAX_LENGTH
    )
    props_schema: dict[str, Any] | None = None
    slots: list[str] | None = None
    spec: dict[str, Any] | None = None
    accepts: str | None = Field(default=None, max_length=ACCEPTS_MAX_LENGTH)
    enabled: bool | None = None

    @field_validator("props_schema")
    @classmethod
    def _check_props_schema(cls, value: dict[str, Any] | None) -> dict[str, Any] | None:
        problem = None if value is None else _schema_problem(value)
        if problem is not None:
            raise ValueError(problem)
        return value

    @field_validator("spec")
    @classmethod
    def _check_spec(cls, value: dict[str, Any] | None) -> dict[str, Any] | None:
        problem = None if value is None else _spec_problem(value)
        if problem is not None:
            raise ValueError(problem)
        return value


class ComponentUpdateInternal(ComponentUpdateRequest):
    updated_by: str


class ComponentPreviewRequest(BaseModel):
    """The props to render the component with once, as the agent would pass them."""

    model_config = ConfigDict(extra="forbid")

    props: dict[str, Any] = Field(default_factory=dict)


class ComponentPreviewResponse(BaseModel):
    """A flat json-render spec of primitives only - what the browser is ever sent."""

    model_config = ConfigDict(extra="forbid")

    root: str
    elements: dict[str, dict[str, Any]]


class ComponentUseResponse(BaseModel):
    """One traced expansion of the component, read back from Phoenix."""

    model_config = ConfigDict(extra="forbid")

    id: str
    trace_id: str
    started_at: datetime
    duration_ms: int
    status: SpanStatus

    @classmethod
    def from_span(cls, span: TracedSpan) -> ComponentUseResponse:
        """One `component.expand` span as a log row."""
        return cls(
            id=span.span_id,
            trace_id=span.trace_id,
            started_at=span.started_at,
            duration_ms=int((span.ended_at - span.started_at).total_seconds() * 1000),
            status=span.status,
        )


# ============================================================
# Functions
# ============================================================


def to_read(component: Component) -> ComponentReadResponse:
    return ComponentReadResponse.model_validate(component)


def to_read_list(components: list[Component]) -> list[ComponentReadResponse]:
    return [to_read(component) for component in components]


def _schema_problem(value: dict[str, Any]) -> str | None:
    """Why `value` is no object JSON Schema the props can be checked against, or None."""
    try:
        Draft202012Validator.check_schema(value)
    except SchemaError as exc:
        return f"props_schema is no JSON Schema: {exc.message}"
    if value.get("type") != "object":
        return 'props_schema describes an object ("type": "object")'
    return None


def _spec_problem(value: dict[str, Any]) -> str | None:
    """Why `value` is no flat json-render spec (a root naming a typed element), or None."""
    root = value.get("root")
    elements = value.get("elements")
    if not isinstance(root, str) or not isinstance(elements, dict) or root not in elements:
        return "spec needs a string root that names one of its elements"
    for element_id, element in elements.items():
        if not isinstance(element, dict) or not isinstance(element.get("type"), str):
            return f"spec element {element_id!r} has no type"
    return None
