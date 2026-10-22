# ============================================================
# Imports
# ============================================================

from __future__ import annotations

import hashlib
import json
import time
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any, Literal
from uuid import uuid4

from openinference.semconv.trace import OpenInferenceSpanKindValues, SpanAttributes
from opentelemetry.trace import Status, StatusCode, Tracer
from pydantic import ValidationError

from app.agent.harness.answer import (
    ARGUMENTS_INVALID_CODE,
    PROBLEM_MAX_CHARS,
    TOOL_FAILED_CODE,
    UNKNOWN_ID_CODE,
    UNKNOWN_TOOL_CODE,
    answered,
    refused,
)
from app.agent.reads.api import AgentApi
from app.agent.reads.entity import EntityCatalog
from app.agent.reads.store import ToolStore
from app.agent.reads.tool import Tool
from app.agent.registry import DOMAIN
from app.core.exceptions import AgentApiError


# ============================================================
# Constants
# ============================================================

#: How a tool was reached (rule://backend-agent, Three Modes).
ToolMode = Literal["bind", "inspect", "action"]

# What an inspect may hand the model at most. A page of 50 wide rows is ~40 KB;
# the model needs the few values its sentence names, not the page.
INSPECT_MAX_ITEMS = 10
INSPECT_MAX_CHARS = 6000

# How many items the summary in an envelope lists.
SUMMARY_MAX_ITEMS = 5

# The code an envelope carries when the model sent arguments the tool refuses,

# How many refused fields a refusal explains, and how long each explanation may be.
PROBLEMS_MAX = 5

# How many values of one list field a lookup answer shows. A facets object
# holds every option of a select - 20,780 registry names - and the model needs a
# sense of them, not the list: a name is found by fragment through a lookup.
ANSWER_LIST_MAX = 40

# The cuts a list is tried at, longest first, until one item fits the answer's
# budget (`INSPECT_MAX_CHARS`). Measured on oMLX Qwen3.6-35B: three detail
# reads of one product answered ~37k tokens at a 40-entry cut, the prompt went
# from 9.5k to 46.7k tokens, each model call took one to three minutes, and
# the turn ran out its five.
ANSWER_LIST_CUTS = (ANSWER_LIST_MAX, 20, 10, 5, 2, 1)

# What an answer says when the model saw fewer rows than the result holds.
# Measured on a name fragment that answered total 28: the model read the
# first 5, saw none of the kind asked for, and wrote "그런 항목은 없다" while
# two sat in the 23 it never saw. Told only that the rest was
# unseen, it asked again with `limit` 50 - which widens the screen's page, not
# the model's five - and concluded the same. So the note says both: the rest
# is unseen, and only another condition brings it into view.
PARTIAL_NOTE = (
    "전체 {total}건 중 앞 {shown}건만 보였다. 보이지 않은 {rest}건에 찾는 값이 있을 수 있으니 "
    "보인 행에 없다고 '없다'고 답하지 않는다. limit을 늘려도 너에게 보이는 행은 늘지 않는다 - "
    f"찾는 것을 좁히는 조건을 더해({DOMAIN.partial_hint}) 다시 찾는다"
)

# A ranking's group whose rows' `key` is a record's own key: a library code names
# a library, a registry code an entry, a category name a type (which a chooser
# narrows when several types share it). Measured on the chat: a "상위 5곳"
# ranking drew a table of codes with no way to any record. The row's
# `key` is sent under `record_key` beside `record`, so the screen opens the
# group as that record.
RANK_RECORDS = DOMAIN.rank_records


# ============================================================
# Classes
# ============================================================


@dataclass(frozen=True, slots=True)
class TurnContext:
    """Who is asking, in which conversation and turn - every call is filed under these.

    `token` is the asker's bearer: every tool call is one request on the agent
    API made as the asker, so a row the asker may not read is one the tool
    does not read either.
    """

    user_id: str
    conversation_id: str
    turn_id: str
    token: str


