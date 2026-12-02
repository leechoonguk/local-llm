"""The screen a model's patch lines add up to, as a report stores it."""

from __future__ import annotations

import itertools
import json
import re
from typing import Any
from uuid import uuid4

from opentelemetry.sdk.trace import TracerProvider

from app.agent.screen.place import Screen, bound_refs, place_elements, tangled
from app.agent.screen.spec import Patch
from app.engine.query import today_kst
from app.models.component import Component


TABLE = Component(
    id=uuid4(), code="Table", kind="PRIMITIVE", description="표", props_schema={}, slots=[]
)

PAGED_TABLE = Component(
    id=uuid4(),
    code="Table",
    kind="PRIMITIVE",
    description="표",
    props_schema={
        "type": "object",
        "properties": {
            "columns": {},
            "rows": {"readOnly": True},
            "total": {"type": "integer", "readOnly": True},
            "query": {"type": "object", "readOnly": True},
        },
        "required": ["columns", "rows"],
    },
    slots=[],
)


def _screen() -> Screen:
    return Screen({"Table": TABLE}, TracerProvider().get_tracer("t"))


def test_prose_that_spells_a_database_name_is_refused_with_its_words() -> None:
    """Measured on the reports: "도서관명(-library_name)별로", "(library_title) 엔티티를 기준으로".

    A prose prop naming a field or an entity is refused with the words to write
    instead; a prop that names a field for the renderer (`key`) is no prose.
    """
    text = Component(
        id=uuid4(), code="Text", kind="PRIMITIVE", description="문장", props_schema={}, slots=[]
    )
    names = {"library_name": "도서관명", "library_title": "서명"}
    screen = Screen({"Text": text}, TracerProvider().get_tracer("t"))
    said = {"text": "서명(library_title)을 도서관명(library_name)별로 셌다"}
    keyed = {"text": "도서관명별로 셌다", "key": "library_name"}

    _pieces, refused = place_elements(
        screen, "t", [{"id": "t", "type": "Text", "props": said}], names
    )
    _pieces, taken = place_elements(
        screen, "t", [{"id": "t", "type": "Text", "props": keyed}], names
    )

    assert refused == [
        "t: 글에 데이터 이름을 그대로 썼다 (library_name → 도서관명, library_title → 서명) "
        "- 읽는 사람의 말로 쓴다"
    ]
    assert taken == []


def test_prose_that_spells_a_code_or_a_condition_is_refused_with_its_words() -> None:
    """Measured on the chat: "(status=ACTIVE)" and a raw code beside its word reached the reader.

    A code the screens word is a name the prose never spells, and a condition
    written as a call writes it is refused whole; a code too short to tell
    from a word (`N`, `sum`) and a Latin word that is no code pass.
    """
    text = Component(
        id=uuid4(), code="Text", kind="PRIMITIVE", description="문장", props_schema={}, slots=[]
    )
    names = {"ACTIVE": "대출가능", "reservation_hold": "예약대기"}
    screen = Screen({"Text": text}, TracerProvider().get_tracer("t"))
    said = {"text": "대출가능인 책(status=ACTIVE), reservation_hold(예약대기) 기록"}
    plain = {"text": "ISBN 이 있는 책 중 대출가능인 책, N 열의 sum"}

    _pieces, refused = place_elements(
        screen, "t", [{"id": "t", "type": "Text", "props": said}], names
    )
    _pieces, taken = place_elements(
        screen, "t", [{"id": "t", "type": "Text", "props": plain}], names
    )

    assert refused == [
        "t: 글에 조건을 호출의 꼴로 썼다 (status=ACTIVE) - 열과 값을 읽는 사람의 말로 쓴다 "
        "(예: 대출 가능한 책, 2020년 이후)",
        "t: 글에 데이터 이름을 그대로 썼다 (ACTIVE → 대출가능, reservation_hold → 예약대기) "
        "- 읽는 사람의 말로 쓴다",
    ]
    assert taken == []


def test_a_chart_title_that_repeats_the_heading_above_it_is_dropped() -> None:
    """Measured on the reports: "상위 10개 업체 제품 수" printed twice, one under the other.

    The chart under a heading that says the same keeps no title of its own; a
    chart whose title says something else, or that is no chart, keeps it.
    """
    plain = {"props_schema": {}, "description": "x", "kind": "PRIMITIVE"}
    slots = {"Stack": ["default"]}
    components = {
        code: Component(id=uuid4(), code=code, slots=slots.get(code, []), **plain)
        for code in ("Stack", "Heading", "BarChart", "Text")
    }
    screen = Screen(components, TracerProvider().get_tracer("t"))
    elements = [
        {"id": "s", "type": "Stack", "children": ["h", "same", "h2", "prose", "other"]},
        {"id": "h", "type": "Heading", "props": {"text": "상위 10개 업체 제품 수"}},
        {"id": "same", "type": "BarChart", "props": {"title": "상위 10개 업체 제품 수 "}},
        {"id": "h2", "type": "Heading", "props": {"text": "연도별"}},
        {"id": "prose", "type": "Text", "props": {"title": "연도별"}},
        {"id": "other", "type": "BarChart", "props": {"title": "연도별"}},
    ]

    _pieces, problems = place_elements(screen, "s", elements)

    assert problems == []
    assert "title" not in screen.placed["same"]["props"]
    assert screen.placed["prose"]["props"]["title"] == "연도별"
    assert screen.placed["other"]["props"]["title"] == "연도별"


def test_a_tree_whose_shape_says_its_root_is_placed_on_it() -> None:
    """The three screens refused in conversation agent-eval-1791176299965, 45 s a try.

    A Table naming a child it cannot draw keeps none; a `root` naming an inner
    element, or an id never sent, is the one element nothing names. A tree of
    two tops, or a sent element a Table names, is hung under a Stack around the
    root - its intent was plain, and a refusal cost a model call.
    """
    stack = Component(
        id=uuid4(),
        code="Stack",
        kind="PRIMITIVE",
        description="쌓기",
        props_schema={},
        slots=["default"],
    )

    def placed(root: str, elements: list[dict[str, Any]]) -> list[str]:
        screen = Screen({"Table": TABLE, "Stack": stack}, TracerProvider().get_tracer("t"))
        _pieces, problems = place_elements(screen, root, elements)
        return problems or [f"root={screen.root}"]

    wrapped = [
        {"id": "stack", "type": "Stack", "children": ["root"]},
        {"id": "root", "type": "Table", "children": ["table1"]},
    ]
    alone = [{"id": "root", "type": "Table", "children": ["table1"]}]
    two = [{"id": "a", "type": "Table"}, {"id": "b", "type": "Table"}]
    named = [
        {"id": "t", "type": "Table", "children": ["u"]},
        {"id": "u", "type": "Table"},
    ]
    unnamed = "어느 요소의 children 에도 없다 - 그리려면 root 아래 요소의 children 에 넣는다"

    assert placed("root", wrapped) == ["root=stack"]
    assert placed("table1", alone) == ["root=root"]
    assert placed("a", two) == ["root=screen"]
    assert placed("t", named) == ["root=screen"]
    assert placed("ghost", two) == [
        "root 'ghost' 가 elements 에 없다 - root 는 맨 바깥 요소의 id 다",
        f"a: {unnamed}",
        f"b: {unnamed}",
    ]


