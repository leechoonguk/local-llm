# ============================================================
# Imports
# ============================================================

from __future__ import annotations

import json
import re
from collections.abc import Container, Mapping, Sequence
from datetime import date
from typing import Any

from jsonschema import Draft202012Validator
from jsonschema.exceptions import ValidationError
from opentelemetry.trace import Tracer

from app.agent.domain import Fact
from app.agent.harness.answer import UNREAD_CLAIM
from app.agent.registry import DOMAIN
from app.agent.screen.composite import expand_component
from app.agent.screen.spec import ROOT_PATH, STATE_PATH, Patch, element_path
from app.core.exceptions import ComponentError
from app.models.component import Component
from app.schemas.component import BINDING_KEY


# ============================================================
# Constants
# ============================================================

# The page a result binds, and the whole it is a page of: `rows` bound to
# `/<ref>/data/items` is `total` bound to `/<ref>/total` and `query` - the
# request the page is one page of - to `/<ref>/query`.
PAGE_BINDING = re.compile(r"^/(?P<ref>[A-Za-z0-9_]+)/data/items$")
WHOLE_PROPS = ("total", "query")

# A Latin word of the prose. One that is a field's or an entity's own name
# (`library_name`, `library_title`) or a code the screens word (`ACTIVE`,
# `inspection_failure`) is refused with its words (`_named`).
LATIN_WORD = re.compile(r"(?<![A-Za-z0-9_])[A-Za-z][A-Za-z0-9]*(?:_[A-Za-z0-9]+)*(?![A-Za-z0-9_])")
# A condition written the way a call writes it: `status=ACTIVE`, `report_year>=2020`.
CODED_CONDITION = re.compile(r"(?<![A-Za-z0-9_])[a-z][a-z0-9_]*\s*(?:[<>]=?|=)\s*[^\s,)\]]+")

# The props that name a field for the renderer rather than say something: a
# column's `key`, a chart's axes, a binding's request. Their snake_case is the
# point, not a slip.
FIELD_NAMING_PROPS = frozenset({"key", "xKey", "yKey", "nameKey", "valueKey", "query"})

# The charts whose `title` repeats a heading above them (`_untitled_under_headings`).
CHART_TYPES = frozenset({"BarChart", "LineChart", "PieChart"})

# The props a chart reads each bound row by: the field its axis or slice names.
ROW_KEY_PROPS = ("xKey", "yKey", "nameKey", "valueKey", "textKey")

# The prose a screen says, as the claims check reads it: every string of the
# props but the ones that name a field, a style or an address.
UNSAID_PROPS = frozenset(
    {*FIELD_NAMING_PROPS, "tone", "direction", "variant", "href", "src", "type", "defaultValue"}
)

# A count as prose writes it - `2,722`, `159145` - with the word after it. A
# number inside a code (`P0105000000000`, `19720154001`) or a decimal is no count.
COUNT = re.compile(r"(?<![\w.])(\d{1,3}(?:,\d{3})+|\d+)(?![\d,.]\d)\s*(\S?)")
# What a number followed by these is: a year, a day, a share, an amount
# rounded - none is a count a result must hold.
UNCOUNTED_AFTER = frozenset("년월일%배만억천위등시분초")
# Up to a page (50 rows) a number is what the screen shows or ranks
# (`최근 10건`, `상위 5개`) - measured, "최근 10건을 표로" refused twice over
# results of 1,273 and 26 - and from eight digits an identifier or a day:
# neither is checked.
COUNT_MIN = 51
COUNT_DIGITS_MAX = 7
# A day or a month as prose writes it - `2025-10-07`, `2025.10.07`, `2025/10`,
# `202510` - and a bare year (`2025`, `2025~2026`) with no counter after it:
# a period, never a count. Measured: "2025-10-07 이후" was refused as a count
# of 2,025 while the period check asked for the year in the prose, and the
# turn spent six refusals between the two before it ended unanswered.
DATE = re.compile(
    r"(?<![\d,.])(?:19|20)\d\d(?:\s*[-./]\s*\d{1,2}){1,2}(?![\d,])"
    r"|(?<![\d,.])(?:19|20)\d\d(?:0[1-9]|1[0-2])(?:[0-3]\d)?(?![\d,])"
)
YEAR_SHAPED = re.compile(r"^(?:19|20)\d\d$")
# The words a number is counted in: a year-shaped number before one is a count.
COUNTERS = frozenset("건개곳명종회품")

# A ranking's size as prose writes it - `상위 5건`, `top 10` - never a share (`상위 5%`).
TOP_N = re.compile(r"(?:상위|top)\s*(\d{1,3})(?![\d,.%])(?!\s*%)", re.IGNORECASE)

# The arguments that say how a result is ranked or paged, not which rows it
# counts: no mark of a count (`_misplaced`).
UNMARKED_ARGUMENTS = frozenset(
    {"sort", "order", "group_by", "measure", "aggregate", "where", "limit", "offset"}
)
# The shortest condition value or group label a count is said beside.
MARK_MIN = 2
# Where a sentence of the prose ends: a count is said beside a condition of its own sentence.
PROSE_SENTENCE_BREAK = re.compile(r"[.!?。\n]")

# A year as prose writes it, and how far its text reaches to a word that says
# the year is no condition (`2023년 기준`, `2020년 이후`).
YEAR = re.compile(r"(?<!\d)((?:19|20)\d\d)년")
# A `where` clause on a year or a month, and the year it bounds.
TIME_BOUND = re.compile(r"^\w+_(?:year|month)\W+(\d{4})")
# Words that put a claim word out of the claim: "영업 여부와 관계없이".
UNCLAIMED_NEAR = ("관계없", "무관", "상관없", "여부", "포함", "제외", "아닌")

#: The shape a typed screen tool takes - the chat's `show_screen` and the
#: report's `submit_report` alike: the root's id and the elements, each its
#: `id`, `type`, `props` (a JSON text or an object, see `report.py`) and `children`.
ELEMENTS_SCHEMA: dict[str, Any] = {
    "root": {"type": "string", "description": "맨 바깥 요소의 id (elements 에 있어야 한다)"},
    "elements": {
        "type": "array",
        "description": "화면의 요소들",
        "items": {
            "type": "object",
            "properties": {
                "id": {"type": "string", "description": "요소 id - children 이 가리키는 이름"},
                "type": {"type": "string", "description": "카탈로그의 컴포넌트 code"},
                "props": {
                    "anyOf": [{"type": "string"}, {"type": "object"}],
                    "description": (
                        "컴포넌트의 props 객체 - 객체 그대로, 또는 JSON 문자열로. 예: "
                        '"{\\"label\\":\\"n\\",\\"value\\":{\\"$state\\":\\"/r1/total\\"}}"'
                    ),
                },
                "children": {
                    "type": "array",
                    "items": {"type": "string"},
                    "description": "자식 요소의 id 들, 순서대로 - 각 자식도 이 elements 에 넣는다",
                },
            },
            "required": ["id", "type"],
        },
    },
}


# ============================================================
# Classes
# ============================================================


