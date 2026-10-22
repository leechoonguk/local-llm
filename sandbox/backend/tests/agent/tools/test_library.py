"""Every tool declaration, of every tools module, names what really exists.

Read over `app.agent.tools` as a package, so a tools module added later is
held to the same contract without a test of its own (rule://backend-agent).
"""

import importlib
import pkgutil
from typing import get_args, get_origin

import pytest

import app.agent.tools as tools_package
from app.agent.reads.tool import PATH_PARAM, Tool


ALL_TOOLS: list[Tool] = [
    tool
    for module in pkgutil.iter_modules(tools_package.__path__)
    for tool in importlib.import_module(f"{tools_package.__name__}.{module.name}").TOOLS
]
BY_NAME = {tool.name: tool for tool in ALL_TOOLS}


@pytest.mark.parametrize("tool", ALL_TOOLS, ids=lambda tool: tool.name)
def test_every_tool_pages_or_reads_one_object_and_names_fields_its_item_has(tool: Tool) -> None:
    """A tool pages a list or reads one object, and every field it shows is its item's.

    A misspelt field would only fail when the model first binds to it, and a
    default sort the endpoint does not offer would be refused on the first
    call. A bound kind (search, rank) is always a page; a detail never is.
    """
    if tool.kind in ("search", "rank"):
        assert tool.paged, "a bound read is a page"
    if tool.kind == "detail":
        assert not tool.paged, "a detail reads one object"
    if not tool.paged:
        assert tool.sort_query is None and tool.default_sort is None, "one object sorts nothing"
    assert set(tool.shown_fields()) <= set(tool.item_model.model_fields)
    assert tool.kind != "rank" or tool.summary_fields == (), "a rank row is shown whole"
    if tool.default_sort is not None:
        assert tool.default_sort[0] in tool.sort_keys()


@pytest.mark.parametrize("tool", ALL_TOOLS, ids=lambda tool: tool.name)
def test_every_exact_filter_takes_its_values_from_a_declared_source(tool: Tool) -> None:
    """A `list[str]` filter matches whole, and a path id names one row: neither is guessed.

    A guessed value (`효소 스테비아` for the registry's `효소처리스테비아`)
    finds nothing and reads as "none", a guessed id is a 404. Each source names
    a field the tool takes, a declared tool, and a field of that tool's rows;
    an open list's source is one whose values reach the model - a lookup's rows,
    or a bound result's envelope when its summary carries the field (a licence
    from a business search, an allergen name from its ranking's keys).
    """
    taken = set(tool.input_schema()["properties"])
    sources = {source.field: source for source in tool.sources}
    assert set(sources) <= taken, "a source for a field the tool does not take"
    for name in PATH_PARAM.findall(tool.endpoint):
        assert name in sources, f"{name} is a row id but no ValueSource says which result has it"
    fields = tool.filter_model.model_fields
    for name, field in fields.items():
        open_list = get_origin(field.annotation) is list and get_args(field.annotation) == (str,)
        if open_list:
            assert name in sources, f"{name} is matched whole but no ValueSource says where from"
    for source in tool.sources:
        answering = BY_NAME[source.tool]
        assert source.value in answering.item_fields()
        if source.field in fields and get_origin(fields[source.field].annotation) is list:
            reached = answering.kind == "lookup" or source.value in answering.shown_fields()
            assert reached, f"{source.field}'s values never reach the model"


@pytest.mark.parametrize(
    "tool", [tool for tool in ALL_TOOLS if tool.kind == "rank"], ids=lambda tool: tool.name
)
def test_a_rank_row_is_a_key_and_a_number(tool: Tool) -> None:
    """A ranking is plotted or listed as `key` against a number - a chart needs both axes."""
    fields = tool.item_model.model_fields
    assert "key" in fields
    assert any(field.annotation in (int, float) for field in fields.values())


def test_tool_names_are_unique() -> None:
    """The model calls a tool by name; two with one name make one unreachable."""
    assert len(BY_NAME) == len(ALL_TOOLS)