def test_an_element_sent_without_props_is_stored_with_empty_props() -> None:
    """The measured report: a root Stack sent with no `props` was stored that way.

    The screen drew it; the PDF renderer read `element.props` and threw, so the
    report could not be downloaded. Every placed element carries its props.
    """
    stack = Component(
        id=uuid4(), code="Stack", kind="PRIMITIVE", description="쌓기", props_schema={}, slots=[]
    )
    screen = Screen({"Stack": stack}, TracerProvider().get_tracer("t"))

    _pieces, problems = place_elements(screen, "root", [{"id": "root", "type": "Stack"}])

    assert problems == []
    assert screen.placed["root"]["props"] == {}


def test_a_screen_is_its_root_its_elements_and_the_state_it_binds() -> None:
    """A screen is its root, its elements and the state; no root among them is no screen."""
    named = _screen()
    for piece in (
        Patch(op="add", path="/root", value="t"),
        Patch(op="add", path="/elements/t", value={"type": "Table", "props": {}}),
    ):
        named.handle(piece)
    assert named.spec({"r1": {"total": 1}}) == {
        "root": "t",
        "elements": {"t": {"type": "Table", "props": {}}},
        "state": {"r1": {"total": 1}},
    }

    unrooted = _screen()
    unrooted.handle(Patch(op="add", path="/elements/s", value={"type": "Table"}))
    assert unrooted.spec({}) is None

    assert _screen().spec({}) is None


def test_the_screens_words_are_its_elements_text_props_in_reading_order() -> None:
    """The transcript's text and the eval's `says` read the screen's words off its elements.

    A heading and a paragraph each carry one; a table carries none and adds
    no line, so a Table-only answer reads as an empty text, which the turn
    does not refuse. The words follow the tree from its root, not the order
    the pieces landed: the chat's title is placed after the model's body and
    still reads first.
    """
    heading = Component(
        id=uuid4(), code="Heading", kind="PRIMITIVE", description="제목", props_schema={}, slots=[]
    )
    text = Component(
        id=uuid4(), code="Text", kind="PRIMITIVE", description="본문", props_schema={}, slots=[]
    )
    stack = Component(
        id=uuid4(), code="Stack", kind="PRIMITIVE", description="묶음", props_schema={}, slots=[]
    )
    screen = Screen(
        {"Table": TABLE, "Heading": heading, "Text": text, "Stack": stack},
        TracerProvider().get_tracer("t"),
    )
    assert screen.text() == ""
    for element_id, value in (
        ("p", {"type": "Text", "props": {"text": "본문"}}),
        ("t", {"type": "Table", "props": {"rows": {"$state": "/r1/data/items"}}}),
        ("h", {"type": "Heading", "props": {"text": "제목"}}),
        ("s", {"type": "Stack", "props": {}, "children": ["h", "t", "p"]}),
    ):
        screen.handle(Patch(op="add", path=f"/elements/{element_id}", value=value))
    screen.handle(Patch(op="add", path="/root", value="s"))
    assert screen.text() == "제목\n본문"


def test_a_screen_whose_children_loop_reads_each_element_once_and_ends() -> None:
    """Nothing refuses a child that names its own ancestor, so the walk does not loop on it.

    A model can write `a`'s children as `["b"]` and `b`'s as `["a"]`; the
    words are each element's once, and the turn that reads them still ends.
    """
    text = Component(
        id=uuid4(), code="Text", kind="PRIMITIVE", description="본문", props_schema={}, slots=[]
    )
    screen = Screen({"Text": text}, TracerProvider().get_tracer("t"))
    for element_id, value in (
        ("a", {"type": "Text", "props": {"text": "가"}, "children": ["b"]}),
        ("b", {"type": "Text", "props": {"text": "나"}, "children": ["a"]}),
    ):
        screen.handle(Patch(op="add", path=f"/elements/{element_id}", value=value))
    screen.handle(Patch(op="add", path="/root", value="a"))
    assert screen.text() == "가\n나"
    # Drawn, the loop is drawn forever: such a screen is never stored.
    assert screen.spec({}) is None


def test_a_child_written_inline_is_placed_under_its_own_id() -> None:
    """The measured flash-lite mistake: a Stack listed whole elements as its children.

    The renderer looks children up by id, so the stack drew empty. Each inline
    element - nested ones too - is placed as `<parent>-<n>`; a child that is
    neither an id nor an element is dropped.
    """
    screen = _screen()
    stack = {
        "type": "Table",
        "children": [
            "kept",
            {"type": "Table", "children": [{"type": "Table"}]},
            42,
        ],
    }

    out = screen.handle(Patch(op="add", path="/elements/s", value=stack))

    assert [(p.path, p.value.get("children")) for p in out if isinstance(p, Patch)] == [
        ("/elements/s", ["kept", "s-2"]),
        ("/elements/s-2", ["s-2-1"]),
        ("/elements/s-2-1", None),
    ]


METRIC = Component(
    id=uuid4(),
    code="Metric",
    kind="PRIMITIVE",
    description="지표",
    props_schema={
        "type": "object",
        "properties": {
            "label": {"type": "string"},
            "value": {"type": ["number", "string"], "readOnly": True},
            "tone": {"type": "string", "enum": ["error", "success"]},
            "columns": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {"key": {"type": "string"}},
                    "additionalProperties": False,
                },
            },
        },
        "required": ["label", "value"],
        "additionalProperties": False,
    },
    slots=[],
)