class Screen:
    """What a placed screen's patches become on the wire, and the screen they add up to.

    `place_elements` hands it a whole tree, patch by patch; the chat streams
    each translated patch, a report keeps the whole screen (`spec`) and
    stores it. Either way the same repairs apply, each from a measured
    failure: a `/state` patch is dropped (only a tool result is state), a
    type the catalog lacks is dropped, a COMPOSITE is expanded into its
    primitives, and a child written inline as a whole element is placed
    under an id of its own.

    A PRIMITIVE's props are held to its row's schema: a prop the row does not
    declare is dropped (the component never reads it), and an element missing
    a required prop or giving one a value of the wrong kind is refused - it
    would draw an empty caption or nothing. A `$state` binding stands for any
    value: what it resolves to is the tool's, known only when the call lands.
    Each refusal is kept in `refused`, so a report can hand it back to be fixed.
    Measured: a Metric without `label` reached the reader as a bare number.

    A binding is held to the state the turn has, too: a `$state` path a bound
    result does not hold, or a Table column whose `key` no bound row carries,
    draws nothing - measured on a report, a Table over a ranking named
    `business_name` and `count` where the rows carry `key`, `label`,
    `row_count` and `value`, and the reader got twenty empty rows under a
    correct heading. A ref the state does not hold is not judged: the turn
    may bind an earlier turn's result.

    And a prop its row marks `readOnly` - a Table's rows, a chart's data, a
    Metric's number - is a tool result's alone: written out by hand, it is
    refused (`_written`). Measured: a table of three categories with
    descriptions no tool answered, and a report's Metrics typed as numbers
    the model had copied - one of them from the wrong ref.
    """

    def __init__(
        self,
        components: dict[str, Component],
        tracer: Tracer,
        state: Mapping[str, Any] | None = None,
        read: Container[str] = (),
        today: date | None = None,
    ) -> None:
        self.components = components
        # The day a period bound from below runs to: the years between are the
        # prose's to name (`_unread_claims`). None: only the bounds' own years.
        self.today = today
        self.tracer = tracer
        self.state: Mapping[str, Any] = {} if state is None else state
        # The refs whose values went to the model alone (`Toolkit.read`).
        self.read = read
        self.root: str | None = None
        self.elements: dict[str, list[str]] = {}
        self.placed: dict[str, dict[str, Any]] = {}
        self.refused: list[str] = []
        self.refused_ids: set[str] = set()

    def handle(self, piece: Patch) -> list[Patch]:
        """What one parsed patch becomes on the wire; the elements placed are remembered."""
        inline: list[Patch] = []
        if piece.element_id is not None:
            piece, inline = _hoisted(piece, piece.element_id)
        out = self._translated(piece)
        for index, patch in enumerate(out):
            if patch.path == ROOT_PATH:
                self.root = patch.value if isinstance(patch.value, str) else None
            elif (placed_id := patch.element_id) is not None:
                listed = list(patch.value.get("children") or [])
                children = [child for child in listed if child not in self.refused_ids]
                if len(children) != len(listed):
                    value = {**patch.value, "children": children}
                    patch = Patch(op=patch.op, path=patch.path, value=value)
                    out[index] = patch
                self.elements[placed_id] = children
                self.placed[placed_id] = patch.value
        for child in inline:
            out.extend(self.handle(child))
        return out

    def spec(self, state: dict[str, Any]) -> dict[str, Any] | None:
        """The whole screen as one json-render spec over `state`, or None with nothing to show.

        A root that is no placed element never gets here: `place_elements`
        refuses the tree it heads. Nor does a tree that loops: the renderer
        follows children down, and a Stack listing itself froze the reader's
        tab for good (`tangled`) - nothing is stored rather than that.
        """
        if self.root not in self.elements or tangled(self.root, self.elements):
            return None
        return {"root": self.root, "elements": dict(self.placed), "state": state}

    def text(self) -> str:
        """The answer's words: every placed element's `text` prop, in reading order.

        A Text, a Heading, an Alert each carry one; a Stack or a Table none.
        The tree is walked from the root, depth first, so the words read as the
        screen does - the server's title first though it is placed last.
        The transcript stores this beside the spec, and the eval reads it.
        """
        words: list[str] = []
        seen: set[str] = set()
        pending = [self.root] if self.root in self.placed else []
        while pending:
            element_id = pending.pop(0)
            if element_id in seen:
                continue
            seen.add(element_id)
            element = self.placed[element_id]
            props = element.get("props")
            if isinstance(props, dict) and isinstance(props.get("text"), str):
                words.append(props["text"])
            pending[:0] = [child for child in element.get("children", []) if child in self.placed]
        return "\n".join(words)

    def _translated(self, piece: Patch) -> list[Patch]:
        element_id = piece.element_id
        if element_id is None:
            # A `/state` line is the server's to write: a model that invents
            # state would draw numbers no tool returned.
            return [] if piece.path.startswith(STATE_PATH) else [piece]
        piece = piece.rebased
        component = self.components.get(piece.value["type"])
        if component is None:
            # A type nothing renders would be a blank on screen; the catalog is the law.
            return []
        if component.kind == "PRIMITIVE":
            element = _whole_told(component, _declared_only(component, piece.value))
            props = element.get("props") or {}
            problem = (
                _misfit(component, props)
                or _written(component, props)
                or _unbound(props, self.state, self.read)
                or _untexted(component, props, self.state)
            )
            if problem is not None:
                self.refused.append(f"{element_id} ({component.code}): {problem}")
                self.refused_ids.add(element_id)
                return self._unlisted(element_id)
            return [Patch(op=piece.op, path=piece.path, value=element)]
        return self._expanded(component, element_id, piece.value)

    def _unlisted(self, element_id: str) -> list[Patch]:
        """Each placed parent that lists a refused element, written again without it.

        A parent placed later leaves the id out as it lands (`handle`).
        Measured: a refused KeyValue left its Stack naming a child nothing
        placed, and the screen check read the whole answer as broken.
        """
        patches: list[Patch] = []
        for parent_id, children in self.elements.items():
            if element_id in children:
                children.remove(element_id)
                self.placed[parent_id] = {**self.placed[parent_id], "children": list(children)}
                patches.append(
                    Patch(op="add", path=element_path(parent_id), value=self.placed[parent_id])
                )
        return patches

    def _expanded(
        self, component: Component, element_id: str, element: dict[str, Any]
    ) -> list[Patch]:
        """A composite placement as the primitives it is made of."""
        try:
            spec = expand_component(
                self.tracer, component, dict(element.get("props") or {}), element_id
            )
        except ComponentError as exc:
            # The span records why; the refusal says so to whoever placed it.
            self.refused.append(f"{element_id} ({component.code}): {exc}")
            self.refused_ids.add(element_id)
            return []
        slot_children = list(element.get("children") or [])
        patches: list[Patch] = []
        for expanded_id, expanded in spec.elements.items():
            if expanded_id == spec.root and slot_children:
                expanded = {**expanded, "children": [*expanded["children"], *slot_children]}
            patches.append(Patch(op="add", path=element_path(expanded_id), value=expanded))
        return patches