class Executor:
    """The one runner of a tool, for every mode - the chat agent, the report agent, a UI action.

    A call returns an **envelope**: `status`, the `call_id`, the `ref` it was
    named, `count`/`total` and a few summary items - and, in `data`, the whole
    page; a list call's also carries `query`, the request the page is one page
    of, so the whole can be read again by it. The envelope is this layer's
    record; the page goes to the browser's state (`state_value`), and the model
    is given one answer of the one shape (`bound_answer` / `read_answer`,
    rule://backend-agent, One Answer Shape).
    That split is the bind mode.
    """

    def __init__(
        self,
        tools: Sequence[Tool],
        store: ToolStore,
        api: AgentApi,
        tracer: Tracer,
        context: TurnContext,
    ) -> None:
        self.tools = {tool.name: tool for tool in tools}
        catalog = EntityCatalog(tools)
        # A value's source named as the model calls it - an entity's own tools
        # are offered as `query_entity`, never by their declared names.
        self.aliases = catalog.aliases()
        # The entity each list's rows are records of, for the request it names.
        self.records = _records(tools, catalog)
        self.store = store
        self.api = api
        self.tracer = tracer
        self.context = context

    async def call(
        self, name: str, arguments: dict[str, Any], *, mode: ToolMode, ref: str
    ) -> dict[str, Any]:
        """Run one tool call under `ref`; the caller names it in the conversation (`Toolkit`)."""
        with self.tracer.start_as_current_span(
            name,
            attributes={
                SpanAttributes.OPENINFERENCE_SPAN_KIND: OpenInferenceSpanKindValues.TOOL.value,
                SpanAttributes.TOOL_NAME: name,
                SpanAttributes.INPUT_VALUE: json.dumps(arguments, ensure_ascii=False, default=str),
                "agent.tool.mode": mode,
                "agent.ref": ref,
                "agent.store": self.store.backend,
            },
        ) as span:
            tool = self.tools.get(name)
            if tool is None:
                span.set_status(Status(StatusCode.ERROR, UNKNOWN_TOOL_CODE))
                return _refused(ref, name, UNKNOWN_TOOL_CODE)
            try:
                filters, paging = tool.parse(arguments)
            except ValidationError as exc:
                span.set_status(Status(StatusCode.ERROR, ARGUMENTS_INVALID_CODE))
                problems = _problems(tool, exc, self.aliases)
                return _refused(ref, name, ARGUMENTS_INVALID_CODE, problems)
            normalised = {**filters.model_dump(mode="json"), **paging}
            args_hash = hashlib.sha256(json.dumps(normalised, sort_keys=True).encode()).hexdigest()
            scope = "global" if tool.scope == "global" else self.context.user_id
            envelope = await self._memoised(tool, scope, args_hash, ref)
            span.set_attribute("agent.memo_hit", envelope is not None)
            if envelope is None:
                try:
                    envelope = await self._run(tool, filters, paging, normalised, ref)
                except AgentApiError as exc:
                    code = _refusal_code(exc)
                    span.set_status(Status(StatusCode.ERROR, code))
                    problems = exc.problems() if code == ARGUMENTS_INVALID_CODE else []
                    return _refused(ref, name, code, problems)
                await self.store.save_memo(scope, name, args_hash, envelope["call_id"])
            if tool.paged:
                envelope["query"] = _query(tool, normalised, self.records.get(tool.name))
            span.set_attribute("agent.call_id", envelope["call_id"])
            # The envelope, never the body: the body is in the store under the call id.
            output = json.dumps(without_page(envelope), default=str)
            span.set_attribute(SpanAttributes.OUTPUT_VALUE, output)
            return envelope

    async def inspect(self, call_id: str, limit: int) -> dict[str, Any] | None:
        """A bounded look at a call's result - the inspect mode; None once the store lost it."""
        result = await self.store.load_result(call_id, self.context.user_id)
        return None if result is None else bounded(result, limit)

    async def recall(self, ref: str, call_id: str) -> dict[str, Any] | None:
        """The envelope of the call `ref` names, while the store keeps it; None after.

        A screen may bind a result an earlier turn bound: the ref names it in
        the conversation, and its page is read back here into this turn's state.
        """
        call = await self.store.load_call(call_id, self.context.user_id)
        result = await self.store.load_result(call_id, self.context.user_id)
        tool = None if call is None else self.tools.get(call["tool"])
        if call is None or tool is None or result is None:
            return None
        envelope = _envelope(tool, call_id, ref, result, call["args"])
        if tool.paged:
            envelope["query"] = _query(tool, call["args"], self.records.get(tool.name))
        return envelope

    async def _memoised(
        self, tool: Tool, scope: str, args_hash: str, ref: str
    ) -> dict[str, Any] | None:
        """The envelope of an earlier call with the same arguments, still fresh, or None."""
        call_id = await self.store.load_memo(scope, tool.name, args_hash)
        if call_id is None:
            return None
        call = await self.store.load_call(call_id, self.context.user_id)
        result = await self.store.load_result(call_id, self.context.user_id)
        if call is None or result is None:
            return None
        return _envelope(tool, call_id, ref, result, call["args"])

    async def _run(
        self,
        tool: Tool,
        filters: Any,
        paging: dict[str, Any],
        normalised: dict[str, Any],
        ref: str,
    ) -> dict[str, Any]:
        """Run the tool as one request on the agent API and keep the call and its page."""
        started = time.perf_counter()
        page = await tool.run(self.api, self.context.token, filters, paging)
        result = page.model_dump(mode="json")
        call_id = str(uuid4())
        await self.store.save_call(
            call_id,
            {
                "tool": tool.name,
                "args": normalised,
                "user_id": self.context.user_id,
                "conversation_id": self.context.conversation_id,
                "turn_id": self.context.turn_id,
                "total": result["total"],
                "duration_ms": int((time.perf_counter() - started) * 1000),
            },
            result,
        )
        return _envelope(tool, call_id, ref, result, normalised)


