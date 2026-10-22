# ============================================================
# Imports
# ============================================================

from __future__ import annotations

import json
from collections.abc import Sequence
from typing import Any

from langchain_core.tools import BaseTool, StructuredTool

from app.agent.harness.answer import answered, dumps
from app.models.component import Component


# ============================================================
# Constants
# ============================================================

# The catalog reaches a model in two halves. The system prompt carries the
# index - each component's code, kind and `description` (when to use it) -
# and this control tool hands over the rest on demand: the props schema, the
# required props and the slots of the components the model is about to place.
# The index stays one line per component however far the catalog grows; the
# schemas are read for the few a screen uses.

#: The tool a model calls for the props and slots of the components it will place.
COMPONENTS_TOOL_NAME = "describe_components"

COMPONENTS_DESCRIPTION = (
    "화면에 놓을 컴포넌트들의 props 스키마·필수 props·slots 를 본다. 화면을 그리기 전에, "
    "쓸 컴포넌트의 code 를 모두 넣어 한 번 부른다 - 데이터 툴과 같은 차례에 함께 부른다. "
    "여기서 받은 props 만 쓴다."
)

DESCRIBE_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "codes": {
            "type": "array",
            "items": {"type": "string"},
            # Measured on gemini-3.1-flash-lite, twice: `["Heading", "Text,Metric,Table"]` -
            # several codes in one string, answered as one unknown code.
            "description": '카탈로그 색인의 code 를 항목마다 하나씩 (예: ["Table", "BarChart"])',
        }
    },
    "required": ["codes"],
}


# ============================================================
# Functions
# ============================================================


def catalog_index(catalog: Sequence[Component]) -> list[str]:
    """The prompt's half of the catalog: one line per component, what it is and when to use it.

    `accepts` stays in the index: it is what makes a composite the choice for
    a result, which the model decides before it asks for any schema. So do the
    required props, names only, one level into a list of objects: measured on
    gemini-3.1-flash-lite, a model that placed a Metric without asking for its
    schema left out `label`, and the element drew an empty caption; told
    `KeyValue` requires `items`, it wrote each item as `key`/`value` and the
    element was refused whole - `items[].label` says what an item needs.
    And the props only a binding fills (`bound`, the row's `readOnly`): the
    screen refuses them written by hand, so the model knows before it writes.
    """
    if not catalog:
        return []
    parts = [
        "## 컴포넌트 카탈로그 (색인)",
        "화면의 type 은 이 code 만 쓴다. "
        f"쓸 컴포넌트의 props·slots 는 {COMPONENTS_TOOL_NAME} 로 본다.",
    ]
    for component in catalog:
        line: dict[str, Any] = {
            "code": component.code,
            "kind": component.kind,
            "description": component.description,
        }
        if required := _required_paths(component.props_schema):
            line["required"] = required
        if bound := _bound_props(component.props_schema):
            line["bound"] = bound
        if component.accepts is not None:
            line["accepts"] = component.accepts
        parts.append(json.dumps(line, ensure_ascii=False))
    return parts


def _required_paths(schema: dict[str, Any]) -> list[str]:
    """The required props, and for a required list of objects its items' required, as paths."""
    paths: list[str] = []
    properties = schema.get("properties") or {}
    for name in schema.get("required") or []:
        paths.append(name)
        items = (properties.get(name) or {}).get("items") or {}
        paths.extend(f"{name}[].{inner}" for inner in items.get("required") or [])
    return paths


def _bound_props(schema: dict[str, Any]) -> list[str]:
    """The props a row marks `readOnly`: a tool result's, filled only by a `$state` binding."""
    properties = schema.get("properties") or {}
    return [name for name, prop in properties.items() if prop.get("readOnly")]


def describe_tool(catalog: Sequence[Component]) -> BaseTool:
    """The control tool over this turn's catalog: the full entry of each code asked for."""
    by_code = {component.code: component for component in catalog}

    async def describe(codes: list[str]) -> str:
        return dumps(answered(COMPONENTS_TOOL_NAME, _described(by_code, codes)))

    return StructuredTool.from_function(
        coroutine=describe,
        name=COMPONENTS_TOOL_NAME,
        description=COMPONENTS_DESCRIPTION,
        args_schema=DESCRIBE_SCHEMA,
    )


def _described(by_code: dict[str, Component], codes: Sequence[str]) -> dict[str, Any]:
    """Each asked code's props, required props and slots; a code the catalog lacks is named.

    An unknown code is answered with the codes there are, so the model's next
    call - or its screen - picks one that draws, rather than a guess.
    """
    components = []
    for code in dict.fromkeys(codes):
        component = by_code.get(code)
        if component is None:
            continue
        components.append(
            {
                "code": component.code,
                "props": component.props_schema.get("properties", {}),
                "required": component.props_schema.get("required", []),
                "slots": component.slots,
            }
        )
    answer: dict[str, Any] = {"components": components}
    unknown = [code for code in dict.fromkeys(codes) if code not in by_code]
    if unknown:
        answer["unknown"] = unknown
        answer["codes"] = sorted(by_code)
    return answer