# ============================================================
# Functions
# ============================================================


def place_elements(
    screen: Screen,
    root: str,
    elements: Sequence[dict[str, Any]],
    names: Mapping[str, str] | None = None,
    *,
    claims: bool = True,
) -> tuple[list[Patch], list[str]]:
    """A typed screen placed whole, or nothing placed and why (rule://backend-agent-contract, 3).

    One placement for the chat's `show_screen` and the report's `submit_report`.
    The tree is checked before any element is placed: every `props` a JSON
    object, no id twice, the root among the elements, every child an element
    of the same call. A screen that fails any of these places nothing - the
    model sends it again whole. Measured on oMLX Qwen3.6-35B: a report of
    eight containers whose sixteen children were never sent was accepted and
    stored as SUCCEEDED, and three chat screens were a root `Stack` alone.
    Then each element goes through the same repairs a streamed line gets.

    What the tree says without a doubt is repaired, not refused: a second
    element under an id is given one of its own, and an element no parent
    names is hung under the root (`_adopted`) - measured on the chat's
    question set, nine refused screens cost 276 s, each a tree whose intent
    was plain. With `claims` (the chat's), its prose is held to what the
    results hold (`_unread_claims`); a report interprets and is not.
    """
    bodies: dict[str, dict[str, Any]] = {}
    unreadable: set[str] = set()
    problems: list[str] = []
    for element in elements:
        element_id, body, read = _element_read(element, problems)
        if body.get("type") not in screen.components:
            problems.append(
                f"{element_id}: type {body.get('type')!r} 는 카탈로그에 없다 - 색인의 code 를 쓴다"
            )
        if element_id in bodies and bodies[element_id] == body:
            continue
        if element_id in bodies:
            # The second of two elements under one id is placed under one of its own
            # and, named by no parent, hung under the root below (`_adopted`).
            element_id = _unused(element_id, bodies)
        bodies[element_id] = body
        if not read:
            unreadable.add(element_id)
    dropped = _childless(bodies, screen.components)
    _unlooped(bodies)
    root = _settled_root(root, bodies)
    root = _adopted(root, bodies, screen.components)
    problems.extend(
        _incomplete(root, bodies, screen.components, dropped) or tangled(root, _children(bodies))
    )
    problems.extend(_named(bodies, names or {}))
    if claims:
        problems.extend(_unread_claims(bodies, screen.state, screen.today))
    _untitled_under_headings(bodies)
    # The components' own schemas, on a scratch screen first: a refused element
    # beside placed siblings would leave a part of the screen on the wire.
    scratch = Screen(screen.components, screen.tracer, screen.state, screen.read, screen.today)
    _place(scratch, root, {key: body for key, body in bodies.items() if key not in unreadable})
    problems.extend(scratch.refused)
    if problems:
        return [], problems
    return _place(screen, root, bodies), []


def _element_read(element: dict[str, Any], problems: list[str]) -> tuple[str, dict[str, Any], bool]:
    """One sent element's id, its body with `props` read as an object, and whether they read."""
    element_id = str(element.get("id", ""))
    body = {key: value for key, value in element.items() if key != "id"}
    props = body.get("props")
    if isinstance(props, str):
        try:
            props = json.loads(props)
        except ValueError:
            problems.append(f"{element_id}: props 가 JSON 이 아니다: {props[:60]}")
            return element_id, body, False
    if props is not None and not isinstance(props, dict):
        problems.append(f"{element_id}: props 가 객체가 아니다")
        return element_id, body, False
    if props is not None:
        # An object or a string alike: a nested binding may still arrive encoded.
        body["props"] = _decoded(props)
    else:
        # Every stored element carries its props: the PDF renderer reads
        # `element.props` and threw on a root Stack sent without any.
        body["props"] = {}
    return element_id, body, True


def _named(bodies: Mapping[str, dict[str, Any]], names: Mapping[str, str]) -> list[str]:
    """Every prose prop that spells a field or entity's own name where its words belong.

    Measured on the reports: "서명(library_title) 엔티티를 기준으로",
    "도서관명(-library_name)별로", "'shelf_code'별 분포" - a reader is
    not told the database's names. A prop that names a field for the renderer
    (`key`, `xKey`, a binding) is no prose and is not read.
    """
    problems: list[str] = []
    for element_id, body in bodies.items():
        prose = _prose(body.get("props"))
        coded = sorted({c for text in prose for c in CODED_CONDITION.findall(text)})
        if coded:
            problems.append(
                f"{element_id}: 글에 조건을 호출의 꼴로 썼다 ({', '.join(coded)}) - "
                "열과 값을 읽는 사람의 말로 쓴다 (예: 대출 가능한 책, 2020년 이후)"
            )
        spelled = sorted({w for text in prose for w in LATIN_WORD.findall(text) if w in names})
        if spelled:
            words = ", ".join(f"{word} → {names[word]}" for word in spelled)
            problems.append(
                f"{element_id}: 글에 데이터 이름을 그대로 썼다 ({words}) - 읽는 사람의 말로 쓴다"
            )
    return problems


def _prose(value: Any, key: str = "") -> list[str]:
    """The prose strings of a props value, however deep - field-naming props apart."""
    if key in FIELD_NAMING_PROPS or _is_binding(value):
        return []
    if isinstance(value, str):
        return [value]
    if isinstance(value, dict):
        return [word for name, item in value.items() for word in _prose(item, name)]
    if isinstance(value, list):
        return [word for item in value for word in _prose(item, key)]
    return []


def _untitled_under_headings(bodies: Mapping[str, dict[str, Any]]) -> None:
    """A chart's title dropped where the heading right above it says the same.

    Measured on the reports: "상위 10개 도서관 소장 수" twice, one line under the
    other - the model headed the section and titled the chart with one phrase.
    """
    for body in bodies.values():
        children = [bodies.get(child) for child in body.get("children") or []]
        for above, below in zip(children, children[1:], strict=False):
            if above is None or below is None or above.get("type") != "Heading":
                continue
            props = below.get("props")
            if not isinstance(props, dict) or below.get("type") not in CHART_TYPES:
                continue
            heading = str((above.get("props") or {}).get("text", "")).strip()
            if heading and str(props.get("title", "")).strip() == heading:
                props.pop("title")


def _place(screen: Screen, root: str, bodies: dict[str, dict[str, Any]]) -> list[Patch]:
    out = screen.handle(Patch(op="add", path=ROOT_PATH, value=root))
    for element_id, body in bodies.items():
        out.extend(screen.handle(Patch(op="add", path=element_path(element_id), value=body)))
    return out