# ============================================================
# Functions
# ============================================================


def without_page(envelope: dict[str, Any]) -> dict[str, Any]:
    """The envelope without its page - this layer's record of a call, for a span or a step."""
    return {key: value for key, value in envelope.items() if key != "data"}


def bound_answer(
    envelope: dict[str, Any], called: str, fields: list[str], notes: Sequence[str] = ()
) -> dict[str, Any]:
    """What a bound call hands the model: the counts, the row's fields and a few summary rows.

    The page itself is the screen's (`/state/<ref>`). `fields` are the names a
    binding or a table column may use - measured before they were said: a
    report's table named `business_name` and `count` over a ranking whose rows
    carry `key`, `label`, `row_count` and `value`. `notes` are the tool's facts
    about its data (a coverage caveat): said with the result, not only in the
    tool's description, which the model read once and did not repeat.
    """
    if envelope["status"] != "ok":
        return _refusal_answer(envelope, called)
    result: dict[str, Any] = {"total": envelope["total"], "count": envelope["count"]}
    for whole in ("row_total", "years"):
        if envelope.get(whole) is not None:
            result[whole] = envelope[whole]
    result |= {"fields": fields, "summary": envelope["summary"]}
    notes = [*notes, *_partial(len(envelope["summary"]), envelope["total"])]
    if notes:
        result["notes"] = notes
    return answered(called, result, ref=envelope["ref"])


def read_answer(envelope: dict[str, Any], called: str) -> dict[str, Any]:
    """What a lookup or detail call hands the model: the values themselves, bounded.

    The model needs them to write the next call's exact filter or a sentence;
    nothing of them is bound, so nothing else would carry them. Each long list
    in an item is cut to `ANSWER_LIST_MAX` and its length said.
    """
    if envelope["status"] != "ok":
        return _refusal_answer(envelope, called)
    view = bounded(envelope["data"], INSPECT_MAX_ITEMS)
    view["items"] = [_fitted(item) for item in view["items"]]
    notes = _partial(len(view["items"]), view["total"])
    if notes:
        view["notes"] = notes
    return answered(called, view, ref=envelope["ref"])


