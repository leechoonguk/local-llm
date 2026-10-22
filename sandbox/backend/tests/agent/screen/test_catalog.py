"""The catalog's two halves - the prompt's index and the describe tool's schemas."""

from __future__ import annotations

import json

import pytest

from app.agent.screen.catalog import catalog_index, describe_tool
from app.models.component import Component


CATALOG = [
    Component(
        code="Grid",
        kind="PRIMITIVE",
        description="열로 놓는다",
        props_schema={"type": "object", "properties": {"columns": {}}, "required": []},
        slots=["default"],
        accepts=None,
    ),
    Component(
        code="KeyValue",
        kind="PRIMITIVE",
        description="항목·값 쌍",
        props_schema={
            "type": "object",
            "properties": {
                "items": {
                    "type": "array",
                    "items": {
                        "properties": {"label": {}, "value": {}},
                        "required": ["label", "value"],
                    },
                },
                "columns": {"type": "integer"},
            },
            "required": ["items"],
        },
        slots=[],
        accepts=None,
    ),
    Component(
        code="Metric",
        kind="PRIMITIVE",
        description="지표",
        props_schema={
            "type": "object",
            "properties": {"label": {"type": "string"}, "value": {"readOnly": True}},
            "required": ["label", "value"],
        },
        slots=[],
        accepts=None,
    ),
    Component(
        code="RecordTable",
        kind="COMPOSITE",
        description="검사 기록 표",
        props_schema={"type": "object", "properties": {"source": {}}, "required": ["source"]},
        slots=[],
        accepts="LibraryHoldingReadResponse",
    ),
]


def test_the_index_says_what_each_component_is_for_and_no_schema() -> None:
    """One line per component, its required props named to one level; a composite keeps `accepts`.

    A required list of objects names its items' required too: told `items`
    alone, the model wrote each as `key`/`value` and the element was refused.
    A prop only a binding fills is named `bound`, before the model writes one.
    """
    lines = [json.loads(line) for line in catalog_index(CATALOG) if line.startswith("{")]

    assert lines == [
        {"code": "Grid", "kind": "PRIMITIVE", "description": "열로 놓는다"},
        {
            "code": "KeyValue",
            "kind": "PRIMITIVE",
            "description": "항목·값 쌍",
            "required": ["items", "items[].label", "items[].value"],
        },
        {
            "code": "Metric",
            "kind": "PRIMITIVE",
            "description": "지표",
            "required": ["label", "value"],
            "bound": ["value"],
        },
        {
            "code": "RecordTable",
            "kind": "COMPOSITE",
            "description": "검사 기록 표",
            "required": ["source"],
            "accepts": "LibraryHoldingReadResponse",
        },
    ]
    assert catalog_index([]) == []


@pytest.mark.asyncio
async def test_describe_answers_each_asked_code_once_in_the_order_asked() -> None:
    """A repeated code is described once; no `unknown` when every code is in the catalog."""
    answer = json.loads(
        await describe_tool(CATALOG).ainvoke({"codes": ["RecordTable", "Grid", "RecordTable"]})
    )

    assert answer == {
        "status": "ok",
        "tool": "describe_components",
        "ref": None,
        "result": {
            "components": [
                {
                    "code": "RecordTable",
                    "props": {"source": {}},
                    "required": ["source"],
                    "slots": [],
                },
                {"code": "Grid", "props": {"columns": {}}, "required": [], "slots": ["default"]},
            ]
        },
        "error": None,
    }