def _childless(
    bodies: Mapping[str, dict[str, Any]], components: Mapping[str, Component]
) -> dict[str, str]:
    """A primitive with no slot keeps no `children`: it draws none, so naming one says nothing.

    Measured on oMLX Qwen3.6-35B (conversation agent-eval-1791176299965): a
    Table sent with `children: ["table1"]`, an id never sent, was refused three
    times over - 45 s a try - before the model dropped it. A child that is a
    sent element is still left unnamed, and refused as such by `_incomplete` -
    which is told here whose `children` it was taken from, child by child.
    """
    dropped: dict[str, str] = {}
    for element_id, body in bodies.items():
        component = components.get(str(body.get("type")))
        if component is None or not _draws_no_children(component):
            continue
        children = body.pop("children", None)
        for child in children if isinstance(children, list) else []:
            if isinstance(child, str) and child in bodies:
                dropped.setdefault(child, element_id)
    return dropped


def _draws_no_children(component: Component) -> bool:
    """A primitive with no slot: the one kind of element whose `children` are never drawn."""
    return component.kind == "PRIMITIVE" and not component.slots


def _unlooped(bodies: Mapping[str, dict[str, Any]]) -> None:
    """An element listing a child twice lists it once, and one listing itself does not.

    Measured on oMLX Qwen3.6-35B: `{"id": "root", "type": "Stack", "children": ["root"]}`
    beside its Table, sent with `root: "root"`. Accepted, the Stack held itself,
    and the reader's tab rendered it down forever. Neither listing says
    anything a tree can draw, so the tree is read without it - here the Stack
    is then a root with no child, and the Table, named by nothing, is hung
    under it (`_adopted`).
    """
    for element_id, body in bodies.items():
        children = body.get("children")
        if not isinstance(children, list):
            continue
        kept: list[Any] = []
        for child in children:
            if child == element_id or (isinstance(child, str) and child in kept):
                continue
            kept.append(child)
        body["children"] = kept


def _children(bodies: Mapping[str, dict[str, Any]]) -> dict[str, list[str]]:
    """Each element's children by id - an inline element is placed under an id of its own."""
    return {
        element_id: [c for c in body.get("children") or [] if isinstance(c, str)]
        for element_id, body in bodies.items()
    }


def tangled(root: str, children: Mapping[str, Sequence[str]]) -> list[str]:
    """Why the elements `root` reaches are no tree: a loop, a shared child, a child never placed.

    The renderer draws an element under each parent that lists it, depth
    first: an element under its own descendant is drawn forever - measured,
    a stored answer froze the reader's tab, React rendering the same Stack
    down without end - and one under two parents is drawn twice. Every
    placement (`place_elements`) and every frame the chat puts around it
    (`chat._framed`) is held to this before a patch leaves; `Screen.spec`
    stores nothing that fails it.
    """
    problems: list[str] = []
    parent_of: dict[str, str] = {}
    pending: list[tuple[str, tuple[str, ...]]] = [(root, ())]
    while pending:
        element_id, above = pending.pop()
        path = (*above, element_id)
        for child in children.get(element_id, ()):
            if child in path:
                problems.append(
                    f"{element_id}: children 의 {child} 는 자기 자신이거나 위의 요소다 - "
                    "children 에는 아래에 그릴 요소만 넣는다"
                )
            elif child in parent_of:
                problems.append(
                    f"{child}: {parent_of[child]} 와 {element_id} 두 요소의 children 에 있다 - "
                    "한 요소는 한 부모의 children 에만 넣는다"
                )
            elif child not in children:
                problems.append(f"{element_id}: children 의 {child} 가 놓인 요소에 없다")
            else:
                parent_of[child] = element_id
                pending.append((child, path))
    return problems


def _settled_root(root: str, bodies: Mapping[str, dict[str, Any]]) -> str:
    """The root as the tree has it: the one element no other names, when `root` is not that.

    Measured on the same conversation: a Stack wrapping the Table, sent with
    `root` naming the Table - and next with `root` naming an id never sent. The
    tree said which element is outermost; only the name was wrong. A tree with
    no single top keeps the name, and `_incomplete` says why.
    """
    named = {
        child
        for body in bodies.values()
        for child in body.get("children") or []
        if isinstance(child, str)
    }
    tops = [element_id for element_id in bodies if element_id not in named]
    if (root not in bodies or root in named) and len(tops) == 1:
        return tops[0]
    return root


def _incomplete(
    root: str,
    bodies: dict[str, dict[str, Any]],
    components: Mapping[str, Component],
    dropped: Mapping[str, str],
) -> list[str]:
    """Why a tree is not whole: a root that is no element, a child never sent, an element unnamed.

    An element under no parent's `children` is never drawn - measured on
    gemini-3.1-flash-lite, a greeting sent its Stack with `children: []` and
    its sentence as a sibling, and the reader got an empty bubble.

    The refusal names a way out that exists. Measured on oMLX Qwen3.6-35B: under
    a catalog of two slotless primitives, a second element was refused five times
    in nine minutes with "put it in the children of an element under the root" -
    the root drew no children, its `children` had been dropped unsaid
    (`_childless`), and nothing in the catalog could hold the two. So an element
    left out because its parent draws no children is told that, with the types
    that do hold children - or that this catalog has none.
    """
    problems: list[str] = []
    if root not in bodies:
        problems.append(f"root {root!r} 가 elements 에 없다 - root 는 맨 바깥 요소의 id 다")
    named: set[str] = set()
    for element_id, body in bodies.items():
        children = body.get("children") or []
        listed = [c for c in children if isinstance(c, str)]
        named.update(listed)
        missing = [c for c in listed if c not in bodies]
        if missing:
            problems.append(
                f"{element_id}: children {', '.join(missing)} 가 elements 에 없다 - "
                "자식 요소도 같은 호출에 모두 보낸다"
            )
    for element_id in bodies:
        if element_id != root and element_id not in named:
            problems.append(_unnamed(element_id, root, bodies, components, dropped))
    return problems


def _unnamed(
    element_id: str,
    root: str,
    bodies: Mapping[str, dict[str, Any]],
    components: Mapping[str, Component],
    dropped: Mapping[str, str],
) -> str:
    """Why one element is under no parent, and the way to draw it that this catalog has."""
    parent = dropped.get(element_id, root)
    kind = str(bodies.get(parent, {}).get("type"))
    component = components.get(kind)
    beside_a_held_root = element_id not in dropped and root in _named_children(bodies)
    if component is None or not _draws_no_children(component) or beside_a_held_root:
        # The parent could hold it (or is no element of the catalog, refused on its own line).
        return (
            f"{element_id}: 어느 요소의 children 에도 없다 - 그리려면 root 아래 요소의 "
            "children 에 넣는다"
        )
    holders = sorted(code for code, each in components.items() if not _draws_no_children(each))
    where = (
        f"{parent} 의 children 에 있지만 {kind} 는"
        if element_id in dropped
        else f"어느 요소의 children 에도 없고 root {parent!r} 의 {kind} 는"
    )
    way = (
        f"자식을 담는 요소({', '.join(holders)})를 root 로 두고 그 children 에 넣는다"
        if holders
        else "이 카탈로그에는 자식을 담는 요소가 없어 한 호출에 요소 하나만 그린다"
    )
    return f"{element_id}: {where} 자식을 담지 못한다 - {way}"


def _named_children(bodies: Mapping[str, dict[str, Any]]) -> set[str]:
    """Every id some element lists among its `children`."""
    return {
        child
        for body in bodies.values()
        for child in body.get("children") or []
        if isinstance(child, str)
    }