def test_a_primitive_is_held_to_its_rows_schema_and_a_binding_fits_any_value() -> None:
    """An undeclared prop is dropped; a missing required prop or a bad value refuses the element.

    The refusals are kept - a report hands them back to be fixed - and an
    element the reader would see as an empty caption never reaches the wire.
    """
    screen = Screen({"Metric": METRIC}, TracerProvider().get_tracer("t"), {"r1": {"total": 3}})

    def place(element_id: str, props: dict[str, object]) -> list[Patch]:
        value = {"type": "Metric", "props": props, "children": []}
        return screen.handle(Patch(op="add", path=f"/elements/{element_id}", value=value))

    columns = [{"key": "a", "width": 2}]
    bound = place(
        "m", {"label": "건수", "value": {"$state": "/r1/total"}, "columns": columns, "width": 3}
    )
    missing = place("n", {"label": "건수"})
    wrong = place("o", {"label": "건수", "value": {"$state": "/r1/total"}, "tone": "blue"})

    # A nested key the row does not name is left for the renderer to ignore.
    kept = {"label": "건수", "value": {"$state": "/r1/total"}, "columns": columns}
    assert [p.value["props"] for p in bound if isinstance(p, Patch)] == [kept]
    assert (missing, wrong) == ([], [])
    assert screen.refused == [
        "n (Metric): 'value' is a required property",
        "o (Metric): 'blue' is not one of ['error', 'success']",
    ]


def test_a_refused_element_is_unlisted_by_its_parent_whichever_lands_first() -> None:
    """A parent naming a refused child would send the renderer after nothing.

    Placed before the refusal, the parent is written again without the id;
    placed after, it lands without it. Measured: a refused KeyValue left its
    Stack naming `info`, and the whole answer read as broken.
    """
    screen = Screen({"Metric": METRIC, "Table": TABLE}, TracerProvider().get_tracer("t"))

    def place(element_id: str, value: dict[str, object]) -> list[Patch]:
        return screen.handle(Patch(op="add", path=f"/elements/{element_id}", value=value))

    place("main", {"type": "Table", "props": {}, "children": ["m", "n"]})
    out = place("n", {"type": "Metric", "props": {"value": 3}, "children": []})
    later = place("aside", {"type": "Table", "props": {}, "children": ["n", "m"]})

    assert [(p.path, p.value["children"]) for p in out if isinstance(p, Patch)] == [
        ("/elements/main", ["m"])
    ]
    assert [p.value["children"] for p in later if isinstance(p, Patch)] == [["m"]]
    assert screen.elements == {"main": ["m"], "aside": ["m"]}
    assert screen.refused == ["n (Metric): 'label' is a required property"]


def test_a_binding_is_held_to_the_state_the_turn_has() -> None:
    """The measured report: a Table over a ranking named columns no rank row carries.

    Twenty empty rows under a correct heading. A column key must be a field of
    the rows it binds, and a `$state` path must name a ref the state holds and
    resolve there - an earlier turn's ref is recalled into the state before the
    screen is judged, so one still missing would draw blanks. A prop the row
    marks `readOnly` - rows, a count - written out by hand is no tool's answer
    and is refused, measured on a report whose Metrics were typed numbers.
    """
    ranked = {"items": [{"key": "a", "label": "A", "row_count": 3}]}
    state = {"r2": {"total": 56, "data": ranked, "query": {"tool": "t", "arguments": {}}}}
    components = {"Table": PAGED_TABLE, "Metric": METRIC}
    screen = Screen(components, TracerProvider().get_tracer("t"), state)

    def place(element_id: str, element_type: str, props: dict[str, object]) -> bool:
        value = {"type": element_type, "props": props, "children": []}
        return bool(screen.handle(Patch(op="add", path=f"/elements/{element_id}", value=value)))

    named = [{"key": "business_name", "label": "업체명"}, {"key": "row_count", "label": "수"}]
    assert not place("t1", "Table", {"rows": {"$state": "/r2/data/items"}, "columns": named})
    assert place("t2", "Table", {"rows": {"$state": "/r2/data/items"}, "columns": named[1:]})
    assert not place("m1", "Metric", {"label": "n", "value": {"$state": "/r2/count"}})
    assert place("m2", "Metric", {"label": "n", "value": {"$state": "/r2/data/items/0/label"}})
    assert not place("m3", "Metric", {"label": "n", "value": {"$state": "/r9/total"}})
    assert not place("t3", "Table", {"rows": {"$state": "/r9/data/items"}, "columns": named})
    assert not place("t4", "Table", {"rows": [{"type": "과자", "desc": "..."}], "columns": named})
    assert not place("m4", "Metric", {"label": "n", "value": 56})
    written = (
        'is written by hand - bind a result: {"$state": "/<ref>/data/items"} for rows, '
        '"/<ref>/total" for a count'
    )
    unheld = "but r9 is no result this conversation still holds - call the tool again"
    assert screen.refused == [
        "t1 (Table): columns business_name are no field of the rows it binds (/r2/data/items) "
        "- the rows have key, label, row_count",
        "m1 (Metric): binds /r2/count, which r2 does not hold - r2 has data, query, total",
        f"m3 (Metric): binds /r9/total, {unheld} and bind the ref it answers",
        f"t3 (Table): binds /r9/data/items, {unheld} and bind the ref it answers",
        f"t4 (Table): rows {written}",
        f"m4 (Metric): value {written}",
    ]


def test_a_binding_encoded_twice_in_the_props_string_is_read_as_the_binding() -> None:
    """The measured KeyValue: its item's value was the binding's JSON text, not the binding.

    `props` is a JSON string, and the model encoded the nested `$state` again,
    so the reader saw `{"$state": ...}` where the code belonged and no result
    was bound. The string parses to a binding and means nothing else, so it is
    placed as one, and the ref it reads is recalled like any other. Sent as an
    object instead (claude-sonnet-5-5 does, measured 2026-10-20), the element is
    placed the same.
    """
    key_value = Component(
        id=uuid4(),
        code="KeyValue",
        kind="PRIMITIVE",
        description="항목·값",
        props_schema={
            "type": "object",
            "properties": {"items": {"type": "array"}},
            "required": ["items"],
        },
        slots=[],
    )
    state = {"r1": {"total": 1, "data": {"items": [{"code": "B2000174000000"}]}, "query": {}}}
    screen = Screen({"KeyValue": key_value}, TracerProvider().get_tracer("t"), state)
    binding = json.dumps({"$state": "/r1/data/items/0/code"})
    broken = '{"$state": "/r1/data'
    props = {
        "items": [
            {"label": "코드", "value": binding},
            {"label": "비고", "value": "{없음}"},
            {"label": "깨짐", "value": broken},
        ]
    }
    elements = [{"id": "kv", "type": "KeyValue", "props": json.dumps(props), "children": []}]

    assert bound_refs(elements) == {"r1"}
    _pieces, problems = place_elements(screen, "kv", elements)

    assert problems == []
    assert screen.placed["kv"]["props"]["items"] == [
        {"label": "코드", "value": {"$state": "/r1/data/items/0/code"}},
        {"label": "비고", "value": "{없음}"},
        {"label": "깨짐", "value": broken},
    ]
    as_object = [{"id": "kv", "type": "KeyValue", "props": props, "children": []}]
    again = Screen({"KeyValue": key_value}, TracerProvider().get_tracer("t"), state)
    assert bound_refs(as_object) == {"r1"}
    assert place_elements(again, "kv", as_object)[1] == []
    assert again.placed["kv"]["props"] == screen.placed["kv"]["props"]


