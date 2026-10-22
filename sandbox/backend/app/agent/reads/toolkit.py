# ============================================================
# Imports
# ============================================================

from __future__ import annotations

from collections.abc import Iterable
from typing import Any

from langchain_core.tools import BaseTool, StructuredTool
from langgraph.config import get_stream_writer

from app.agent.harness.answer import (
    ARGUMENTS_INVALID_CODE,
    UNKNOWN_ENTITY_CODE,
    UNKNOWN_REF_CODE,
    answered,
    dumps,
    hand_back,
    refused,
)
from app.agent.reads.entity import (
    ENTITIES_DESCRIPTION,
    ENTITIES_TOOL_NAME,
    FACETS_DESCRIPTION,
    FACETS_TOOL_NAME,
    QUERY_DESCRIPTION,
    QUERY_TOOL_NAME,
    RELATED_DESCRIPTION,
    RELATED_TOOL_NAME,
    EntityCatalog,
)
from app.agent.reads.executor import (
    Executor,
    bound_answer,
    read_answer,
    state_value,
    without_page,
)
from app.agent.reads.tool import PAGING_ARGUMENTS, Tool
from app.agent.registry import DOMAIN
from app.agent.screen.spec import STATE_PREFIX, Patch
from app.engine.glossary import LABELS, VALUE_LABELS
from app.engine.query import DAY_FORMAT, FACETS, WHERE, Entity, today_kst


# ============================================================
# Constants
# ============================================================

#: The tool a model calls to read values out of a result it was handed by ref.
INSPECT_TOOL_NAME = "inspect_ref"

# How many items an inspect shows the model when it names no limit.
INSPECT_DEFAULT_LIMIT = 5

INSPECT_DESCRIPTION = (
    "앞서 부른 툴 결과(ref)의 행을 몇 개 직접 본다. 문장에 값을 써야 하거나 다음 호출에 "
    "결과의 값이 필요할 때만 쓴다. 화면에 보여주는 것은 ref 를 $state 로 묶으면 된다."
)

#: A call's own question - how it ranks and pages, and its number bounds - never
#: carried from the subject into a follow-up: "거기서 제일 많이" asks its own ranking.
UNCARRIED = frozenset({"group_by", "measure", "aggregate", "where", *PAGING_ARGUMENTS})

#: The most groups a partial result's breakdown lists. Measured on "꿀꺽 생맥주
#: 생산량 알려줘": `product_name~꿀꺽` held 28 products, the model read five, and
#: twice wrote "맥주 제품은 없다" - the second time with a note in the same
#: answer telling it the 23 it had not seen might hold one. Counts of the whole
#: result by its kind (식품유형: 맥주 2, …) put the 맥주 in front of it unread.
BREAKDOWN_MAX = 10

#: The fields of a row no reader's table shows: its key beside its label, its id.
UNSHOWN_FIELDS = frozenset({"key", "id"})

#: What the footnote says of rows a newest-first read left out, and of the
#: conditions a follow-up carried from the question before.
LATER_NOTE = (
    "{column}가 오늘({today}) 이후이거나 비어 있는 {count:,}건은 원천 자료의 오기로 보고 뺐다"
)
CARRIED_NOTE = "앞 질문의 조건을 이어 걸었다: {conditions}"
#: Below this share of measured rows the coverage is said.
MEASURED_SAID_BELOW = 0.9
#: The most columns of one read whose coverage is counted - two counts each.
MEASURED_COLUMNS_MAX = 2
MEASURED_NOTE = (
    "{label} 값은 이 조건의 {rows}행 중 {measured}행({share}%)에만 측정됐다 - "
    "나머지는 0이 아니라 미측정이다"
)

INSPECT_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "ref": {"type": "string", "description": "툴 응답의 ref (예: r1)"},
        "limit": {
            "type": "integer",
            "minimum": 1,
            "maximum": 10,
            "default": 5,
            "description": "볼 행 수 - 최대 10",
        },
    },
    "required": ["ref"],
}


# ============================================================
# Classes
# ============================================================