def _unused(element_id: str, bodies: Mapping[str, Any]) -> str:
    """`<id>-2`, `<id>-3`, … - the first id no element holds."""
    serial = 2
    while f"{element_id}-{serial}" in bodies:
        serial += 1
    return f"{element_id}-{serial}"


def _adopted(
    root: str, bodies: dict[str, dict[str, Any]], components: Mapping[str, Component]
) -> str:
    """The root, with every element no parent names hung under it in the order they were sent.

    Measured on the chat: "intro: 어느 요소의 children 에도 없다" - a sentence
    sent beside the root Stack and named by nothing, refused and resent at
    12-48 s a try; a root that is no container gets a column Stack around it.
    A root that is no element is left for `_incomplete` to refuse (rule://
    backend-agent-contract, clause 3).
    """
    named = {
        child
        for body in bodies.values()
        for child in body.get("children") or []
        if isinstance(child, str)
    }
    orphans = [element_id for element_id in bodies if element_id not in named | {root}]
    if not orphans or root not in bodies or root in named:
        return root
    component = components.get(str(bodies[root].get("type")))
    if component is None or not component.slots:
        if "Stack" not in components:
            return root
        wrap = "screen" if "screen" not in bodies else _unused("screen", bodies)
        bodies[wrap] = {"type": "Stack", "props": {"direction": "column"}, "children": [root]}
        root = wrap
    order = list(bodies)
    children = [c for c in bodies[root].get("children") or [] if isinstance(c, str)]
    for orphan in orphans:
        # A child never sent has no place in the order: `_incomplete` refuses it.
        later = [
            i
            for i, c in enumerate(children)
            if c in bodies and order.index(c) > order.index(orphan)
        ]
        children.insert(later[0] if later else len(children), orphan)
    bodies[root]["children"] = children
    return root


def _unread_claims(
    bodies: Mapping[str, dict[str, Any]], state: Mapping[str, Any], today: date | None
) -> list[str]:
    """What the screen's prose says that no result it read holds, each with what to do.

    A count must be a number some result holds (a total, a group's count, a
    sum or difference of two); a status, verdict or record kind (`영업 중`,
    `부적합`, `회수`) must be a condition some result was read with or a group
    it holds; a year must be in some result's conditions or rows. Measured on
    the chat's question set: "영업 중인 곳은 총 2,979개" over a read with no
    status condition (1,273 are), "7,950곳" where the ranking held 7,951, and
    "한 도서관의 소설 서명" over records read with no 소설. And a period a
    bound result was narrowed by (`report_year>=2020`) is said: a reader asked
    for the newest products and got 2020 onward unsaid.
    Nothing is checked on a screen that read nothing - a greeting, a refusal.
    """
    held = {ref: value for ref, value in state.items() if isinstance(value, dict)}
    if not held:
        return []
    said = [(element_id, text) for element_id, body in bodies.items() for text in _said(body)]
    whole = json.dumps(held, ensure_ascii=False, default=str)
    counts = _counts(held)
    since = [int(year) for value in held.values() for year, _ in _periods(value)]
    # A period bound from below runs to today: each year in it is one the prose may name.
    last = max([*since, today.year]) if today is not None and since else max(since, default=0)
    said_years = {str(year) for year in range(min(since), last + 1)} if since else set()
    shown = _shown_rows(bodies, held)
    problems: list[str] = []
    for element_id, text in said:
        unread = (
            _claims(text, held, counts, whole, said_years)
            + _ranked(text, shown)
            + _misplaced(text, held)
        )
        problems.extend(f"{UNREAD_CLAIM} - {element_id}: {problem}" for problem in unread)
    prose = " ".join(text for _, text in said)
    for element_id, body in bodies.items():
        for ref in sorted({_ref_of(path) for path in _bindings(body.get("props"))}):
            for year, bound in _periods(held.get(ref)):
                if year not in prose:
                    problems.append(
                        f"{element_id}: {ref} 는 {year}년 기간 조건으로 읽었는데 화면의 문장이 "
                        f"그 기간을 말하지 않는다 - 본문 문장에 '{bound}'처럼 밝힌다"
                    )
    return list(dict.fromkeys(problems))


def _said(body: dict[str, Any]) -> list[str]:
    """Every string of an element's props a reader reads as prose."""
    props = body.get("props")
    found: list[str] = []
    pending: list[tuple[str, Any]] = list(props.items()) if isinstance(props, dict) else []
    while pending:
        key, value = pending.pop()
        if key in UNSAID_PROPS or _is_binding(value):
            continue
        if isinstance(value, str):
            found.append(value)
        elif isinstance(value, dict):
            pending.extend(value.items())
        elif isinstance(value, list):
            pending.extend((key, item) for item in value)
    return found


def _claims(
    text: str, held: Mapping[str, Any], counts: set[int], whole: str, said_years: Container[str]
) -> list[str]:
    """The claims of one sentence no result backs.

    A day, a month and a bare year are periods, not counts, so the count
    check never refuses the words the period check asks for. A measured value
    named (`DOMAIN.measures`) must be a column some result holds, and a declared
    fact spoken (`DOMAIN.facts`) must stand on a read that carries it - the
    model's own knowledge chooses what to read, never what the screen says
    (measured on the chat: a nutrient and a health claim said over reads that
    held neither).
    """
    problems: list[str] = []
    for match, number in _said_counts(text):
        if number not in counts:
            problems.append(
                f"{match.group(1)} 은 읽은 어느 결과의 수도 아니다 - 건수는 결과의 total 에 "
                '{"$state":"/<ref>/total"} 로 바인딩하거나, 그 수를 세는 조회를 다시 한다'
            )
    for year in YEAR.findall(text):
        if year not in whole and year not in said_years:
            problems.append(
                f"{year}년 은 읽은 어느 결과의 조건·행에도 없다 - 그 해로 조회하거나 문장에서 뺀다"
            )
    problems.extend(_unbacked_facts(text, held, whole))
    if any(word in "".join(text.split()) for word in UNCLAIMED_NEAR):
        return problems
    for word, met in DOMAIN.claimed.items():
        if _spoken(word, text) and not any(_meets(value, met) for value in held.values()):
            conditions = ", ".join(f"{field}={code}" for field, code in met)
            problems.append(
                f"'{word}' 라고 썼지만 어느 결과도 그 조건({conditions})으로 읽지 않았다 - "
                "그 조건으로 다시 조회해 바인딩하거나, 읽은 조건대로 문장을 고친다"
            )
    return problems


def _unbacked_facts(text: str, held: Mapping[str, Any], whole: str) -> list[str]:
    """A measured value or a declared fact the sentence names and no result holds, with a fix."""
    problems: list[str] = []
    for word, (column, label) in DOMAIN.measures.items():
        if _spoken(word, text) and column not in whole:
            problems.append(
                f"'{word}' 라고 썼지만 어느 결과도 {label} 값을 담지 않았다 - "
                f"{DOMAIN.measure_remedy}"
            )
    for fact in DOMAIN.facts:
        if any(word in text for word in fact.words) and not any(
            _fact_read(fact, value) for value in held.values()
        ):
            problems.append(fact.remedy)
    return problems