def test_a_table_over_a_page_is_told_the_whole_it_is_a_page_of() -> None:
    """The measured report: twenty rows headed 제품 목록 with 39,325 behind them.

    A `rows` bound to `/<ref>/data/items` gets `total` bound to `/<ref>/total`
    and `query` - the request the page is one page of, what the whole is
    downloaded by - to `/<ref>/query`, when the row declares them and the
    model set none or wrote one by hand (measured: three screens of twenty
    refused for a typed `query`) - the whole is the tool's. Literal `rows` are
    refused; a row without them is left alone.
    """
    query = {"tool": "library_search_titles", "arguments": {}}
    state = {"r2": {"total": 39325, "data": {"items": [{"key": "a"}]}, "query": query}}
    screen = Screen({"Table": PAGED_TABLE}, TracerProvider().get_tracer("t"), state)
    columns = [{"key": "key", "label": "키"}]

    def place(element_id: str, props: dict[str, object]) -> dict[str, object]:
        value = {"type": "Table", "props": props, "children": []}
        [patch] = screen.handle(Patch(op="add", path=f"/elements/{element_id}", value=value))
        assert isinstance(patch, Patch)
        return patch.value["props"]

    told = place("t1", {"rows": {"$state": "/r2/data/items"}, "columns": columns})
    assert (told["total"], told["query"]) == ({"$state": "/r2/total"}, {"$state": "/r2/query"})
    typed = {"rows": {"$state": "/r2/data/items"}, "columns": columns, "total": 7}
    assert place("t2", typed)["total"] == {"$state": "/r2/total"}
    one = place("t3", {"rows": {"$state": "/r2/data/items/0"}, "columns": columns})
    assert "total" not in one and "query" not in one
    literal = {"type": "Table", "props": {"rows": [{"key": "a"}], "columns": columns}}
    assert screen.handle(Patch(op="add", path="/elements/t5", value=literal)) == []

    bare = Screen({"Table": TABLE}, TracerProvider().get_tracer("t"), state)
    value = {"type": "Table", "props": {"rows": {"$state": "/r2/data/items"}, "columns": columns}}
    [patch] = bare.handle(Patch(op="add", path="/elements/t4", value=value))
    assert isinstance(patch, Patch) and "total" not in patch.value["props"]


def test_a_ref_whose_values_went_to_the_model_is_never_bound() -> None:
    """The measured product: a KeyValue bound fifteen paths under its detail reads' refs.

    A detail's values were answered to the model and are on no screen, so the
    reader got fifteen blanks. Its ref is refused as a binding with what to do
    instead; a bound ref beside it is judged as before.
    """
    screen = Screen(
        {"Table": TABLE}, TracerProvider().get_tracer("t"), {"r1": {"total": 2}}, {"r2"}
    )
    detail = {"type": "Table", "props": {"rows": {"$state": "/r2/data/items/0/labels"}}}
    page = {"type": "Table", "props": {"rows": {"$state": "/r1/total"}}}

    screen.handle(Patch(op="add", path="/elements/d", value=detail))
    screen.handle(Patch(op="add", path="/elements/p", value=page))

    assert screen.refused == [
        "d (Table): binds /r2/data/items/0/labels, but r2 answered you its values and is on "
        "no screen - write them into a prop a hand may fill (a sentence's text, a list's "
        "items, a key-value's values); a table's rows and a chart's data take a bound result only"
    ]
    assert list(screen.placed) == ["p"]


def _plain(*codes: str) -> dict[str, Component]:
    """Components with no schema, a Stack with a slot."""
    return {
        code: Component(
            id=uuid4(),
            code=code,
            kind="PRIMITIVE",
            description=code,
            props_schema={},
            slots=["default"] if code == "Stack" else [],
        )
        for code in codes
    }


def test_an_element_no_parent_names_is_hung_under_the_root_in_the_order_it_was_sent() -> None:
    """Measured: "intro: 어느 요소의 children 에도 없다" - nine refusals, 276 s in twenty turns.

    The sentence sent before the table and named by nothing lands before it;
    a second element under a used id is placed under one of its own, and the
    same element sent twice is one.
    """
    screen = Screen(_plain("Stack", "Text", "Table"), TracerProvider().get_tracer("t"))
    elements = [
        {"id": "intro", "type": "Text", "props": {"text": "업소 목록"}},
        {"id": "s", "type": "Stack", "children": ["t"]},
        {"id": "t", "type": "Table"},
        {"id": "t", "type": "Table"},
        {"id": "t", "type": "Text", "props": {"text": "끝"}},
        {"id": "t", "type": "Text", "props": {"text": "정말 끝"}},
    ]

    _pieces, problems = place_elements(screen, "s", elements, claims=False)
    bare = Screen(_plain("Text"), TracerProvider().get_tracer("t"))
    texts = [{"id": name, "type": "Text", "props": {"text": name}} for name in ("a", "b")]
    _pieces, unwrapped = place_elements(bare, "a", texts, claims=False)

    assert problems == []
    assert screen.elements["s"] == ["intro", "t", "t-2", "t-3"]
    # With no Stack in the catalog there is nothing to hang them under, and the refusal says so.
    assert unwrapped == [
        "b: 어느 요소의 children 에도 없고 root 'a' 의 Text 는 자식을 담지 못한다 - "
        "이 카탈로그에는 자식을 담는 요소가 없어 한 호출에 요소 하나만 그린다"
    ]


