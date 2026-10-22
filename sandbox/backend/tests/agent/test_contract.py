"""The agent contract (rule://backend-agent-contract), held over every tool any role is offered.

Clause 1 (input): every tool is typed through, every call its schema does
not admit is refused before it runs, and every condition it is sent is
either taken or refused - none is dropped; a role's answer is held to its
schema as a tool's call is. Clause 2 (answer): every refusal is
registered. Clause 3 (artifact): every answer that takes a screen takes it
whole or refuses it with every reason, placing nothing.

Measured on gemini-3.1-flash-lite, twice in one day: a schema property with no
type (`value: {}`) was filled with a JSON string, and an object with no
properties to name (`props: {"type": "object"}`) with a cut string - four
submits each, no report. A weak model produces what the schema forces and
not what a rule describes, so the schema is the contract: every property
typed and described, an object's properties named or its value a JSON text,
an array's items typed. The tools are read live, as each role builds them,
so a generated schema is held as a hand-written one is.
"""

from __future__ import annotations

import json
from types import SimpleNamespace
from typing import Any, cast

import pytest
from langchain.agents.middleware import ModelRequest, ModelResponse
from langchain.agents.middleware.types import ToolCallRequest
from langchain_core.messages import AIMessage, ToolMessage
from langchain_core.tools import BaseTool
from opentelemetry.sdk.trace import TracerProvider

from app.agent.harness.answer import REFUSALS
from app.agent.harness.guards import CheckedAnswer, TypedArguments
from app.agent.harness.role import Answer
from app.agent.reads.api import AgentApi
from app.agent.reads.entity import ROLE_SYMBOLS, EntityCatalog
from app.agent.reads.executor import Executor, TurnContext
from app.agent.reads.store import ToolStore
from app.agent.reads.toolkit import Toolkit
from app.agent.roles.chat import REPORT_TOOL_NAME, _report_schema, _screen_answer
from app.agent.roles.report import ReportDesk
from app.agent.screen.catalog import describe_tool
from app.agent.screen.place import Screen
from app.agent.tools.library import TOOLS
from app.main import app
from app.models.component import Component


CATALOG = [
    Component(code="Table", kind="PRIMITIVE", description="표", props_schema={}, slots=[]),
    Component(
        code="Stack", kind="PRIMITIVE", description="쌓기", props_schema={}, slots=["default"]
    ),
]


def _toolkit(factory) -> Toolkit:
    tracer = TracerProvider().get_tracer("t")
    context = TurnContext(user_id="u", conversation_id="c", turn_id="t", token="")
    executor = Executor(TOOLS, ToolStore(None), AgentApi(app), tracer, context)
    return Toolkit(executor, stream=False)


def _tools(factory) -> list[BaseTool]:
    """Every tool a role is offered: the reads and the catalog's describe."""
    return [*_toolkit(factory).tools(), describe_tool(CATALOG)]


def _answers(factory) -> list[Answer]:
    """Every role's answer: the chat's screen and the report's submit."""
    tracer = TracerProvider().get_tracer("t")
    toolkit = _toolkit(factory)
    screen = Screen({component.code: component for component in CATALOG}, tracer, toolkit.state)
    return [ReportDesk(CATALOG, tracer, toolkit).answer(), _screen_answer(screen, toolkit)]


def _schemas(factory) -> dict[str, dict[str, Any]]:
    """Each tool's and answer's argument schema by name, the chat's `request_report` beside."""
    schemas: dict[str, dict[str, Any]] = {}
    for tool in _tools(factory):
        schema = tool.args_schema if isinstance(tool.args_schema, dict) else None
        if schema is None:
            schema = tool.args_schema.model_json_schema()  # type: ignore[union-attr]
        schemas[tool.name] = schema
    for answer in _answers(factory):
        schemas[answer.name] = answer.schema
    schemas[REPORT_TOOL_NAME] = _report_schema(["title"])
    return schemas


async def _answered(answer: Answer, args: dict[str, Any]) -> dict[str, Any]:
    """What a model call answering `args` is told, through the guard every answering role has."""
    reply = AIMessage(content="", tool_calls=[{"name": answer.name, "args": args, "id": "c"}])

    async def model(_request: ModelRequest) -> ModelResponse:
        return ModelResponse(result=[reply])

    request = cast(
        "ModelRequest",
        SimpleNamespace(response_format=answer.strategy, tools=[], state={"messages": []}),
    )
    offered = CheckedAnswer(answer, lambda _state: frozenset({answer.name}))
    response = await offered.awrap_model_call(request, model)
    return json.loads(str(response.result[-1].content))