def _said_counts(text: str) -> list[tuple[re.Match[str], int]]:
    """The counts a text says, each with where it stands in the text.

    A day or a month is blanked to its own width first, so a count's place is
    its place in the text; a number before a word of no count (`년`, `%`), a
    page-sized one, an identifier and a bare year are none.
    """
    blanked = DATE.sub(lambda day: " " * len(day.group()), text)
    said: list[tuple[re.Match[str], int]] = []
    for match in COUNT.finditer(blanked):
        digits, after = match.group(1).replace(",", ""), match.group(2)
        number = int(digits)
        if after in UNCOUNTED_AFTER or number < COUNT_MIN or len(digits) > COUNT_DIGITS_MAX:
            continue
        if YEAR_SHAPED.match(match.group(1)) and after not in COUNTERS:
            continue
        said.append((match, number))
    return said


def _misplaced(text: str, held: Mapping[str, Any]) -> list[str]:
    """A count said next to a condition another result was read with.

    A count is owned by the result whose `total`/`row_total` it is, or by the
    group whose `row_count` it is; a mark is a condition value one result was
    read with but not every one (a condition every result shares tells none
    apart), or a group's label. The mark nearest before a count in its
    sentence - and after the count before it, which that mark spoke for -
    must be one of the count's owners - or, for a result's own total, a mark
    of that result: a ranking's group count said after one of its groups
    (`소스 등 76개 유형`) is its own. Measured on the chat: "24개월이 가장
    많았고(2,438건)" where 2,438 was the 18개월 read's total. A count no
    result owns whole (a cell, a sum) and a count with no mark before it pass;
    a mark spaced otherwise than its value (`영업 중`) is not found, and passes.
    """
    owners = _owners(held)
    marks = _marks(held)
    problems: list[str] = []
    for piece in PROSE_SENTENCE_BREAK.split(text):
        start = 0
        for match, number in _said_counts(piece):
            mark = _nearest_mark(piece, marks, start, match.start())
            start = match.end()
            owned = owners.get(number)
            if mark is None or not owned or _backs(owned, marks[mark]):
                continue
            refs = ", ".join(sorted({ref for ref, _ in owned}))
            problems.append(
                f"{match.group(1)} 은 '{mark}' 로 읽은 결과의 수가 아니다 - {refs} 의 수다. "
                "수를 그 수를 센 조건 옆에 쓰거나 total 에 바인딩한다"
            )
    return problems


def _backs(owned: set[tuple[str, str | None]], marked: set[tuple[str, str | None]]) -> bool:
    """Whether a count's owners include the mark's: the same group, or the whole of its result."""
    whole = {ref for ref, label in owned if label is None}
    return bool(owned & marked) or any(ref in whole for ref, _ in marked)


def _owners(held: Mapping[str, Any]) -> dict[int, set[tuple[str, str | None]]]:
    """Every whole count a result holds, and whose it is: the result's, or one group's."""
    owners: dict[int, set[tuple[str, str | None]]] = {}
    for ref, value in held.items():
        for key in ("total", "row_total"):
            if isinstance(count := value.get(key), int) and not isinstance(count, bool):
                owners.setdefault(count, set()).add((ref, None))
        for row in _group_rows(value):
            owners.setdefault(row["row_count"], set()).add((ref, _group_label(row)))
    return owners


def _marks(held: Mapping[str, Any]) -> dict[str, set[tuple[str, str | None]]]:
    """The words a count is said beside, each with the results or groups it marks.

    A condition value every result that has a request was read with tells
    none apart and is no mark - nor is a group labelled with it (`고추` read
    by every result, and a ranking's group of that name).
    """
    asked: dict[str, set[tuple[str, str | None]]] = {}
    requested = 0
    for ref, value in held.items():
        query = value.get("query")
        if not isinstance(query, dict):
            continue
        requested += 1
        for word in _asked_words(query.get("arguments") or {}):
            asked.setdefault(word, set()).add((ref, None))
    shared = {word for word, owned in asked.items() if len({ref for ref, _ in owned}) >= requested}
    marks = {word: owned for word, owned in asked.items() if word not in shared}
    for ref, value in held.items():
        for row in _group_rows(value):
            label = _group_label(row)
            for word in {str(row.get("label") or ""), str(row.get("key") or "")}:
                if len(word) >= MARK_MIN and word not in shared:
                    marks.setdefault(word, set()).add((ref, label))
    return marks


def _asked_words(arguments: Mapping[str, Any]) -> set[str]:
    """The condition values a request names rows by, each as prose may write it."""
    values = [
        each
        for name, argument in arguments.items()
        if name not in UNMARKED_ARGUMENTS
        for each in (argument if isinstance(argument, list) else [argument])
    ]
    words = {
        str(each) for each in values if isinstance(each, (str, int)) and not isinstance(each, bool)
    }
    return {word for word in words if len(word) >= MARK_MIN}


def _nearest_mark(piece: str, marks: Mapping[str, Any], start: int, before: int) -> str | None:
    """The mark ending last within `piece[start:before]` - the longer of two ending together."""
    nearest: tuple[int, int, str] | None = None
    for word in marks:
        found = piece.find(word, start)
        while found != -1 and found + len(word) <= before:
            candidate = (found + len(word), len(word), word)
            nearest = candidate if nearest is None or candidate > nearest else nearest
            found = piece.find(word, found + 1)
    return None if nearest is None else nearest[2]


def _group_rows(value: Mapping[str, Any]) -> list[dict[str, Any]]:
    """A ranking's group rows: those that count their rows."""
    items = (value.get("data") or {}).get("items") or []
    return [
        row
        for row in items
        if isinstance(row, dict)
        and isinstance(row.get("row_count"), int)
        and not isinstance(row.get("row_count"), bool)
    ]


def _group_label(row: Mapping[str, Any]) -> str:
    return str(row.get("label") or row.get("key"))


def _fact_read(fact: Fact, value: Mapping[str, Any]) -> bool:
    """Whether a result carries the fact: asked by argument, read by its tool, or held by a row."""
    query = value.get("query") or {}
    if (query.get("arguments") or {}).get(fact.argument):
        return True
    if fact.tool_part in str(query.get("tool") or ""):
        return True
    items = (value.get("data") or {}).get("items") or []
    return any(isinstance(row, dict) and row.get(fact.field) for row in items)


def _shown_rows(bodies: Mapping[str, dict[str, Any]], held: Mapping[str, Any]) -> list[int]:
    """How many rows each result the screen binds draws, smallest first."""
    refs = {_ref_of(path) for body in bodies.values() for path in _bindings(body.get("props"))}
    sizes = {
        len(items)
        for ref in refs
        if isinstance(items := ((held.get(ref) or {}).get("data") or {}).get("items"), list)
        and items
    }
    return sorted(sizes)