def test_an_element_its_parent_cannot_hold_is_refused_with_a_way_this_catalog_has() -> None:
    """Measured on oMLX Qwen3.6-35B: one refusal sent five times over, its advice impossible.

    A second element under a root that draws no children was told to go into
    the children of an element under the root. The refusal names the parent
    that cannot hold it and the types that can - or that the catalog has none.
    """
    tracer = TracerProvider().get_tracer("t")
    pair = [
        {"id": "t", "type": "Table", "children": ["m"]},
        {"id": "m", "type": "Metric"},
    ]
    held = _plain("Table", "Metric") | {
        "Titled": Component(
            id=uuid4(),
            code="Titled",
            kind="COMPOSITE",
            description="Titled",
            props_schema={},
            slots=["default"],
        )
    }

    bare = _plain("Table", "Metric")

    _pieces, alone = place_elements(Screen(bare, tracer), "t", pair, claims=False)
    _pieces, holder = place_elements(Screen(held, tracer), "t", pair, claims=False)
    _pieces, beside = place_elements(
        Screen(held, tracer), "t", [{"id": "t", "type": "Table"}, pair[1]], claims=False
    )
    _pieces, one = place_elements(Screen(bare, tracer), "t", pair[:1], claims=False)
    # A root some element names is no reason to hide whose `children` the element was taken from.
    _pieces, inner = place_elements(
        Screen(held, tracer),
        "t",
        [{"id": "s", "type": "Titled", "children": ["t"]}, *pair],
        claims=False,
    )
    # `children` that is no list names nothing.
    _pieces, odd = place_elements(
        Screen(bare, tracer), "t", [{"id": "t", "type": "Table", "children": 5}], claims=False
    )

    assert alone == [
        "m: t 의 children 에 있지만 Table 는 자식을 담지 못한다 - "
        "이 카탈로그에는 자식을 담는 요소가 없어 한 호출에 요소 하나만 그린다"
    ]
    assert holder == [
        "m: t 의 children 에 있지만 Table 는 자식을 담지 못한다 - "
        "자식을 담는 요소(Titled)를 root 로 두고 그 children 에 넣는다"
    ]
    assert beside == [
        "m: 어느 요소의 children 에도 없고 root 't' 의 Table 는 자식을 담지 못한다 - "
        "자식을 담는 요소(Titled)를 root 로 두고 그 children 에 넣는다"
    ]
    # The way out it names is one the placement takes.
    assert one == []
    assert inner == [
        "s: 어느 요소의 children 에도 없다 - 그리려면 root 아래 요소의 children 에 넣는다",
        "m: t 의 children 에 있지만 Table 는 자식을 담지 못한다 - "
        "자식을 담는 요소(Titled)를 root 로 두고 그 children 에 넣는다",
    ]
    assert odd == []


def test_a_chart_whose_keys_are_no_field_of_its_rows_is_refused_with_the_fields() -> None:
    """Measured on a stored conversation: a bar chart over search rows keyed `label`/`value`.

    Fifty empty bars named "—": the keys are a ranking's fields, the rows a
    product page's. The refusal names the fields the rows have.
    """
    state = {"r1": {"status": "ok", "total": 1, "data": {"items": [{"product_name": "라면"}]}}}
    screen = Screen(_plain("BarChart"), TracerProvider().get_tracer("t"), state)
    chart = {
        "data": {"$state": "/r1/data/items"},
        "xKey": "label",
        "yKey": "value",
    }

    _pieces, problems = place_elements(
        screen, "c", [{"id": "c", "type": "BarChart", "props": chart}], claims=False
    )

    assert problems == [
        "c (BarChart): keys label, value are no field of the rows it binds "
        "(/r1/data/items) - the rows have product_name"
    ]


def test_a_list_of_rows_without_a_text_key_is_refused_with_the_fields() -> None:
    """Measured on the chat: a List over a ranking printed each row as raw JSON.

    Bound or written, rows of fields need `textKey`; words need none, and a
    component that declares no `textKey` (KeyValue's pairs) is not asked.
    """
    listing = Component(
        id=uuid4(),
        code="List",
        kind="PRIMITIVE",
        description="목록",
        props_schema={"type": "object", "properties": {"items": {}, "textKey": {"type": "string"}}},
        slots=[],
    )
    ranking = {"items": [{"label": "라면", "value": 12}]}
    state = {"r1": {"status": "ok", "total": 1, "data": ranking}}
    tracer = TracerProvider().get_tracer("t")
    bound = {"items": {"$state": "/r1/data/items"}}
    written = {"items": [{"label": "라면", "value": 12}]}
    cases = [bound, written, {**bound, "textKey": "label"}, {"items": ["라면", "과자"]}]

    refused = [
        place_elements(
            Screen({"List": listing}, tracer, state),
            "l",
            [{"id": "l", "type": "List", "props": props}],
            claims=False,
        )[1]
        for props in cases
    ]
    _pieces, unasked = place_elements(
        Screen(_plain("KeyValue"), tracer, state),
        "k",
        [{"id": "k", "type": "KeyValue", "props": written}],
        claims=False,
    )

    expected = (
        "l (List): items are rows (label, value) and no textKey names the field to print - "
        "set textKey to one of them, or write the items as sentences"
    )
    assert refused == [[expected], [expected], [], []]
    assert unasked == []


def _claimed(text: str, state: dict[str, Any], *, bind: str | None = None) -> list[str]:
    tracer = TracerProvider().get_tracer("t")
    screen = Screen(_plain("Stack", "Text", "Metric"), tracer, state, today=today_kst())
    elements: list[dict[str, Any]] = [
        {"id": "s", "type": "Stack", "children": ["x", "m"]},
        {"id": "x", "type": "Text", "props": {"text": text, "tone": "secondary"}},
        {"id": "m", "type": "Metric", "props": {"value": {"$state": f"/{bind or 'r1'}/total"}}},
    ]
    return place_elements(screen, "s", elements)[1]


def test_what_the_prose_says_is_held_to_what_the_results_hold() -> None:
    """Measured on the chat's question set: a kind claimed over a read of every kind.

    A count must be a number a result holds (a sum or difference of two
    counts too); a closed-vocabulary word the domain claims by (`영어` for
    `language_code=eng`) must be a condition a result was read with, or a
    group it holds; a year must be in a result. Each problem is marked as a
    claim, so the model may read again to back it. A sentence that puts the
    word out of the claim (`관계없이`) claims nothing, and a screen that read
    nothing is not held.
    """
    titles = {
        "status": "ok",
        "total": 2979,
        "data": {"items": [{"isbn": "1", "language_code": "eng"}]},
        "query": {"tool": "library_search_titles", "arguments": {"language_code": []}},
    }
    by_language = {
        "status": "ok",
        "total": 2,
        "row_total": 2979,
        "data": {
            "items": [
                {"key": "eng", "label": "eng", "row_count": 1273},
                {"key": "kor", "label": "kor", "row_count": 1706},
            ]
        },
        "query": {"tool": "library_rank_titles", "arguments": {"published_year": ["2024"]}},
    }

    said = "영어 책은 총 2,979권, 그중 2,980권이 2023년에 나왔다"
    wrong = _claimed(said, {"r1": titles})
    held = _claimed("영어 1,273권, 한국어 1,706권 - 433권 차이 (2024년)", {"r1": by_language})
    unclaimed = _claimed("언어와 관계없이 영어 2,979권", {"r1": titles})

    assert wrong == [
        "읽지 않은 주장 - x: 2,980 은 읽은 어느 결과의 수도 아니다 - 건수는 결과의 total 에 "
        '{"$state":"/<ref>/total"} 로 바인딩하거나, 그 수를 세는 조회를 다시 한다',
        "읽지 않은 주장 - x: 2023년 은 읽은 어느 결과의 조건·행에도 없다 - 그 해로 조회하거나 "
        "문장에서 뺀다",
        "읽지 않은 주장 - x: '영어' 라고 썼지만 어느 결과도 그 조건(language_code=eng)으로 읽지 "
        "않았다 - 그 조건으로 다시 조회해 바인딩하거나, 읽은 조건대로 문장을 고친다",
    ]
    assert held == []
    assert unclaimed == []
    asked = {**titles, "query": {"arguments": {"language_code": ["eng"]}}}
    assert _claimed("영어 책은 총 2,979권", {"r1": asked}) == []
    assert not [p for p in _claimed("안녕, 12345개", {}) if p.startswith("읽지 않은 주장")]


