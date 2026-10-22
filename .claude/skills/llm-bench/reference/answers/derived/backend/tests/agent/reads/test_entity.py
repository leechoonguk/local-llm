"""The entities offered as one query tool - the conditions sorted into each route's parameters."""

from __future__ import annotations

import json
from typing import get_args

import pytest

import app.agent.reads.entity as entity_module
from app.agent.reads.entity import QUERY_DESCRIPTION, ROLE_GLYPHS, ROLE_OPERATORS, EntityCatalog
from app.agent.tools.library import TOOLS
from app.engine.glossary import VALUE_LABELS
from app.engine.query import Role
from tests.agent.reads.sample import SAMPLE_TOOLS, sample_domain


CATALOG = EntityCatalog(TOOLS)


@pytest.fixture()
def sample(monkeypatch: pytest.MonkeyPatch) -> EntityCatalog:
    """The catalog over the library's tools and the sample schema's, every role among them.

    The sample's closed vocabulary is worded the way the screens word a code.
    """
    sample_domain(monkeypatch, entity_module)
    monkeypatch.setitem(VALUE_LABELS, "kind", {"a": "가·갑", "b": "나"})
    return EntityCatalog([*TOOLS, *SAMPLE_TOOLS])


def test_every_role_has_its_operators_and_its_index_glyph() -> None:
    """A role the engine adds is a role the model must be told how to compare by.

    Numbers are counted, not listed, and a stamp takes no condition: neither
    has a glyph; every other role has one, and every role its operator words.
    """
    roles = set(get_args(Role))
    assert set(ROLE_OPERATORS) == roles - {"number"}
    assert set(ROLE_GLYPHS) == roles - {"number", "stamp"}


def test_every_worked_call_in_the_query_description_routes_without_a_problem() -> None:
    """The examples are what a small model copies: each must be a call the catalog takes.

    A worked call that names no entity or a column it lacks teaches the model
    a refusal.
    """
    decoder = json.JSONDecoder()
    calls = []
    text = QUERY_DESCRIPTION
    starts = [i for i in range(len(text)) if text.startswith('{"entity"', i)]
    for start in starts:
        try:
            calls.append(decoder.raw_decode(QUERY_DESCRIPTION, start)[0])
        except json.JSONDecodeError:
            continue  # a call written with a placeholder (`[...]`) is a shape, not a call

    routed = [(call, CATALOG.route(call.pop("entity"), call)) for call in calls]

    assert len(routed) >= 2
    assert [(call, r[2] if r else None) for call, r in routed if r is None or r[2]] == []
    tools = {r[0].name for _, r in routed if r is not None}
    assert {"library_search_titles", "library_rank_holdings"} <= tools


def test_each_condition_reaches_the_parameter_its_column_role_takes(sample) -> None:
    """A fragment, select values, day bounds, a flag and a number - one `where` list in."""
    routed = sample.route(
        "row",
        {
            "where": [
                "name~새우깡",
                "kind=a",
                "kind = b",
                "recorded_date>=20250101",
                "recorded_date<20251231",
                "tagged=false",
                "amount>=3",
                "recorded_year<2026",
            ],
            "limit": 5,
        },
    )

    assert routed is not None
    tool, arguments, problems, _ = routed
    assert (tool.name, problems) == ("library_search_rows", [])
    assert arguments == {
        "limit": 5,
        "name": "새우깡",
        "kind": ["a", "b"],
        "recorded_date_from": "20250101",
        "recorded_date_to": "20251231",
        "tagged": "false",
        "where": ["amount>=3", "recorded_year<2026"],
    }
    # A day asked with `=` is that day both ways.
    day = sample.route("row", {"where": ["recorded_date=20250301"]})
    assert day is not None
    assert (day[1]["recorded_date_from"], day[1]["recorded_date_to"]) == ("20250301", "20250301")


def test_a_second_value_for_a_one_value_parameter_is_refused_not_dropped(sample) -> None:
    """Measured: two codes for a one-value parameter reached the tool as the last alone."""
    routed = sample.route("row", {"where": ["name~a", "name~b"]})
    assert routed is not None
    assert routed[1]["name"] == "a"
    assert routed[2] == [
        "'name~b': name 는 값 하나만 받는다 - 'name~a' 와 함께 보낼 수 없다. "
        "하나만 쓰거나 값마다 따로 부른다"
    ]