def _ranked(text: str, shown: Sequence[int]) -> list[str]:
    """A `상위 N` the rows the screen draws do not number.

    Measured on the chat: "상위 5건" over a fourteen-row table - the reader
    counts fourteen and trusts neither. Nothing is checked on a screen that
    binds no rows.
    """
    if not shown:
        return []
    problems: list[str] = []
    for match in TOP_N.finditer(text):
        if int(match.group(1)) in shown:
            continue
        rows = ", ".join(f"{size}" for size in shown)
        problems.append(
            f"'{match.group(0)}' 이라 썼지만 화면이 그리는 행은 {rows}개다 - "
            f"'상위 {shown[-1]}'처럼 그리는 행 수대로 쓰거나, "
            f"{match.group(1)}개만 다시 조회해 바인딩한다"
        )
    return problems


def _spoken(word: str, text: str) -> bool:
    """Whether a claim word stands in the text as a word of its own, spaced as a writer spaces it.

    `영업 중` is `영업중`; `수거검사 부적합` holds `부적합` but not `검사부적합` -
    a word that runs on from another (measured: refused as a claim of the
    inspection-failure kind) is part of that one.
    """
    spaced = r"\s*".join(re.escape(letter) for letter in word)
    return re.search(rf"(?<![가-힣]){spaced}", text) is not None


def _meets(value: Mapping[str, Any], met: Sequence[tuple[str, Any]]) -> bool:
    """Whether a result was read with one of the conditions, or holds one as a group."""
    arguments = (value.get("query") or {}).get("arguments") or {}
    items = (value.get("data") or {}).get("items") or []
    keys = {row.get("key") for row in items if isinstance(row, dict)}
    for field, code in met:
        asked = arguments.get(field)
        if asked == code or (isinstance(asked, list) and code in asked) or code in keys:
            return True
    return False


def _counts(held: Mapping[str, Any]) -> set[int]:
    """Every whole number the results hold, and each sum and difference of two of a result's."""
    counts: set[int] = set()
    totals: list[int] = []
    for value in held.values():
        numbers = _numbers(value)
        counts.update(numbers)
        # How many rows a result drew is a number it holds: `상위 100건` over its 100 rows.
        items = (value.get("data") or {}).get("items")
        if isinstance(items, list):
            counts.add(len(items))
        totals.extend(n for key in ("total", "row_total") if isinstance(n := value.get(key), int))
        grouped = [
            int(row[key])
            for row in (value.get("data") or {}).get("items") or []
            if isinstance(row, dict)
            for key in ("row_count", "value")
            if isinstance(row.get(key), (int, float))
        ]
        counts.update(_paired(grouped))
    counts.update(_paired(totals))
    return counts


def _paired(numbers: Sequence[int]) -> set[int]:
    return {
        result
        for index, first in enumerate(numbers)
        for second in numbers[index + 1 :]
        for result in (first + second, abs(first - second))
    }


def _numbers(value: Any) -> set[int]:
    """Every number a result holds, at any depth, as the whole number prose rounds it to."""
    if isinstance(value, bool):
        return set()
    if isinstance(value, (int, float)):
        return {round(value)}
    if isinstance(value, dict):
        return {n for item in value.values() for n in _numbers(item)}
    if isinstance(value, list):
        return {n for item in value for n in _numbers(item)}
    return set()


def _periods(value: Any) -> list[tuple[str, str]]:
    """The years a result's own conditions bound its period by, from below, each as prose says it.

    An upper day alone is no period to state: the server's own bound to today
    (`Toolkit._until_today`) is one, and the footnote says it.
    """
    if not isinstance(value, dict):
        return []
    arguments = (value.get("query") or {}).get("arguments") or {}
    years: list[tuple[str, str]] = []
    for name, asked in arguments.items():
        if name == "where":
            bounds = (TIME_BOUND.match(str(clause)) for clause in asked or [])
            years += [(b.group(1), f"{b.group(1)}년 이후") for b in bounds if b is not None]
        elif name.endswith(("_year", "_month")) and isinstance(asked, list):
            years += [(str(each)[:4], f"{str(each)[:4]}년") for each in asked]
        elif name.endswith("_date_from") and asked:
            day = str(asked).replace("-", "")
            years.append((day[:4], f"{day[:4]}-{day[4:6]}-{day[6:8]} 이후"))
    return list(dict.fromkeys(years))


def _hoisted(patch: Patch, element_id: str) -> tuple[Patch, list[Patch]]:
    """The element with each inline child element moved out under an id of its own.

    json-render's `children` are element ids. Measured on gemini-3.1-flash-lite,
    a report's screen: a Stack listed its Heading, Alert and Metrics as whole
    objects, and the renderer - which looks each child up by id - drew an empty
    stack. A child that is an element is recoverable: it is placed as
    `<parent>-<n>` and the parent names that id. Anything else in the list is
    neither an id nor an element, and is dropped.
    """
    children = patch.value.get("children")
    if not isinstance(children, list) or all(isinstance(child, str) for child in children):
        return patch, []
    ids: list[str] = []
    inline: list[Patch] = []
    for position, child in enumerate(children, start=1):
        if isinstance(child, str):
            ids.append(child)
        elif isinstance(child, dict) and isinstance(child.get("type"), str):
            child_id = f"{element_id}-{position}"
            ids.append(child_id)
            inline.append(Patch(op="add", path=element_path(child_id), value=child))
    return Patch(op=patch.op, path=patch.path, value={**patch.value, "children": ids}), inline


def _declared_only(component: Component, element: dict[str, Any]) -> dict[str, Any]:
    """The element with every prop its row does not declare left out."""
    props = element.get("props")
    declared = component.props_schema.get("properties")
    if not isinstance(props, dict) or declared is None:
        return element
    return {**element, "props": {key: value for key, value in props.items() if key in declared}}


def _whole_told(component: Component, element: dict[str, Any]) -> dict[str, Any]:
    """An element over a page, bound to the whole it is a page of: its count and its request.

    A bound page is at most fifty rows of a result that may hold tens of
    thousands, and a table drew the page as if it were the whole: measured
    on a report of "every product", twenty rows headed 제품 목록 with 39,325
    behind them. The renderer says "20 / 39,325" from `total`, and offers
    the whole as a file read again by `query`; the model writes neither.
    Each is bound when the row declares it and the element left it unset or
    wrote it by hand - measured, three screens of twenty refused for a
    hand-written `query` the server binds anyway.
    """
    props = element.get("props")
    declared = component.props_schema.get("properties") or {}
    if not isinstance(props, dict) or not isinstance(props.get("rows"), dict):
        return element
    matched = PAGE_BINDING.match(str(props["rows"].get(BINDING_KEY, "")))
    if matched is None:
        return element
    told = {
        name: {BINDING_KEY: f"/{matched['ref']}/{name}"}
        for name in WHOLE_PROPS
        if name in declared and not _is_binding(props.get(name))
    }
    return {**element, "props": {**props, **told}} if told else element


def _misfit(component: Component, props: dict[str, Any]) -> str | None:
    """Why the props do not fit the row's schema, or None - a binding fits anything."""
    for error in sorted(Draft202012Validator(component.props_schema).iter_errors(props), key=str):
        if not _bound(error):
            return error.message
    return None