def _partial(shown: int, total: int | None) -> list[str]:
    """The note a result shown in part carries, or none when the model saw it whole."""
    if total is None or shown >= total:
        return []
    return [PARTIAL_NOTE.format(total=total, shown=shown, rest=total - shown)]


def _refusal_answer(envelope: dict[str, Any], called: str) -> dict[str, Any]:
    """A refused call's envelope as the one shape: its code and what to change."""
    return refused(
        called, envelope["code"], problems=envelope.get("problems", ()), ref=envelope.get("ref")
    )


def bounded(result: dict[str, Any], limit: int) -> dict[str, Any]:
    """A result cut to what an inspect may show: a few items, and a size the prompt affords."""
    items = result["items"][: min(max(limit, 1), INSPECT_MAX_ITEMS)]
    text = json.dumps(items, ensure_ascii=False, default=str)
    truncated = len(items) < len(result["items"]) or len(text) > INSPECT_MAX_CHARS
    while len(text) > INSPECT_MAX_CHARS and len(items) > 1:
        items = items[:-1]
        text = json.dumps(items, ensure_ascii=False, default=str)
    return {"total": result["total"], "items": items, "truncated": truncated}


def state_value(envelope: dict[str, Any]) -> dict[str, Any]:
    """What `/state/<ref>` holds once a call returns - the page, or the refusal's code."""
    if envelope["status"] != "ok":
        return {"status": "error", "code": envelope["code"]}
    # A ranking's whole sits where the envelope showed it - beside `total`, so a
    # binding written off the envelope (`/<ref>/row_total`) reads it. Measured:
    # the model bound `/r1/row_total` off the envelope while the state held it
    # under `data` only, and the bar's whole was nothing.
    return {
        "status": "ok",
        "call_id": envelope["call_id"],
        "count": envelope["count"],
        "total": envelope["total"],
        **({"row_total": envelope["row_total"]} if "row_total" in envelope else {}),
        "data": envelope["data"],
        **({"query": envelope["query"]} if "query" in envelope else {}),
    }


def _query(tool: Tool, normalised: dict[str, Any], record: str | None) -> dict[str, Any]:
    """The request a page is one page of: the declared tool and its arguments, without the size.

    A bound page is at most fifty rows of a result that may hold hundreds of
    thousands; the page's state carries the request, so the whole can be read
    again by it (`POST /<domain>/chat/exports`) - measured: a report asked for
    "every business" of one registry entry had a page and a count, and no way to the rest.

    `record` names the entity each row is (`library_title`), when the rows are
    an entity's own: with the row's `id` it is the record's address, and the
    chat's table opens a row on the screen that entity has. Measured before: an
    answer listing five titles had no way from a row to its record. A ranking
    grouped by a record's key (`RANK_RECORDS`) names the record its rows' `key`
    opens, with `record_key` saying which key it is. The export takes the tool
    and its arguments; the table sends those alone.
    """
    arguments = {key: value for key, value in normalised.items() if key != "limit"}
    query = {"tool": tool.name, "arguments": arguments}
    if record:
        query["record"] = record
    elif tool.kind == "rank" and (group := normalised.get("group_by")) in RANK_RECORDS:
        query["record"] = RANK_RECORDS[str(group)]
        query["record_key"] = group
    return query


def _records(tools: Sequence[Tool], catalog: EntityCatalog) -> dict[str, str]:
    """Each list tool whose rows are an entity's records, with that entity's name.

    An entity's list route and an edge to it answer its rows with their `id`
    (the raw material registry's list is a lookup, and its rows are still raw
    materials); a ranking answers groups, and a route of its own (a product's
    declarations) rows that are no entity's - neither names a record.
    """
    found: dict[str, str] = {}
    for tool in tools:
        entity = catalog.rows_of(tool)
        if entity is not None and tool.paged and tool.kind != "rank":
            found[tool.name] = entity.name
    return found