class Toolkit:
    """The declared tools as LangChain tools over one executor - what a deep agent is handed.

    A call is filed under the next free ref of the conversation (`r1`, `r2`,
    ...), and its page goes to the screen as a `/state/<ref>` patch through the
    graph's stream writer - never into the model's context. The model is
    answered in the one shape (rule://backend-agent, One Answer Shape): for a
    bound read the counts, the row's fields and a few summary rows, which is
    enough to bind the page by ref and to say how many there were. That split
    is the bind mode.

    Every page is also kept in `state` (ref -> what `/state/<ref>` holds) and
    every call's record in `answers`, in the order the calls ended: a report
    run reads both - the state becomes the report's data, the records its
    step log. An answer given under a `task` call is also its hand-back's
    (`hand_back`). The chat streams each patch as it lands (`stream=True`); a
    report run has no one to stream to.
    """

    @property
    def subject(self) -> dict[str, Any]:
        """This turn's conditions, over the earlier subject's when the turn continues it.

        What a continuing call is run with.
        """
        return {**(self.earlier if self.follows else {}), **self.asked}

    @property
    def next_subject(self) -> dict[str, Any]:
        """What the next turn comes in with: this turn's subject once a bound call set it.

        A turn that bound nothing - a greeting, a refused read - leaves the
        conversation on the subject it came in with.
        """
        return self.subject if self.moved else self.earlier

    def __init__(self, executor: Executor, *, stream: bool) -> None:
        self.executor = executor
        self.calls = 0
        self.stream = stream
        # Every result the conversation named, ref -> call id: the ones it came
        # in with (`resume`) and this run's. The graph's state keeps them
        # (`ConversationMemory`); the bodies stay in the tool store.
        self.refs: dict[str, str] = {}
        self.state: dict[str, dict[str, Any]] = {}
        # The refs a lookup or detail answered - their values went to the model,
        # nothing to the screen, so nothing can bind them.
        self.read: set[str] = set()
        # What the server did to a call the model did not ask for, by ref -
        # each a sentence the footnote says (`footnote`).
        self.notes: dict[str, list[str]] = {}
        self.answers: list[dict[str, Any]] = []
        self.entities = EntityCatalog(executor.tools.values())
        # The subject the conversation came into this turn with (`resume`), the
        # conditions this turn's bound calls set (`moved` once one has), and
        # whether the turn continues the earlier one - which any of its calls
        # saying so decides: a question is one subject, and a lookup that finds
        # the company the reader picked ("대평") opens nothing new inside it
        # (measured: such a lookup was sent `continues=false`, and the 식품유형
        # the list was about was gone by the next call).
        self.earlier: dict[str, Any] = {}
        self.asked: dict[str, Any] = {}
        self.follows = False
        self.moved = False

    def resume(self, refs: dict[str, str], subject: dict[str, Any]) -> None:
        """Come in with the refs and the subject the conversation left, numbering after them.

        Merged, never replaced: a collector resumes over the planner's state
        while another collector's reads are filed in the same toolkit.
        """
        self.refs = {**refs, **self.refs}
        numbers = (int(ref[1:]) for ref in self.refs if ref[1:].isdigit())
        self.calls = max(self.calls, *numbers, 0)
        if not self.earlier:
            self.earlier = dict(subject)

    def tools(self) -> list[BaseTool]:
        """The declared tools no entity stands for, the entities' four, and `inspect_ref`."""
        return [
            *(self._declared(tool) for tool in self._offered()),
            StructuredTool.from_function(
                coroutine=self._query,
                name=QUERY_TOOL_NAME,
                description=QUERY_DESCRIPTION,
                args_schema=self.entities.query_schema(),
            ),
            StructuredTool.from_function(
                coroutine=self._related,
                name=RELATED_TOOL_NAME,
                description=RELATED_DESCRIPTION,
                args_schema=self.entities.related_schema(),
            ),
            StructuredTool.from_function(
                coroutine=self._facets,
                name=FACETS_TOOL_NAME,
                description=FACETS_DESCRIPTION,
                args_schema=self.entities.facets_schema(),
            ),
            StructuredTool.from_function(
                coroutine=self._describe,
                name=ENTITIES_TOOL_NAME,
                description=ENTITIES_DESCRIPTION,
                args_schema=self.entities.describe_schema(),
            ),
            StructuredTool.from_function(
                coroutine=self._inspect,
                name=INSPECT_TOOL_NAME,
                description=INSPECT_DESCRIPTION,
                args_schema=INSPECT_SCHEMA,
            ),
        ]

    def names(self) -> list[str]:
        return [
            *(tool.name for tool in self._offered()),
            QUERY_TOOL_NAME,
            RELATED_TOOL_NAME,
            FACETS_TOOL_NAME,
            ENTITIES_TOOL_NAME,
            INSPECT_TOOL_NAME,
        ]

    def refused_subject(self, offered: str, entity: str, where: list[str]) -> str | None:
        """Why a subject is no query this catalog answers, as `offered`'s refusal - or None.

        A report's subject is stated as a `query_entity` call is, so it is
        checked as one: an entity there is, and each condition on a column
        that entity takes with an operator its role takes.
        """
        routed = self.entities.route(entity, {"where": where})
        if routed is None:
            return self._unknown(offered, entity)
        _tool, _flat, problems, options = routed
        if problems:
            refusal = refused(offered, ARGUMENTS_INVALID_CODE, problems=problems, options=options)
            return dumps(refusal)
        return None

    async def recall(self, refs: Iterable[str]) -> None:
        """Bring the results earlier turns bound under `refs` into this turn's state.

        A turn's screen is drawn over its own state, and a reopened conversation
        draws each message over the state it was filed with. Measured: a turn
        that inspected an earlier turn's `r7` and bound it filed `state: {}`,
        and its KeyValue and List read "—" and nothing. A ref the conversation
        never named, or whose result the store no longer holds, stays out, and
        the screen refuses its binding; a lookup's ref joins `read`, whose
        values were never a screen's.
        """
        for ref in sorted(set(refs) & self.refs.keys() - self.state.keys() - self.read):
            envelope = await self.executor.recall(ref, self.refs[ref])
            if envelope is None:
                continue
            if not self._drawn(self.executor.tools[envelope["tool"]]):
                self.read.add(ref)
                continue
            self._bind(ref, envelope)

    def footnote(self) -> str | None:
        """What a reader must be told of the results this turn holds, said by the server.

        A ranking with no year condition is a sum over the years it spans, and a
        tool's `notes` say what its rows leave out. Measured on oMLX
        Qwen3.6-35B-A3B: handed both in the answer it read (`years`, `notes`),
        the model wrote "총 308톤" and said neither - and a reader who checked
        the portal took the total for a hallucination. So the answer states them
        itself, once per screen, whatever the model wrote. And whatever the
        screen binds: a Text that retypes a ranking's total binds nothing, and
        the reader still needs the years - measured on production-followup,
        one of two runs.

        And what the server did that nobody asked: rows a newest-first read
        left out as dated after today, and the conditions a follow-up carried
        from the question before (`notes`) - measured, a default narrowing
        nobody stated answered 187 recalls of 380 (`_whole_flags`).
        """
        said: list[str] = []
        for ref in sorted({*self.state, *self.notes}):
            said.extend(self.notes.get(ref, ()))
            held = self.state.get(ref, {})
            years = held.get("data", {}).get("years")
            if years:
                first, last = years
                span = f"{first}년" if first == last else f"{first}~{last}년 누적"
                said.append(f"집계 기간 {span}")
            tool = self.executor.tools.get(held.get("query", {}).get("tool", ""))
            said.extend(tool.notes if tool is not None else ())
        unique = list(dict.fromkeys(said))
        return f"※ {' · '.join(unique)}" if unique else None

    def last_drawn(self, count: int) -> list[tuple[str, list[dict[str, str]], str]]:
        """The newest `count` bound results holding rows, oldest first: ref, columns, conditions.

        What a turn that ended with no answer shows in its place (`chat._unanswered_screen`):
        the columns are the fields its envelope showed the model (a ranking's
        whole row, a page's summary), each under its glossary label, and the
        conditions are said in the reader's words.
        """
        held = [(ref, value) for ref, value in self.state.items() if _rows(value)]
        held.sort(key=lambda pair: int("".join(filter(str.isdigit, pair[0])) or 0))
        drawn: list[tuple[str, list[dict[str, str]], str]] = []
        for ref, value in held[-count:]:
            query = value.get("query") or {}
            tool = self.executor.tools.get(query.get("tool", ""))
            first = _rows(value)[0]
            asked_by = query.get("arguments") or {}
            shown_by = tool.shown_fields(asked_by) if tool else ()
            shown = [field for field in shown_by if field in first]
            fields = [field for field in shown or list(first) if field not in UNSHOWN_FIELDS]
            columns = [{"key": field, "label": LABELS.get(field, field)} for field in fields]
            asked = set_arguments(asked_by)
            said = {name: each for name, each in asked.items() if name not in UNCARRIED}
            drawn.append((ref, columns, _conditions(said)))
        return drawn

    def _bind(self, ref: str, envelope: dict[str, Any]) -> None:
        """Put a bound result in the state, and on the screen's wire when the turn streams."""
        self.state[ref] = state_value(envelope)
        if self.stream:
            get_stream_writer()(Patch(op="add", path=f"{STATE_PREFIX}{ref}", value=self.state[ref]))

    def _drawn(self, tool: Tool) -> bool:
        """Whether a tool's page goes to the screen: a bound read, or a lookup of an entity's rows.

        The 원재료 registry's list is a lookup - its names are the next call's
        exact filter, so the model reads them - and its rows are the registry's
        own. Measured on "sugar 원재료 코드 알려줘": read only, the codes could
        go in no table (a table's rows are a result's alone, the screen said)
        and could not be bound either (the ref was on no screen), and five
        screens were refused before the turn ran out.
        """
        return tool.bound() or tool.name in self.executor.records

    def _offered(self) -> list[Tool]:
        concrete = self.entities.concrete()
        return [tool for tool in self.executor.tools.values() if tool.name not in concrete]

    def _declared(self, tool: Tool) -> BaseTool:
        async def run(**arguments: Any) -> str:
            return await self._call(tool, arguments, tool.name)

        return StructuredTool.from_function(
            coroutine=run,
            name=tool.name,
            description=tool.description(),
            args_schema=tool.input_schema(self.entities.aliases()),
        )

    async def _call(
        self,
        tool: Tool,
        arguments: dict[str, Any],
        offered: str,
        *,
        continues: bool = False,
        carried: dict[str, Any] | None = None,
    ) -> str:
        """Run one declared tool under the next ref; `offered` is the name the model called.

        A bound result that found rows adds its own conditions to the turn's,
        and one that `continues` makes the turn continue the earlier subject. A
        read that found none is a dead end, not the subject: measured, a
        `business_state~경기도` that matched nothing was carried into the
        follow-up and read it empty too.
        """
        self.calls += 1
        ref = f"r{self.calls}"
        if not tool.bound():
            # A lookup or detail: the values go to the model, and a page of an
            # entity's rows to the screen too.
            envelope = await self.executor.call(tool.name, arguments, mode="inspect", ref=ref)
            self._named(ref, envelope)
            if self._drawn(tool):
                self._bind(ref, envelope)
            else:
                self.read.add(ref)
            self.answers.append(without_page(envelope))
            return self._given(read_answer(envelope, offered))
        envelope = await self.executor.call(tool.name, arguments, mode="bind", ref=ref)
        envelope, arguments = await self._until_today(tool, arguments, envelope, ref)
        self._named(ref, envelope)
        self._bind(ref, envelope)
        self.answers.append(without_page(envelope))
        answer = bound_answer(envelope, offered, tool.item_fields(), tool.notes)
        if envelope["status"] == "ok" and envelope["total"]:
            asked = envelope.get("query", {}).get("arguments", {})
            # The server's own day bound (`_until_today`) is no condition of the subject.
            own = {
                key: value
                for key, value in set_arguments(asked).items()
                if key not in UNCARRIED and not (key.endswith("_to") and value == _today())
            }
            self.asked = {**self.asked, **own}
            self.follows = self.follows or continues
            self.moved = True
            if carried:
                answer["result"]["carried"] = carried
                self.notes.setdefault(ref, []).append(
                    CARRIED_NOTE.format(conditions=_conditions(carried))
                )
            await self._annotate(tool, arguments, envelope, answer)
        return self._given(answer)

    async def _annotate(
        self,
        tool: Tool,
        arguments: dict[str, Any],
        envelope: dict[str, Any],
        answer: dict[str, Any],
    ) -> None:
        """What the server counts beside a bound result that found rows, told the model and kept.

        Each is kept with the page in the state: the screen's prose may say what
        the model was told (`place._counts`).
        """
        ref = envelope["ref"]
        breakdown = await self._breakdown(tool, arguments, envelope)
        if breakdown is not None:
            answer["result"]["breakdown"] = breakdown
            self.state[ref]["breakdown"] = breakdown
        for note, measured in await self._measured(tool, arguments, ref):
            self._noted(answer, ref, note)
            self.state[ref].setdefault("measured", {}).update(measured)

    async def _breakdown(
        self, tool: Tool, arguments: dict[str, Any], envelope: dict[str, Any]
    ) -> dict[str, Any] | None:
        """How a page shown in part splits over the whole result: rows per kind, largest first.

        Only an entity's own page, read in part, of an entity that ranks by a
        kind it reads off its rows (the first group whose values are its
        facets - 식품유형, 업종). One ranking under the page's own conditions;
        a refused or failed one leaves the answer as it was.
        """
        entity = self.entities.rows_of(tool)
        routes = {} if entity is None else self.entities.tools.get(entity.name, {})
        kinds = (
            []
            if entity is None
            else [name for name in entity.groups if entity.column(name).source == FACETS]
        )
        shown_whole = len(envelope["summary"]) >= envelope["total"]
        if shown_whole or not kinds or routes.get("search") is not tool or "rank" not in routes:
            return None
        conditions = {key: value for key, value in arguments.items() if key not in PAGING_ARGUMENTS}
        ranked = await self.executor.call(
            routes["rank"].name,
            {
                **conditions,
                "group_by": kinds[0],
                "sort": "row_count",
                "order": "desc",
                "limit": BREAKDOWN_MAX,
            },
            mode="inspect",
            ref=f"{envelope['ref']}.breakdown",
        )
        items = ranked["data"]["items"] if ranked["status"] == "ok" else []
        rows = {str(row["label"] or row["key"]): row["row_count"] for row in items}
        return {"by": kinds[0], "rows": rows, "kinds": ranked.get("total")} if rows else None

    def _counted(self, tool: Tool, entity: str) -> Tool | None:
        """`entity`'s page tool when `tool` is that entity's own page or ranking, else None."""
        routes = self.entities.tools.get(entity, {})
        search = routes.get("search")
        return search if search is not None and tool in (search, routes.get("rank")) else None

    async def _measured(
        self, tool: Tool, arguments: dict[str, Any], ref: str
    ) -> list[tuple[str, dict[str, dict[str, int]]]]:
        """How many rows carry the numbers a read sorts, measures or narrows by, when too few do.

        Only an entity whose numbers are measured on some rows (`Domain.measured_entities`),
        read by its own page or ranking. Each column counted under the read's
        other conditions - its own `where` clause off - with and without a
        value; a share at or above `MEASURED_SAID_BELOW` says nothing, and a
        failed count leaves the column unsaid.
        """
        entity = self.entities.rows_of(tool)
        if entity is None or entity.name not in DOMAIN.measured_entities:
            return []
        search = self._counted(tool, entity.name)
        if search is None:
            return []
        roles = {column.name: column.role for column in entity.columns()}
        clauses = [str(clause) for clause in arguments.get("where") or []]
        named = [arguments.get("sort"), arguments.get("measure"), *map(_where_column, clauses)]
        columns = [name for name in dict.fromkeys(named) if roles.get(str(name)) == "number"]
        conditions = _conditions_of(search, arguments)
        said: list[tuple[str, dict[str, dict[str, int]]]] = []
        for column in columns[:MEASURED_COLUMNS_MAX]:
            kept = [clause for clause in clauses if _where_column(clause) != column]
            asked = f"{ref}.measured.{column}"
            base = {**conditions, "where": kept, "limit": 1}
            whole = await self.executor.call(search.name, base, mode="inspect", ref=asked)
            valued = {**base, "where": [*kept, f"{column}>=0"]}
            held = await self.executor.call(
                search.name, valued, mode="inspect", ref=f"{asked}.held"
            )
            if whole["status"] != "ok" or held["status"] != "ok":
                continue
            rows, measured = whole["total"], held["total"]
            if not rows or measured >= rows * MEASURED_SAID_BELOW:
                continue
            note = MEASURED_NOTE.format(
                label=LABELS.get(column, column),
                rows=f"{rows:,}",
                measured=f"{measured:,}",
                share=round(measured * 100 / rows, 1),
            )
            said.append((note, {column: {"rows": rows, "measured": measured}}))
        return said

    async def _until_today(
        self, tool: Tool, arguments: dict[str, Any], envelope: dict[str, Any], ref: str
    ) -> tuple[dict[str, Any], dict[str, Any]]:
        """A newest-first page that opens on a day after today, read again up to today.

        A day after today is the source's typo: measured on the 품목제조보고
        table, seven reports dated 21030618 led every "가장 최근에 보고된 제품"
        answer over 1.85M rows, and the prompt's rule to bound the day was
        followed in none of the runs that asked. Such rows sort first, so only
        a page whose first row is one is read again - bounded to today, the
        rows it left out counted in the footnote (`notes`). A call that set
        its own upper day is the reader's and is kept.

        The derive job now writes those seven reports' day NULL
        (the derive job's report day), so on the report table this
        is a backstop; it stays for every other day column a page is newest
        first by, none of which the derive bounds.
        """
        bound = _day_bound(tool, self.entities.rows_of(tool), arguments)
        if bound is None or arguments.get(bound) or envelope["status"] != "ok":
            return envelope, arguments
        column = bound.removesuffix("_to")
        items = envelope["data"]["items"]
        first = str(items[0].get(column) or "").replace("-", "") if items else ""
        if first <= _today():
            return envelope, arguments
        bounded = {**arguments, bound: _today()}
        again = await self.executor.call(tool.name, bounded, mode="bind", ref=ref)
        count = envelope["total"] - again.get("total", envelope["total"])
        if count > 0:
            words = LABELS.get(column, column)
            note = LATER_NOTE.format(column=words, today=today_kst().isoformat(), count=count)
            self.notes.setdefault(ref, []).append(note)
        return again, bounded

    def _named(self, ref: str, envelope: dict[str, Any]) -> None:
        """Name a call's result `ref` in the conversation - a refused call filed none."""
        if "call_id" in envelope:
            self.refs[ref] = envelope["call_id"]

    def _given(self, answer: dict[str, Any]) -> str:
        """An answer handed to the model, kept for the hand-back of the `task` it ran under."""
        hand_back(answer)
        return dumps(answer)

    def _noted(self, answer: dict[str, Any], ref: str, note: str) -> None:
        """A sentence the server says of one result: in the model's answer and the footnote."""
        result = answer["result"]
        result["notes"] = [*result.get("notes", ()), note]
        self.notes.setdefault(ref, []).append(note)

    async def _query(self, entity: str, continues: bool = False, **arguments: Any) -> str:
        """One entity's page or ranking; a call that `continues` the subject is run with it.

        Measured on conversation fc972aed and three of four local runs of it:
        asked "거기서 제일 많이 생산하는거" after a list by 업체 and 식품유형, the
        model re-wrote the 업체 and dropped the 식품유형. The model now says only
        whether the question continues; the server carries each condition of
        the subject this entity takes and the call did not set, and says so
        (`carried`).
        """
        routed = self.entities.route(entity, arguments)
        if routed is None:
            return self._unknown(QUERY_TOOL_NAME, entity)
        tool, flat, problems, options = routed
        if problems:
            # Refused before it runs, with each condition's reason and what it
            # may be instead - the model corrects the call rather than reading
            # an answer to another question.
            refusal = refused(
                QUERY_TOOL_NAME, ARGUMENTS_INVALID_CODE, problems=problems, options=options
            )
            return dumps(refusal)
        carried = {}
        if continues:
            fields = tool.filter_model.model_fields
            carried = {
                key: value
                for key, value in {**self.earlier, **self.asked}.items()
                if key in fields
                and key not in UNCARRIED
                and not set_arguments({key: flat.get(key)})
            }
        return await self._call(
            tool, {**flat, **carried}, QUERY_TOOL_NAME, continues=continues, carried=carried
        )

    async def _related(self, entity: str, id: str, edge: str, **arguments: Any) -> str:  # noqa: A002
        """The rows one row reaches along an edge - bound like a page of the target entity.

        An entity nothing declares is refused as `query_entity` refuses it; an
        edge the entity lacks is refused with the edges it has, each a name to
        send as it is.
        """
        if entity not in self.entities.entities():
            return self._unknown(RELATED_TOOL_NAME, entity)
        edges = self.entities.edge_names(entity)
        routed = self.entities.route_related(entity, edge, {**arguments, "id": id})
        if routed is None:
            refusal = refused(
                RELATED_TOOL_NAME,
                ARGUMENTS_INVALID_CODE,
                problems=[f"edge: {edge} 은 {entity} 의 엣지가 아니다"],
                options=edges,
            )
            return dumps(refusal)
        tool, flat, problems, options = routed
        if problems:
            refusal = refused(
                RELATED_TOOL_NAME, ARGUMENTS_INVALID_CODE, problems=problems, options=options
            )
            return dumps(refusal)
        return await self._call(tool, flat, RELATED_TOOL_NAME)

    async def _facets(self, entity: str) -> str:
        tool = self.entities.facets(entity)
        if tool is None:
            return self._unknown(FACETS_TOOL_NAME, entity)
        return await self._call(tool, {}, FACETS_TOOL_NAME)

    async def _describe(self, entities: list[str]) -> str:
        return dumps(answered(ENTITIES_TOOL_NAME, self.entities.describe(entities)))

    def _unknown(self, offered: str, entity: str) -> str:
        """A refusal naming the entities there are, so the next call picks one."""
        return dumps(
            refused(
                offered,
                UNKNOWN_ENTITY_CODE,
                problems=[f"entity {entity!r} 는 없다"],
                options=self.entities.entities(),
            )
        )

    async def _inspect(self, ref: str, limit: int = INSPECT_DEFAULT_LIMIT) -> str:
        """The rows of a result bound earlier, or the refs there are when `ref` names none."""
        call_id = self.refs.get(ref)
        view = None if call_id is None else await self.executor.inspect(call_id, limit)
        if view is None:
            known = sorted(self.refs)
            return dumps(refused(INSPECT_TOOL_NAME, UNKNOWN_REF_CODE, options=known, ref=ref))
        return dumps(answered(INSPECT_TOOL_NAME, view, ref=ref))