def _written(component: Component, props: dict[str, Any]) -> str | None:
    """Why a prop only a tool result fills was written by hand, or None.

    The row marks such a prop `readOnly` - JSON Schema's word for a value its
    owner manages and a writer's value is refused for; the owner is the tool.
    """
    declared = component.props_schema.get("properties") or {}
    for name, schema in declared.items():
        if name in props and schema.get("readOnly") and not _is_binding(props[name]):
            return (
                f"{name} is written by hand - bind a result: "
                '{"$state": "/<ref>/data/items"} for rows, "/<ref>/total" for a count'
            )
    return None


def _unbound(props: dict[str, Any], state: Mapping[str, Any], read: Container[str]) -> str | None:
    """Why the props bind what the state does not hold, or None.

    A ref a lookup or detail answered is never on the screen: its values went
    to the model, to be written into the props. Measured on oMLX Qwen3.6-35B:
    a product's KeyValue bound fifteen paths under its detail reads' refs and
    the reader got fifteen blanks. Every `$state` path names a ref the state
    holds - an earlier turn's is recalled into it first (`Toolkit.recall`),
    since a screen is drawn over its own turn's state - and resolves there; a
    Table's `columns[].key` must be fields of the rows it binds, when those
    rows are there to read.
    """
    for path in _bindings(props):
        ref = _ref_of(path)
        if ref not in state and ref not in read:
            return (
                f"binds {path}, but {ref} is no result this conversation still holds - "
                "call the tool again and bind the ref it answers"
            )
        if ref in read:
            return (
                f"binds {path}, but {ref} answered you its values and is on no screen - "
                "write them into a prop a hand may fill (a sentence's text, a list's items, "
                "a key-value's values); a table's rows and a chart's data take a bound result only"
            )
        if _resolved(state, path) is None:
            held = state[ref]
            fields = sorted(held.keys()) if isinstance(held, dict) else []
            return f"binds {path}, which {ref} does not hold - {ref} has {', '.join(fields)}"
    return _unkeyed(props, state)


def _unkeyed(props: dict[str, Any], state: Mapping[str, Any]) -> str | None:
    """Why the fields a table's columns or a chart's keys name are not on the rows it binds.

    Measured on a stored conversation: a bar chart over a product search's
    rows with `xKey: "label"`, `yKey: "value"` - a ranking's fields - drew
    fifty empty bars named "—".
    """
    for prop in ("rows", "data", "items"):
        rows = props.get(prop)
        path = rows.get(BINDING_KEY) if isinstance(rows, dict) else None
        if not isinstance(path, str):
            continue
        bound = _resolved(state, path)
        first = bound[0] if isinstance(bound, list) and bound else None
        if not isinstance(first, dict):
            continue
        columns = props.get("columns") if prop == "rows" else None
        listed = columns if isinstance(columns, list) else []
        keys = [c.get("key") for c in listed if isinstance(c, dict)]
        keys += [props.get(name) for name in ROW_KEY_PROPS]
        missing = [key for key in keys if isinstance(key, str) and key not in first]
        if missing:
            named = "columns" if prop == "rows" else "keys"
            return (
                f"{named} {', '.join(missing)} are no field of the rows it binds "
                f"({path}) - the rows have {', '.join(first)}"
            )
    return None


def _untexted(component: Component, props: dict[str, Any], state: Mapping[str, Any]) -> str | None:
    """Why a list of rows names no field to print, or None.

    A component that declares `textKey` prints one line per item: a word as it
    is, a row by the field `textKey` names. Measured on the chat: a List over a
    ranking's rows with no `textKey` printed each row as raw JSON
    (`{"label": "…", "value": 12}`) - the renderer has no field to choose.
    """
    declared = component.props_schema.get("properties") or {}
    if "textKey" not in declared or isinstance(props.get("textKey"), str):
        return None
    items = props.get("items")
    path = items.get(BINDING_KEY) if isinstance(items, dict) else None
    rows = _resolved(state, path) if isinstance(path, str) else items
    listed = rows if isinstance(rows, list) else []
    first = next((row for row in listed if isinstance(row, dict)), None)
    if first is None:
        return None
    return (
        f"items are rows ({', '.join(map(str, first))}) and no textKey names the field to print - "
        "set textKey to one of them, or write the items as sentences"
    )


def bound_refs(elements: Sequence[dict[str, Any]]) -> set[str]:
    """The refs a screen's elements bind, read before placement so an earlier turn's is recalled."""
    refs: set[str] = set()
    for element in elements:
        props = element.get("props")
        if isinstance(props, str):
            try:
                props = json.loads(props)
            except ValueError:
                continue
        refs.update(_ref_of(path) for path in _bindings(_decoded(props)))
    return refs


def _ref_of(path: str) -> str:
    """The ref a `$state` path reads: `r7` of `/r7/data/items`."""
    return path.strip("/").split("/", 1)[0]


def _is_binding(value: Any) -> bool:
    """Whether a prop value is a `$state` binding rather than a value."""
    return isinstance(value, dict) and isinstance(value.get(BINDING_KEY), str)


def _decoded(value: Any) -> Any:
    """`value` with each binding written as a JSON string read back into the binding.

    `props` travels as a JSON string, and a model writing it can encode a nested
    binding a second time: measured on gemini-3.1-flash-lite, a KeyValue item's
    `value` arrived as `"{\\"$state\\":\\"/r1/data/items/0/raw_material_code\\"}"`
    and the reader saw that text instead of the code. A string that parses to a
    binding means nothing else, so it is read as one.
    """
    if isinstance(value, str):
        text = value.strip()
        if text.startswith("{") and BINDING_KEY in text:
            try:
                inner = json.loads(text)
            except ValueError:
                return value
            if _is_binding(inner):
                return inner
        return value
    if isinstance(value, dict):
        return {key: _decoded(item) for key, item in value.items()}
    if isinstance(value, list):
        return [_decoded(item) for item in value]
    return value


def _bindings(value: Any) -> list[str]:
    """Every `$state` path in a props value, however deep."""
    if isinstance(value, dict):
        binding = value.get(BINDING_KEY)
        if isinstance(binding, str):
            return [binding]
        return [path for item in value.values() for path in _bindings(item)]
    if isinstance(value, list):
        return [path for item in value for path in _bindings(item)]
    return []


def _resolved(state: Mapping[str, Any], path: str) -> Any:
    """What a JSON pointer into the state reaches, or None - as json-render reads `$state`."""
    current: Any = state
    for part in path.strip("/").split("/"):
        if isinstance(current, dict) and part in current:
            current = current[part]
        elif isinstance(current, list) and part.isdigit() and int(part) < len(current):
            current = current[int(part)]
        else:
            return None
    return current


def _bound(error: ValidationError) -> bool:
    """Whether the refused value is a `$state` binding, or an extra key the renderer ignores."""
    if error.validator == "additionalProperties":
        return True
    return isinstance(error.instance, dict) and BINDING_KEY in error.instance