def _problems(path: str, schema: dict[str, Any]) -> list[str]:
    """Why one property schema is not typed through, each with its path."""
    problems: list[str] = []
    nullable = any("type" in one for one in schema.get("anyOf", []))
    typed = "type" in schema or "enum" in schema or nullable
    if not typed:
        problems.append(f"{path}: no type")
    if not schema.get("description") and not path.endswith("[]"):
        problems.append(f"{path}: no description")
    if schema.get("type") == "object" and not schema.get("properties"):
        problems.append(f"{path}: an object with no properties - name them, or take a JSON text")
    for name, inner in (schema.get("properties") or {}).items():
        problems.extend(_problems(f"{path}.{name}", inner))
    if schema.get("type") == "array":
        items = schema.get("items")
        if not isinstance(items, dict):
            problems.append(f"{path}: an array with untyped items")
        else:
            problems.extend(_problems(f"{path}[]", items))
    return problems


@pytest.mark.asyncio
async def test_every_tool_a_role_is_offered_is_typed_through(factory) -> None:
    """No property without a type or a description, no open object, no untyped array."""
    problems: list[str] = []
    for tool_name, schema in _schemas(factory).items():
        for name, inner in (schema.get("properties") or {}).items():
            problems.extend(_problems(f"{tool_name}.{name}", inner))
    assert problems == []


def test_a_refusal_is_a_registered_code_and_says_what_its_fields_carry() -> None:
    """Every code declares its `problems` and `options` (the gate allows no other)."""
    for code, (problems, options) in REFUSALS.items():
        assert code == code.lower() and "_" in code
        assert problems or options, f"{code} says neither what problems nor options carry"


@pytest.mark.asyncio
async def test_every_answer_that_takes_a_screen_takes_it_whole_or_not_at_all(factory) -> None:
    """A tree with a child never sent, an unnamed element, a root no element, or a loop is refused.

    Measured on oMLX Qwen3.6-35B: a report of eight containers whose sixteen
    children were never sent was stored as SUCCEEDED, and three chat screens
    were a root `Stack` alone. An answer is a screen's by its `elements`
    argument, so one added later is held here without being listed. The tree
    has two tops, so no single outermost element stands in for the root.
    """
    screens = [a for a in _answers(factory) if "elements" in a.schema.get("properties", {})]
    shell = [
        {"id": "s", "type": "Stack", "props": "{}", "children": ["h"]},
        {"id": "x", "type": "Stack", "props": "{}"},
    ]
    sent = {"title": "t", "root": "top", "elements": shell}
    answers = {}
    for screen in screens:
        named = screen.schema["properties"]
        args = {key: value for key, value in sent.items() if key in named}
        answers[screen.name] = await _answered(screen, args)

    unnamed = "어느 요소의 children 에도 없다 - 그리려면 root 아래 요소의 children 에 넣는다"
    assert sorted(answers) == ["show_screen", "submit_report"]
    for name, answer in answers.items():
        assert (answer["status"], answer["error"]["code"]) == ("error", "screen_invalid"), name
        assert answer["error"]["problems"] == [
            "root 'top' 가 elements 에 없다 - root 는 맨 바깥 요소의 id 다",
            "s: children h 가 elements 에 없다 - 자식 요소도 같은 호출에 모두 보낸다",
            f"s: {unnamed}",
            f"x: {unnamed}",
        ], name

    # A loop: drawn, it is drawn forever - measured, a stored answer froze the reader's tab.
    looped = [
        {"id": "a", "type": "Stack", "props": "{}", "children": ["b"]},
        {"id": "b", "type": "Stack", "props": "{}", "children": ["a"]},
    ]
    for screen in screens:
        named = screen.schema["properties"]
        sent = {"title": "t", "root": "a", "elements": looped}
        answer = await _answered(
            screen, {key: value for key, value in sent.items() if key in named}
        )
        assert (answer["status"], answer["error"]["code"]) == ("error", "screen_invalid")
        assert answer["error"]["problems"] == [
            "b: children 의 a 는 자기 자신이거나 위의 요소다 - "
            "children 에는 아래에 그릴 요소만 넣는다"
        ], screen.name