def _refusal_code(error: AgentApiError) -> str:
    """What the model is told when the agent API refused: an id, the arguments, or the tool.

    A 404 is an id no row has, a 422 arguments the route refuses - the same
    two refusals a call got before the tool ran; anything else (a refused
    bearer, a failing query) is the tool failing, said as that.
    """
    if error.status_code == 404:
        return UNKNOWN_ID_CODE
    if error.status_code == 422:
        return ARGUMENTS_INVALID_CODE
    return TOOL_FAILED_CODE


def _envelope(
    tool: Tool, call_id: str, ref: str, result: dict[str, Any], asked: dict[str, Any]
) -> dict[str, Any]:
    """A call's answer: its counts, a summary of its first rows by the fields shown for the call."""
    shown = tool.shown_fields(asked)
    items = result["items"]
    return {
        "status": "ok",
        "tool": tool.name,
        "call_id": call_id,
        "ref": ref,
        "count": len(items),
        "total": result["total"],
        # A ranking's whole: the rows every group folded, beside its group count.
        **({"row_total": result["row_total"]} if "row_total" in result else {}),
        # The years a ranking with no year condition folded (`RankPage`).
        **({"years": result["years"]} if result.get("years") else {}),
        "summary": [
            {
                **{field: item.get(field) for field in shown},
                **{
                    field: item[field]
                    for field in tool.summary_measures
                    if item.get(field) is not None
                },
            }
            for item in items[:SUMMARY_MAX_ITEMS]
        ],
        "data": result,
    }


def _fitted(item: Any) -> Any:
    """One item with its lists cut at the longest `ANSWER_LIST_CUTS` cut that fits the budget.

    The last cut is kept whatever its size: one entry of each list is the
    least an item can say and still be the item.
    """
    shortened = item
    for cut in ANSWER_LIST_CUTS:
        shortened = _shortened(item, cut)
        if len(json.dumps(shortened, ensure_ascii=False, default=str)) <= INSPECT_MAX_CHARS:
            break
    return shortened


def _shortened(value: Any, cut: int) -> Any:
    """A value with every list longer than `cut` cut, at any depth, its length beside.

    A detail answers one object whose lists nest - a product's 공전 standards
    are types, each with up to 160 inherited clauses - so a cut at the top
    alone let one answer run to tens of kilobytes of the model's context.
    """
    if isinstance(value, list):
        return [_shortened(entry, cut) for entry in value[:cut]]
    if not isinstance(value, dict):
        return value
    shortened: dict[str, Any] = {}
    for field, entry in value.items():
        shortened[field] = _shortened(entry, cut)
        if isinstance(entry, list) and len(entry) > cut:
            shortened[f"{field}__total"] = len(entry)
    return shortened


def _refused(ref: str, tool: str, code: str, problems: list[str] | None = None) -> dict[str, Any]:
    refusal: dict[str, Any] = {"status": "error", "tool": tool, "ref": ref, "code": code}
    if problems:
        refusal["problems"] = problems
    return refusal


def _problems(tool: Tool, exc: ValidationError, aliases: dict[str, str]) -> list[str]:
    """Why the arguments were refused, field by field, as the model can act on.

    Measured: a model handed a row's id parameter a licence number, read a bare
    `tool_arguments_invalid`, and tried the same call again. Each problem
    names the field, what was wrong, and - for a field whose value comes from
    another tool's result - where the right value is.
    """
    sources = {source.field: source for source in tool.sources}
    problems: list[str] = []
    for error in exc.errors()[:PROBLEMS_MAX]:
        field = ".".join(str(part) for part in error["loc"]) or "arguments"
        problem = f"{field}: {error['msg']}"
        source = sources.get(field)
        if source is not None:
            called = aliases.get(source.tool, source.tool)
            problem += f" - {called} 결과의 {source.value} 값을 넣는다"
        problems.append(problem[:PROBLEM_MAX_CHARS])
    return problems