def test_a_count_is_said_beside_the_condition_of_the_result_that_holds_it() -> None:
    """Measured on the chat: "'24개월'이 가장 많았고(2,438건)" where 2,438 was the 18개월 read's.

    A count stands next to the condition its own result was read with, or
    the group whose count it is; a condition every result shares tells none
    apart, and a count with no condition before it in its sentence passes.
    """

    def shelf_life(months: str, total: int) -> dict[str, Any]:
        arguments = {
            "functionality_name": ["유산균 증식 및 유해균 억제"],
            "shelf_life_text": months,
        }
        return {
            "status": "ok",
            "total": total,
            "data": {"items": []},
            "query": {"tool": "library_search_titles", "arguments": arguments},
        }

    reads = {"r6": shelf_life("18개월", 2438), "r7": shelf_life("24개월", 1676)}
    swapped = "소비기한은 '제조일로부터 24개월'이 가장 많았고(2,438건), 다음이 18개월(1,676건)"
    misplaced = _claimed(swapped, reads, bind="r6")
    assert len(misplaced) == 2
    assert misplaced[0].startswith(
        "읽지 않은 주장 - x: 2,438 은 '24개월' 로 읽은 결과의 수가 아니다 - r6 의 수다"
    )
    assert _claimed("18개월이 가장 많고(2,438건), 다음이 24개월(1,676건)", reads, bind="r6") == []

    by_status = {
        "status": "ok",
        "total": 2,
        "row_total": 2979,
        "data": {
            "items": [
                {"key": "ACTIVE", "label": "영업중", "row_count": 1273},
                {"key": "CLOSED", "label": "폐업", "row_count": 1706},
            ]
        },
        "query": {"tool": "library_rank_titles", "arguments": {"group_by": "status"}},
    }
    assert len(_claimed("영업중 1,706곳", {"r1": by_status})) == 1
    assert _claimed("영업중 1,273곳, 폐업 1,706곳", {"r1": by_status}) == []
    # The total after a group's count is no group's: the mark spoke for the count before it.
    assert _claimed("폐업 1,706곳 등 총 2,979곳", {"r1": by_status}) == []
    # Replayed on the recorded field answers: a ranking's own group count after one of
    # its groups ("소스 등 … 76개") is that ranking's, and a group named by a condition
    # every result shares ("고추") tells no result apart.
    by_type = {
        "status": "ok",
        "total": 76,
        "row_total": 8262,
        "data": {"items": [{"key": "소스", "label": "소스", "row_count": 120}]},
        "query": {"tool": "library_rank_titles", "arguments": {"product_name": "누룽지"}},
    }
    assert _claimed("혼합제제·소스 등 76개 유형", {"r1": by_type}) == []
    by_title = {
        "status": "ok",
        "total": 4,
        "row_total": 320,
        "data": {"items": [{"key": "고추", "label": "고추", "row_count": 160}]},
        "query": {"tool": "library_rank_titles", "arguments": {"title": "고추"}},
    }
    agents = {
        "status": "ok",
        "total": 332,
        "data": {"items": []},
        "query": {"tool": "library_search_titles", "arguments": {"title": "고추"}},
    }
    assert _claimed("고추 계열 기준은 332건", {"r1": by_title, "r3": agents}, bind="r3") == []


def test_a_measure_or_a_fact_named_must_stand_on_a_read_that_holds_it() -> None:
    """Measured on the chat: a nutrient and a health claim said over reads that held neither.

    The model's knowledge chooses what to read; what the screen says of a
    measured value (`DOMAIN.measures`: `대출 건수`) must be a column a bound
    result holds, and a declared fact (`DOMAIN.facts`: a branch holding the
    edition) must stand on a read that carries it - asked by its argument, a
    row holding its field, or a tool that reads it. `관계없이` does not excuse
    a measure.
    """
    holdings = {
        "status": "ok",
        "total": 3,
        "data": {"items": [{"isbn": "1", "title": "한국사"}]},
        "query": {"tool": "library_rank_titles", "arguments": {"subject_code": ["911"]}},
    }
    loans = {
        "status": "ok",
        "total": 3,
        "data": {"items": [{"isbn": "1", "latest_loan_count": 8}]},
        "query": {"tool": "library_search_titles", "arguments": {"subject_code": ["911"]}},
    }
    unread = _claimed("한국사는 대출 건수가 많습니다 (3권)", {"r1": holdings})
    assert unread == [
        "읽지 않은 주장 - x: '대출 건수' 라고 썼지만 어느 결과도 최근 달 대출 수 값을 담지 "
        "않았다 - title 을 읽어 그 값을 바인딩하거나, 문장에서 뺀다"
    ]
    assert _claimed("한국사는 대출 건수가 많습니다 (3권)", {"r1": loans}) == []
    assert _claimed("대출 건수 여부와 관계없이 3권", {"r1": holdings}) != []

    said = "세 권 모두 소장 지점이 있다 - 3권"
    unbacked = _claimed(said, {"r1": holdings})
    assert [problem.split(" - ")[1] for problem in unbacked] == [
        "x: 지점의 소장을 말했지만 어느 결과도 지점별 소장을 담지 않았다"
    ]
    asked = {**holdings, "query": {"arguments": {"branch_name": ["중앙도서관"]}}}
    assert _claimed(said, {"r1": asked}) == []
    rows = {**holdings, "data": {"items": [{"branch_name": "중앙도서관"}]}}
    assert _claimed(said, {"r1": rows}) == []
    branches = {**holdings, "query": {"tool": "library_rank_holdings"}}
    assert _claimed(said, {"r1": branches}) == []