def test_a_condition_no_column_takes_is_named_back_not_guessed(sample) -> None:
    """An unknown column, a fragment on a select, a malformed clause - each its own problem.

    A fragment read as an exact value would answer another question quietly.
    Beside each problem, what the condition may be instead - the string to put
    in `where`: measured, a refusal that only said "= 를 쓴다" sent the model to
    another entity.
    """
    routed = sample.route(
        "row",
        {"where": ["ghost>=1", "category~과자", "recorded_date~2025", "그냥 새우", "tagged~x"]},
    )

    assert routed is not None
    assert routed[2] == [
        "ghost: row 의 조건 열이 아니다 - describe_entities 로 열을 본다",
        "category: 연산자 ~ 를 쓰지 않는다 - = (정확히, 여러 값이면 같은 열을 여러 번)",
        "recorded_date: 연산자 ~ 를 쓰지 않는다 - >= <= = (YYYYMMDD, = 는 그날 하루)",
        "'그냥 새우': '열 연산자 값' 꼴이 아니다 (예: title~역사)",
        "tagged: 연산자 ~ 를 쓰지 않는다 - = true 또는 false",
    ]
    options = routed[3]
    # The unknown column is offered the entity's columns, each with its glyph; a
    # wrong operator the same condition with each operator its column takes.
    assert {"name~", "category=", "recorded_date≥≤", "amount"} <= set(options)
    assert "ghost" not in " ".join(options)
    assert options[-5:] == [
        "category=과자",
        "recorded_date>=2025",
        "recorded_date<=2025",
        "recorded_date=2025",
        "tagged=x",
    ]
    wrong = CATALOG.route("title", {"where": ["copy_count~20"]})
    assert wrong is not None and wrong[2] == ["copy_count: 연산자 ~ 를 쓰지 않는다 - >= <= > < ="]
    assert wrong[3] == [f"copy_count{op}20" for op in (">=", "<=", ">", "<", "=")]
    stamped = sample.route("row", {"where": ["source_updated_at=1"]})
    assert stamped is not None
    assert stamped[2] == ["source_updated_at: 연산자 = 를 쓰지 않는다 - 조건으로 쓰지 않는 열"]


def test_a_time_condition_of_another_spelling_is_refused_with_the_one_it_takes(sample) -> None:
    """Measured: `record_month>=01` read no row and `record_month>=1` all 717 of 2025, unsaid.

    A month is `YYYYMM`, a year `YYYY`, a day `YYYYMMDD` - text compared at its
    width - so a value of another spelling is refused with an example, and a
    value of the right one is taken.
    """
    routed = sample.route(
        "row",
        {"where": ["recorded_month>=01", "recorded_year=25", "recorded_date>=2025-1-1"]},
    )
    taken = sample.route("row", {"where": ["recorded_month>=202501", "recorded_month=202502"]})

    assert routed is not None and routed[2] == [
        "recorded_month>=01: recorded_month 는 YYYYMM 꼴의 값이다 - "
        "recorded_month>=202501 처럼 쓴다",
        "recorded_year=25: recorded_year 는 YYYY 꼴의 값이다 - recorded_year=2025 처럼 쓴다",
        "recorded_date>=2025-1-1: recorded_date 는 YYYYMMDD 꼴의 값이다 - "
        "recorded_date>=20250101 처럼 쓴다",
    ]
    assert taken is not None and taken[2] == []
    assert taken[1]["where"] == ["recorded_month>=202501"]
    assert taken[1]["recorded_month"] == ["202502"]


def test_a_group_by_makes_the_call_the_entitys_ranking_and_a_number_stays_where() -> None:
    """The same entity with `group_by` is its rank route; `measure` and `aggregate` pass through."""
    routed = CATALOG.route(
        "title",
        {
            "where": ["copy_count >= 2", "title~역사"],
            "group_by": "subject_code",
            "measure": "copy_count",
            "aggregate": "avg",
            "sort": "avg",
        },
    )

    assert routed is not None
    tool, arguments, _, _ = routed
    assert tool.name == "library_rank_titles"
    assert arguments["where"] == ["copy_count>=2"]
    assert arguments["title"] == "역사"
    assert (arguments["measure"], arguments["aggregate"]) == ("copy_count", "avg")
    # A ranking sorts by its folded number, whatever word asked for it.
    assert arguments["sort"] == "value"
    counted = CATALOG.route("title", {"group_by": "language_code", "sort": "count"})
    assert counted is not None and counted[1]["sort"] == "row_count"
    assert CATALOG.route("ghost", {}) is None