def test_every_condition_is_taken_or_refused_never_dropped() -> None:
    """Two conditions on one column, on every entity: both values reach the tool, or it refuses.

    Measured on oMLX Qwen3.6-35B: two codes `=…000` and `=…001` reached the
    tool as the last alone, answered `ok`, and the count was one code's; and
    `name~=명가` was read as the value `=명가`, matching
    nothing four times running. Operators run together are refused.
    """
    catalog = EntityCatalog(TOOLS)
    dropped: list[str] = []
    for entity in catalog.entities():
        for column in catalog.declared[entity].columns():
            if column.role not in ROLE_SYMBOLS:
                continue  # a role with no operator is no condition column
            operator = ROLE_SYMBOLS[column.role][0]
            where = [f"{column.name}{operator}20250101", f"{column.name}{operator}20250102"]
            routed = catalog.route(entity, {"where": where})
            assert routed is not None
            _tool, arguments, problems, _options = routed
            taken = json.dumps(arguments)
            if not problems and not ("20250101" in taken and "20250102" in taken):
                dropped.append(f"{entity}.{column.name}: {arguments}")
            # Two operators run together is no condition: its value is not `=x`.
            for doubled in ("~=", "=~", "=>", "=<"):
                mangled = catalog.route(entity, {"where": [f"{column.name}{doubled}x"]})
                assert mangled is not None
                if not mangled[2]:
                    dropped.append(f"{entity}.{column.name}{doubled}x taken as {mangled[1]}")
    assert dropped == []


async def test_every_call_its_schema_does_not_admit_is_refused_before_it_runs(factory) -> None:
    """Each hand-written schema, sent every property mistyped: refused by path, never run.

    Measured on oMLX Qwen3.6-35B: an element sent as a string reached the
    screen's placement and the report run died on `'str' object has no
    attribute 'get'`. LangChain checks a model schema, never a JSON one - an
    answer's arguments neither: `response_format` hands a JSON schema's back
    as they came.
    """
    guard = TypedArguments()
    ran: list[str] = []

    def run(request: ToolCallRequest) -> ToolMessage:
        ran.append(request.tool_call["name"])
        return ToolMessage(content="ran", tool_call_id="c")

    def answer(tool: BaseTool, args: dict[str, Any]) -> dict[str, Any]:
        call = {"name": tool.name, "args": args, "id": "c"}
        request = ToolCallRequest(tool_call=call, tool=tool, state={}, runtime=None)  # type: ignore[arg-type]
        return json.loads(str(cast("ToolMessage", guard.wrap_tool_call(request, run)).content))

    def mistyped(schema: dict[str, Any]) -> dict[str, Any]:
        # An object fits no scalar, array or nullable type; an object property gets a number.
        return {
            name: 1 if inner.get("type") == "object" else {"wrong": True}
            for name, inner in schema["properties"].items()
        }

    refusals: dict[str, tuple[dict[str, Any], dict[str, Any]]] = {}
    for tool in _tools(factory):
        if isinstance(tool.args_schema, dict):
            sent = mistyped(tool.args_schema)
            refusals[tool.name] = (sent, answer(tool, sent))
    checked: list[dict[str, Any]] = []
    for role_answer in _answers(factory):

        async def placed(arguments: dict[str, Any]) -> dict[str, Any]:
            checked.append(arguments)
            return {}

        sent = mistyped(role_answer.schema)
        guarded = Answer(role_answer.name, role_answer.description, role_answer.schema, placed)
        refusals[role_answer.name] = (sent, await _answered(guarded, sent))
    for name, (sent, refused) in refusals.items():
        assert refused["error"]["code"] == "tool_arguments_invalid", name
        paths = {problem.split(":")[0] for problem in refused["error"]["problems"]}
        assert {f"$.{key}" for key in sent} <= paths, name
    screen = next(a for a in _answers(factory) if a.name == "show_screen")
    stringly = await _answered(screen, {"title": "t", "root": "s", "elements": ["s"]})
    assert stringly["error"]["problems"] == ["$.elements[0]: object 이어야 한다 - string 를 보냈다"]
    # Measured: the whole array sent as its JSON text. It is read as the array it
    # spells and held to the schema inside; a text that spells none stays a
    # string, refused with the reason, not the value.
    array_text = '[{"id": "s"' + " " * 400 + "}]"
    texted = await _answered(screen, {"title": "t", "root": "s", "elements": array_text})
    assert texted["error"]["problems"] == ["$.elements[0]: 'type' is a required property"]
    cut = await _answered(screen, {"title": "t", "root": "s", "elements": '[{"id": "s"'})
    assert cut["error"]["problems"] == ["$.elements: array 이어야 한다 - string 를 보냈다"]
    assert ran == [] and checked == []