def test_a_period_a_bound_result_was_narrowed_by_is_said() -> None:
    """Measured: a newest-first answer read `report_year>=2020` beside its order and said nothing.

    The year bound of a result the screen binds is said in its prose; the
    server's own bound up to today is the footnote's, not the model's to say.
    """
    newest = {
        "status": "ok",
        "total": 31396,
        "data": {"items": []},
        "query": {
            "tool": "library_search_titles",
            "arguments": {
                "where": ["report_year>=2020"],
                "record_month": ["202501"],
                "report_date_to": today_kst().strftime("%Y%m%d"),
                "report_date_from": "20190101",
            },
        },
    }

    unsaid = _claimed("최근 보고된 제품 31,396개", {"r1": newest})
    said = _claimed("2019년 1월부터 2020년 이후 2025년 1월까지 31,396개", {"r1": newest})

    assert [problem.split(" 기간 조건")[0] for problem in unsaid] == [
        "m: r1 는 2020년",
        "m: r1 는 2025년",
        "m: r1 는 2019년",
    ]
    assert said == []


def test_a_screen_saying_its_period_is_never_refused_by_the_count_check() -> None:
    """Measured: "최근 1년간 회수된 제품" from 2025-10-07 spent six refusals and ended unanswered.

    "2025-10-07 이후" was refused as a count of 2,025 and, the date taken out,
    the period check asked for it back. Every way prose says the bound - a
    day, a month, a year, a range up to today - satisfies the period check
    and is no count; a year-shaped number before a counter still is one.
    """
    since = today_kst().replace(year=today_kst().year - 1)
    recalls = {
        "status": "ok",
        "total": 5,
        "row_total": 717,
        "data": {"items": [{"key": "과자", "label": "과자", "row_count": 40}]},
        "query": {
            "tool": "library_rank_titles",
            "arguments": {
                "record_kind": ["recall"],
                "recorded_date_from": since.strftime("%Y%m%d"),
            },
        },
    }
    year, now = since.year, today_kst().year
    ways = [
        since.strftime("%Y-%m-%d 이후 회수 717건"),
        since.strftime("%Y.%m.%d부터 ") + today_kst().strftime("%Y.%m.%d까지 717건"),
        since.strftime("%Y/%m/%d ~ ") + today_kst().strftime("%Y/%m/%d"),
        since.strftime("%Y%m 이후 717건"),
        f"{year}년 {since.month}월 {since.day}일부터 {now}년 오늘까지 717건",
        f"{year}~{now} 기간 717건",
        f"{year}년 이후 717건",
    ]

    for said in ways:
        assert _claimed(said, {"r1": recalls}) == [], said
    # With no day to run to, only the bound's own year is the prose's to name.
    undated = Screen(_plain("Text"), TracerProvider().get_tracer("t"), {"r1": recalls})
    text = {"id": "x", "type": "Text", "props": {"text": f"{year}년부터 {now + 1}년까지"}}
    assert [p.split(" 은")[0] for p in place_elements(undated, "x", [text])[1]] == [
        f"읽지 않은 주장 - x: {now + 1}년"
    ]
    unsaid = _claimed("최근 1년간 717건", {"r1": recalls})
    assert unsaid[0].endswith(since.strftime("'%Y-%m-%d 이후'처럼 밝힌다"))
    assert _claimed(f"{year}건이 회수됐다 ({year}년 이후)", {"r1": recalls})[0].startswith(
        f"읽지 않은 주장 - x: {year} 은"
    )


def test_a_top_n_the_bound_rows_do_not_number_is_refused_with_the_count() -> None:
    """Measured on the chat: "상위 5건" written over a fourteen-row table."""
    ranking = {
        "status": "ok",
        "total": 14,
        "data": {"items": [{"key": str(n), "row_count": n} for n in range(14)]},
    }

    wrong = _drawn("상위 5건을 표로 보였다", {"r1": ranking})
    right = _drawn("상위 14건을 표로 보였다", {"r1": ranking})
    share = _drawn("상위 5% 업체", {"r1": ranking})

    assert wrong == [
        "읽지 않은 주장 - x: '상위 5' 이라 썼지만 화면이 그리는 행은 14개다 - "
        "'상위 14'처럼 그리는 행 수대로 쓰거나, 5개만 다시 조회해 바인딩한다"
    ]
    assert right == []
    assert share == []


def test_every_claim_hint_applied_as_written_leaves_nothing_refused() -> None:
    """Two checks once refused each other's fixes until the answer was missing.

    The property, over the period, count, year and top-N families together: a
    model that applies each refusal's hint as written is never refused by
    another family, and the refusals shrink to none within a round per family.
    """
    since = today_kst().replace(year=today_kst().year - 1)
    rows = [{"key": f"k{n}", "label": f"k{n}", "row_count": 100 + n} for n in range(60)]
    ranked = {
        "status": "ok",
        "total": 7951,
        "data": {"items": rows},
        "query": {
            "tool": "library_rank_titles",
            "arguments": {
                "record_kind": ["recall"],
                "recorded_date_from": since.strftime("%Y%m%d"),
                "where": ["report_year>=2020"],
            },
        },
    }
    state = {"r1": ranked}
    sentences = [
        "상위 5건, 회수 7,950건",
        f"상위 10곳 중 2,000곳이 {since.year - 10}년에 회수됐다",
        "top 3 업체",
        f"{since.year}년 이후 상위 60건",
    ]

    for text in sentences:
        seen: list[set[str]] = []
        problems = _drawn(text, state)
        for _round in range(5):
            if not problems:
                break
            seen.append({_family(problem) for problem in problems})
            text = _applied(text, problems, ranked)
            problems = _drawn(text, state)
        assert problems == [], (text, problems)
        # No family a hint had already settled comes back.
        for earlier, later in itertools.pairwise(seen):
            assert later <= earlier, (text, seen)


def _drawn(text: str, state: dict[str, Any]) -> list[str]:
    """A sentence over a table of r1's rows and a metric of its total."""
    screen = Screen(
        _plain("Stack", "Text", "Table", "Metric"),
        TracerProvider().get_tracer("t"),
        state,
        today=today_kst(),
    )
    elements: list[dict[str, Any]] = [
        {"id": "s", "type": "Stack", "children": ["x", "t", "m"]},
        {"id": "x", "type": "Text", "props": {"text": text}},
        {"id": "t", "type": "Table", "props": {"rows": {"$state": "/r1/data/items"}}},
        {"id": "m", "type": "Metric", "props": {"value": {"$state": "/r1/total"}}},
    ]
    return place_elements(screen, "s", elements)[1]