def test_a_sort_with_its_direction_a_year_bound_and_a_name_as_group_are_read_as_meant(
    sample,
) -> None:
    """The three measured refusals of one run, each now placed or named back with the answer.

    `isbn desc` is the column and the order; `published_year>=2025` is a
    `where` clause on the time key (the route compares it); `title` as a group
    is refused with the groups there are and where a name's ranking goes.
    """
    ordered = CATALOG.route("title", {"sort": "isbn DESC", "limit": 5})
    assert ordered is not None
    assert (ordered[1]["sort"], ordered[1]["order"]) == ("isbn", "desc")

    since = CATALOG.route("title", {"where": ["published_year>=2025"]})
    assert since is not None
    assert (since[1]["where"], since[2]) == (["published_year>=2025"], [])

    named = CATALOG.route("title", {"group_by": "title"})
    assert named is not None
    assert "group_by" not in named[1]
    assert named[2] == [
        "group_by: title 은 조건 열이지 그룹이 아니다 - group_by 는 subject_code, "
        "language_code, published_year, publisher, author 중 하나. "
        "이름별 순위는 그 이름의 키 열로 묶으면 각 행의 label 이 이름이다"
    ]
    ghost = CATALOG.route("title", {"group_by": "ghost"})
    assert ghost is not None and ghost[2][0].startswith("group_by: ghost 은 그룹이 아니다 - ")

    counted = CATALOG.route("holding", {"group_by": "branch_code", "measure": "branch_name"})
    assert counted is not None and "measure" not in counted[1]
    assert counted[2] == [
        "measure: branch_name 은 숫자 열이 아니다 - measure 는 copy_count, available_count "
        "중 하나. 건수·행 수는 measure 없이 센다"
    ]
    unnumbered = sample.route("parent", {"group_by": "name", "measure": "x"})
    assert unnumbered is not None and "이 엔티티에 숫자 열이 없다" in unnumbered[2][0]


def test_the_index_names_each_entitys_condition_columns_and_the_aliases_its_tools(sample) -> None:
    """One line per entity names what it can be narrowed by, numbers counted, not listed.

    A value's source is named as the model calls it: the entity's own tools
    are not offered, so a schema pointing at one would point at nothing.
    """
    title = next(line for line in CATALOG.index() if line.startswith("- title: "))
    # Each condition column carries its operator: a fragment `~`, a select `=`, a year `=≥≤`.
    assert "title~" in title and "copy_count" not in title.split("[")[1].split("/")[0]
    assert "subject_code=" in title and "published_year=≥≤" in title
    assert "숫자 열 5개" in title and "group_by: subject_code" in title
    assert "엣지: holdings→holding" in title
    holding = next(line for line in CATALOG.index() if line.startswith("- holding: "))
    # A column another entity fills names it: an ISBN is the catalogue's.
    assert "isbn=←title.isbn" in holding
    assert "엣지" not in holding
    rows = next(line for line in sample.index() if line.startswith("- row: "))
    assert "일부 행은 수량이 비어 있다." in rows
    assert "parent_code=←parent.code" in rows
    aliases = CATALOG.aliases()
    assert aliases["library_list_title_facets"] == 'entity_facets(entity="title")'
    assert aliases["library_rank_titles"] == 'query_entity(entity="title", group_by)'
    described = CATALOG.describe(["title", "ghost", "title"])
    entry = described["entities"]["title"]
    assert entry["conditions"]["title"].startswith("제목 - ~")
    assert 'entity_facets(entity="title")' in entry["conditions"]["subject_code"]
    assert entry["numbers"].startswith("branch_count, copy_count")
    assert entry["edges"] == [{"name": "holdings", "target": "holding", "many": True}]
    assert "measure" in entry
    assert (described["unknown"], "title" in described["known"]) == (["ghost"], True)
    assert "unknown" not in CATALOG.describe(["holding"])
    # A list column says its several values are the rows holding every one.
    conditions = sample.describe(["row"])["entities"]["row"]["conditions"]
    assert "모두 가진 행" in conditions["tag"]
    assert "모두 가진 행" not in conditions["category"]
    assert "source_updated_at" not in conditions
    parent = sample.describe(["parent"])["entities"]["parent"]
    assert "numbers" not in parent and "measure" not in parent


def test_a_closed_vocabulary_is_indexed_with_its_words_and_a_word_is_read_as_its_code(
    sample,
) -> None:
    """Measured on the chat: `status=` alone was written `business_state~영업중` (0 rows).

    The index line says each code with the screens' word for it, and a call
    that writes the word - or one part of a word, spaces aside - is read as the
    code it stands for; a word no code has is refused with the codes and words.
    """
    rows = next(line for line in sample.index() if line.startswith("- row: "))
    assert "kind=a(가·갑)|b(나)" in rows
    assert "approved_yn=," in rows, "a vocabulary the screens do not word stays bare"

    worded = sample.route("row", {"where": ["kind=갑", "kind= 나 "]})
    nope = sample.route("row", {"where": ["kind=다"]})
    yes = sample.route("row", {"where": ["approved_yn=Y"]})

    assert worded is not None and (worded[1]["kind"], worded[2]) == (["a", "b"], [])
    assert yes is not None and yes[1]["approved_yn"] == ["Y"]
    assert nope is not None
    assert nope[2] == ["kind: '다' 는 값이 아니다 - a(가·갑), b(나) 중 하나를 쓴다"]
    assert nope[3] == ["kind=a", "kind=b"]