# ============================================================
# Functions
# ============================================================


def _today() -> str:
    return today_kst().strftime(DAY_FORMAT)


def _day_bound(tool: Tool, entity: Entity | None, arguments: dict[str, Any]) -> str | None:
    """The `<day>_to` a page the call asked newest first puts its newest rows first by, or None.

    The call's own sort alone: a page in its default order is a count or a
    list, not "the newest" - measured, bounding it moved "밀가루 쓰는 제품 수"
    from 94,773 to 94,772. It counts when it is a day column, newest first,
    and the route takes the bound.
    """
    sort = arguments.get("sort")
    if entity is None or tool.kind == "rank" or sort is None:
        return None
    roles = {column.name: column.role for column in entity.columns()}
    bound = f"{sort}_to"
    if roles.get(str(sort)) != "date" or (arguments.get("order") or "desc") != "desc":
        return None
    return bound if bound in tool.filter_model.model_fields else None


def _rows(value: dict[str, Any]) -> list[dict[str, Any]]:
    """The rows a bound result's page holds."""
    items = (value.get("data") or {}).get("items") or []
    return [row for row in items if isinstance(row, dict)]


def _conditions(carried: dict[str, Any]) -> str:
    """Conditions in a reader's words: `업종=식품제조가공업, 소재지~경기도`."""
    said = []
    for name, value in carried.items():
        values = value if isinstance(value, list) else [value]
        labels = VALUE_LABELS.get(name, {})
        words = "·".join(labels.get(str(each), str(each)) for each in values)
        said.append(f"{LABELS.get(name, name)} {words}")
    return ", ".join(said)


def _where_column(clause: str) -> str | None:
    """The column a `where` clause compares, or None."""
    matched = WHERE.match(clause)
    return None if matched is None else matched.group(1)


def _conditions_of(search: Tool, arguments: dict[str, Any]) -> dict[str, Any]:
    """A call's conditions as an entity's page takes them: its filters, never its paging."""
    fields = search.filter_model.model_fields
    return {
        key: value
        for key, value in arguments.items()
        if key in fields and key not in PAGING_ARGUMENTS
    }


def set_arguments(args: dict[str, Any]) -> dict[str, Any]:
    """The arguments a call set - an unset filter is null, an empty list or false on record."""
    return {key: value for key, value in args.items() if value not in (None, [], "", False)}