def _family(problem: str) -> str:
    if "기간 조건" in problem:
        return "period"
    if "그리는 행" in problem:
        return "top"
    if "년 은 읽은" in problem:
        return "year"
    return "count" if "수도 아니다" in problem else "other"


def _applied(text: str, problems: list[str], result: dict[str, Any]) -> str:
    """The sentence rewritten the way each refusal says to."""
    for problem in problems:
        if said := re.search(r"'([^']+)'처럼 밝힌다", problem):
            text = f"{text} ({said.group(1)})"
        elif top := re.search(r"'([^']+)' 이라 썼지만.*'(상위 \d+)'처럼", problem):
            text = text.replace(top.group(1), top.group(2), 1)
        elif year := re.search(r"x: (\d{4})년 은", problem):
            text = text.replace(f"{year.group(1)}년에 ", "").replace(f"{year.group(1)}년", "")
        elif count := re.search(r"x: ([\d,]+) 은 읽은", problem):
            text = text.replace(count.group(1), f"{result['total']:,}", 1)
    return text


def test_a_report_is_not_held_claim_by_claim_and_unreadable_props_say_nothing() -> None:
    """A report interprets what it read; an element whose props are no JSON is refused as such."""
    state = {"r1": {"status": "ok", "total": 3, "data": {"items": []}}}
    screen = Screen(_plain("Stack", "Text"), TracerProvider().get_tracer("t"), state)
    elements = [
        {"id": "s", "type": "Stack", "children": ["x", "y"]},
        {"id": "x", "type": "Text", "props": {"text": "아마 4,000건쯤"}},
        {"id": "y", "type": "Text", "props": "{nope"},
    ]

    _pieces, report = place_elements(screen, "s", elements, claims=False)
    _pieces, chat = place_elements(screen, "s", elements)

    assert report == ["y: props 가 JSON 이 아니다: {nope"]
    assert chat[-1].startswith("읽지 않은 주장 - x: 4,000 은")


def test_a_stack_that_lists_itself_is_placed_as_the_root_its_table_hangs_under() -> None:
    """The measured freeze: Qwen sent `root: "root"`, a Stack listing itself, and its Table.

    Accepted as it was, the root settled on the Table, the Stack stayed listing
    itself, the chat's frame listed the Stack, and the stored answer rendered
    down forever in the reader's tab. Listing itself says nothing a tree can
    draw: read without it, the Stack is the root and the Table hangs under it.
    """
    screen = Screen(_plain("Stack", "Table"), TracerProvider().get_tracer("t"))
    elements = [
        {"children": ["root"], "id": "root", "type": "Stack"},
        {"id": "t1", "type": "Table", "props": '{"columns": []}'},
    ]

    _pieces, problems = place_elements(screen, "root", elements, claims=False)

    assert problems == []
    assert screen.root == "root"
    assert screen.elements == {"root": ["t1"], "t1": []}
    assert tangled("root", screen.elements) == []


def test_a_tree_that_loops_or_shares_a_child_is_refused_with_where() -> None:
    """A loop through two elements, a child under two parents: neither repair is plain."""
    screen = Screen(_plain("Stack", "Text"), TracerProvider().get_tracer("t"))
    looped = [
        {"id": "s", "type": "Stack", "children": ["a"]},
        {"id": "a", "type": "Stack", "children": ["b"]},
        {"id": "b", "type": "Stack", "children": ["a"]},
    ]
    shared = [
        {"id": "s", "type": "Stack", "children": ["a", "b"]},
        {"id": "a", "type": "Stack", "children": ["x"]},
        {"id": "b", "type": "Stack", "children": ["x"]},
        {"id": "x", "type": "Text", "props": {"text": "가"}},
    ]

    loop = (
        "b: children 의 a 는 자기 자신이거나 위의 요소다 - children 에는 아래에 그릴 요소만 넣는다"
    )
    assert place_elements(screen, "s", looped, claims=False) == ([], [loop])
    assert place_elements(screen, "a", looped[1:], claims=False) == ([], [loop])
    assert place_elements(screen, "s", shared, claims=False)[1] == [
        "x: b 와 a 두 요소의 children 에 있다 - 한 요소는 한 부모의 children 에만 넣는다"
    ]
    assert screen.root is None, "nothing refused was placed"
    assert tangled("s", {"s": ["ghost"]}) == ["s: children 의 ghost 가 놓인 요소에 없다"]


def test_whatever_tree_is_sent_what_is_placed_is_a_tree() -> None:
    """Every placement's repairs - root settled, orphans adopted, ids unique - over small trees.

    Every tree of one to three elements, each a Text or a Stack whose children
    name a sent id, a ghost or the element itself, under every root: what
    `place_elements` accepts is always a tree from its root, so `spec` stores it.
    """
    ids = ["root", "screen", "a"]
    kinds: list[list[str] | None] = [
        None,
        [],
        ["root"],
        ["screen"],
        ["a"],
        ["ghost"],
        ["a", "root"],
        ["screen", "a", "a"],
    ]
    shapes = list(itertools.product(ids, kinds))
    catalog, tracer = _plain("Stack", "Text"), TracerProvider().get_tracer("t")
    accepted = 0
    for count in (1, 2, 3):
        for sent in itertools.product(shapes, repeat=count):
            elements = [
                {"id": element_id, "type": "Text", "props": {"text": "가"}}
                if children is None
                else {"id": element_id, "type": "Stack", "children": children}
                for element_id, children in sent
            ]
            for root in (sent[0][0], "ghost"):
                screen = Screen(catalog, tracer)
                _pieces, problems = place_elements(screen, root, elements, claims=False)
                if problems:
                    continue
                accepted += 1
                assert screen.root is not None
                assert tangled(screen.root, screen.elements) == [], elements
                assert screen.spec({}) is not None, elements
    assert accepted > 1000, "the repairs were exercised, not every tree refused"


def test_a_measured_fraction_is_a_count_prose_may_round_to() -> None:
    """A float a result holds (a ranking's summed measure) backs the whole number it rounds to.

    A flag a row carries is no count: `True` is not the number 1.
    """
    summed = {
        "status": "ok",
        "total": 1,
        "partial": True,
        "data": {"items": [{"key": "911", "label": "911", "row_count": 1, "value": 41.6}]},
        "query": {"tool": "library_rank_titles", "arguments": {"group_by": "subject_code"}},
    }
    assert _claimed("사본 42권", {"r1": summed}) == []