def test_a_flag_whose_default_narrows_is_read_off_unless_a_condition_sets_it(sample) -> None:
    """Measured: "가장 최근 회수 기록 5건" read 187 recalls of 380 under a flag's default.

    The agent reads every record; a condition that sets the flag is kept.
    """
    plain = sample.route("row", {"where": ["kind=a"]})
    ranked = sample.route("row", {"group_by": "category"})
    asked = sample.route("row", {"where": ["tagged=true"]})

    assert plain is not None and plain[1]["tagged"] is False
    assert ranked is not None and ranked[1]["tagged"] is False
    assert asked is not None and asked[1]["tagged"] == "true"
    titles = CATALOG.route("title", {"where": ["title~역사"]})
    assert titles is not None and set(titles[1]) == {"title"}


def test_an_edge_is_walked_from_one_row_with_the_targets_conditions(sample) -> None:
    """`query_related` names the source row by id and narrows the far end as its own list."""
    routed = CATALOG.route_related(
        "title", "holdings", {"id": "x", "where": ["branch_name=중앙도서관"], "limit": 3}
    )
    assert routed is not None
    tool, arguments, problems, _ = routed
    assert tool.name == "library_list_title_holdings"
    assert arguments == {"limit": 3, "branch_name": ["중앙도서관"], "library_title_id": "x"}
    assert problems == []
    assert CATALOG.route_related("title", "ghost", {}) is None
    assert CATALOG.edge_names("title") == ["holdings"]
    assert CATALOG.edge_names("holding") == []
    walked = sample.route_related("parent", "rows", {"id": "p"})
    assert walked is not None and walked[1]["tagged"] is False


def test_the_schemas_offer_the_entities_their_edges_and_their_facets() -> None:
    """Every schema is the same in every turn: entities, edges, facets, `continues` declared.

    Required once a subject was held, `continues` cost five refused calls over
    twenty questions; declared in every turn, a tool's schema stays part of
    every request's prefix.
    """
    schema = CATALOG.query_schema()

    assert schema["required"] == ["entity"]
    assert "continues" in schema["properties"]
    assert schema["properties"]["entity"]["enum"] == ["holding", "title", "title_shortage"]
    related = CATALOG.related_schema()
    assert related["properties"]["entity"]["enum"] == ["title"]
    assert CATALOG.facets_schema()["properties"]["entity"]["enum"] == [
        "holding",
        "title",
        "title_shortage",
    ]
    assert CATALOG.describe_schema()["properties"]["entities"]["items"]["enum"] == [
        "holding",
        "title",
        "title_shortage",
    ]
    assert CATALOG.facets("title") is not None and CATALOG.facets("ghost") is None


def test_each_tool_is_known_by_the_entity_it_reads_and_the_edge_it_walks(sample) -> None:
    """A route of its own answers an entity's rows only when it extends its row model.

    The entity's own routes and an edge's are read by its query; a detail of
    one row is read by none.
    """
    by_name = {tool.name: tool for tool in [*TOOLS, *SAMPLE_TOOLS]}
    titles, held = by_name["library_search_titles"], by_name["library_list_title_holdings"]
    assert CATALOG.read_by(titles) is CATALOG.rows_of(titles)
    reader = CATALOG.read_by(held)
    assert reader is not None and reader.name == "holding"
    assert CATALOG.edge_of(held) is not None and CATALOG.edge_of(titles) is None
    assert CATALOG.entity_name(CATALOG.declared["title"]) == "도서관 연합 서지"
    detail = by_name["library_list_parent_detail"]
    assert sample.read_by(detail) is None
    parents = sample.rows_of(detail)
    assert parents is not None and parents.name == "parent"
    assert sample.rows_of(by_name["library_list_row_facets"]) is not None
    assert CATALOG.rows_of(detail) is None
    assert {"library_search_titles", "library_list_title_holdings"} <= CATALOG.concrete()
    words = sample.reader_words()
    assert words["branch_code"] == "지점 코드"
    assert "title" not in words
