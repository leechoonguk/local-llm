"""The export: a page's whole result read again by its request, written as an Excel workbook."""

from __future__ import annotations

import io
from datetime import UTC, date, datetime
from decimal import Decimal
from pathlib import Path
from typing import Any
from uuid import uuid4

import openpyxl
import pytest
from pydantic import BaseModel, ConfigDict

from app.agent.reads import export as export_module
from app.agent.reads.export import ExportColumn, Reader, Workbook, exported
from app.agent.reads.tool import Tool
from app.agent.tools.library import TOOLS
from app.core.exceptions import QueryError
from app.dependencies.core import get_session_factory
from app.dependencies.entity import get_entity_queries
from tests.agent.rows import holding_row, seed, title_row


class ShelfRow(BaseModel):
    """A row of a route of its own - no entity's row model, no entity's query."""

    model_config = ConfigDict(extra="ignore")

    isbn: str
    title: str | None = None


#: The screen's own title list, read as a route of its own: it pages, and no entity reads it.
SHELF = Tool(
    name="library_search_shelf",
    purpose="서가 목록 - 화면의 서지 목록",
    kind="search",
    endpoint="GET /library/title/",
    item_model=ShelfRow,
)
ALL = (*TOOLS, SHELF)


async def _seed(factory, count: int) -> None:
    await seed(
        factory, *(title_row(f"{index:013d}", title=f"우리{index}") for index in range(count))
    )


async def _never() -> bool:
    return False


def _reader(api, token: str, stopped=_never) -> Reader:
    return Reader(get_session_factory(), get_entity_queries(), api, token, stopped)


async def _sheets(
    api, token, arguments: dict[str, object], tool: str = "library_search_titles"
) -> dict[str, list[tuple[Any, ...]]]:
    export = exported(ALL, tool, arguments, _reader(api, token))
    data = b"".join([chunk async for chunk in export.body])
    book = openpyxl.load_workbook(io.BytesIO(data), read_only=True)
    return {
        sheet.title: [tuple(row) for row in sheet.iter_rows(values_only=True)]
        for sheet in book.worksheets
    }


@pytest.mark.asyncio
@pytest.mark.parametrize("count", [0, 3, 6, 7])
async def test_every_row_is_read_once_whatever_the_windows_come_to(
    factory, agent_api, asker_token, monkeypatch: pytest.MonkeyPatch, count: int
) -> None:
    """None, one short window, an exact multiple of the window, and one row past it.

    The walk ends on a short window - after an exact multiple that is an empty
    one - and never skips or repeats the row at a window's edge. An ISBN is
    text in its cell: as a number, `0000000000001` lost its zeros.
    """
    monkeypatch.setattr(export_module, "EXPORT_WINDOW", 3)
    await _seed(factory, count)

    sheets = await _sheets(agent_api, asker_token, {"sort": "isbn", "order": "asc"})

    [header, *rows] = sheets["데이터"]
    assert header[0] == "ISBN-13"
    assert [row[0] for row in rows] == [f"{index:013d}" for index in range(count)]
    assert "안내" not in sheets


@pytest.mark.asyncio
async def test_the_file_is_the_entitys_columns_in_the_screens_words(
    factory, agent_api, asker_token
) -> None:
    """What the screen shows, not what the row stores: measured on the first files.

    No id, version or audit stamp; a code in its word, a number as a number
    and an ISBN as text.
    """
    await seed(factory, title_row("9788900000001", language_code="eng", copy_count=3))

    [header, row] = (await _sheets(agent_api, asker_token, {}))["데이터"]
    cells = dict(zip(header, row, strict=True))

    assert {"ID", "버전", "등록자", "등록일시"}.isdisjoint(header)
    assert cells["본문 언어 코드 (ISO 639-2)"] == "영어"
    assert cells["사본 수"] == 3
    assert cells["ISBN-13"] == "9788900000001"


@pytest.mark.asyncio
async def test_a_rankings_columns_name_the_group_and_drop_what_repeats_it(
    factory, agent_api, asker_token
) -> None:
    """The group in its words and its count; no name equal to the key, no value with no measure.

    Measured: a file headed "기록 종류, 이름표, 행 수, 값" repeated the key and the count.
    """
    await _seed(factory, 2)

    sheets = await _sheets(
        agent_api, asker_token, {"group_by": "language_code"}, "library_rank_titles"
    )

    assert sheets["데이터"] == [("본문 언어 코드 (ISO 639-2)", "건수"), ("한국어", 2)]


@pytest.mark.asyncio
async def test_a_result_past_one_sheet_is_cut_there_and_says_so(
    factory, agent_api, asker_token, monkeypatch: pytest.MonkeyPatch
) -> None:
    """A sheet holds what Excel opens; past it the rows stop and a second sheet says why."""
    monkeypatch.setattr(export_module, "SHEET_ROWS", 2)
    await _seed(factory, 3)

    sheets = await _sheets(agent_api, asker_token, {"sort": "isbn", "order": "asc"})

    assert len(sheets["데이터"]) == 1 + 2
    [[note]] = sheets["안내"]
    assert "조건을 좁혀" in note


def test_the_file_is_named_for_its_rows_in_korean(agent_api) -> None:
    """`도서관_연합_서지_<today>.xlsx`, `…_코드_(KDC)별_…` for a ranking - never a tool's name.

    An edge's rows are its target's; a word the group repeats is said once
    (`지점별 소장 지점 코드` is not `지점` twice); a route of its own is named by
    its own purpose.
    """

    def name(tool: str, arguments: dict[str, object]) -> str:
        return exported(ALL, tool, arguments, _reader(agent_api, "")).filename

    listed = name("library_search_titles", {})
    assert listed.startswith("도서관_연합_서지_") and listed.endswith(".xlsx")
    edge = name("library_list_title_holdings", {"library_title_id": str(uuid4())})
    assert edge.startswith("지점별_소장_")
    ranked = name("library_rank_holdings", {"group_by": "branch_code"})
    assert ranked.startswith("지점별_소장_지점_코드별_")
    own = Tool(
        name="library_rank_shelf",
        purpose="소장 지점 - 화면의 순위",
        kind="rank",
        endpoint="GET /library/shelf/rank",
        filter_model=next(t for t in TOOLS if t.name == "library_rank_holdings").filter_model,
        item_model=ShelfRow,
    )
    repeated = exported(
        (*TOOLS, own), own.name, {"group_by": "branch_code"}, _reader(agent_api, "")
    )
    assert repeated.filename.startswith("소장_지점_코드별_"), "지점 is said once"
    assert name("library_rank_titles", {"group_by": "subject_code"}).startswith(
        "도서관_연합_서지_주제_분류_코드_(KDC)별_"
    )
    assert name("library_search_shelf", {}).startswith("서가_목록_")


@pytest.mark.asyncio
async def test_an_edges_rows_are_the_ones_its_row_reaches(factory, agent_api, asker_token) -> None:
    """A title's holdings: the branches holding its ISBN, and none for a row that is gone."""
    title, *_ = await seed(
        factory,
        title_row("1"),
        holding_row("1", "B01"),
        holding_row("1", "B02"),
        holding_row("2", "B03"),
    )
    tool = "library_list_title_holdings"

    found = await _sheets(agent_api, asker_token, {"library_title_id": str(title.id)}, tool)
    gone = await _sheets(agent_api, asker_token, {"library_title_id": str(uuid4())}, tool)

    assert [row[1] for row in found["데이터"][1:]] == ["B01", "B02"]
    assert gone["데이터"][1:] == []


@pytest.mark.asyncio
async def test_a_route_of_its_own_is_read_through_its_pages(
    factory, agent_api, asker_token, monkeypatch: pytest.MonkeyPatch
) -> None:
    """A route no entity reads is its pages, one after another, until a short one."""
    monkeypatch.setattr(export_module, "EXPORT_WINDOW", 1)
    await _seed(factory, 2)

    sheets = await _sheets(agent_api, asker_token, {}, "library_search_shelf")

    assert sheets["데이터"] == [
        ("ISBN-13", "제목"),
        ("0000000000000", "우리0"),
        ("0000000000001", "우리1"),
    ]


@pytest.mark.asyncio
async def test_a_reader_who_left_stops_the_read(factory, agent_api, asker_token) -> None:
    """Measured: a closed tab's 1.3 million row export read the database on for minutes."""
    await _seed(factory, 3)
    asked: list[bool] = []

    async def left() -> bool:
        asked.append(True)
        return True

    export = exported(TOOLS, "library_search_titles", {}, _reader(agent_api, asker_token, left))

    assert [chunk async for chunk in export.body] == []
    assert asked == [True]


def test_a_rankings_label_and_measure_are_columns_only_when_they_say_something() -> None:
    """A group's name beside its key, and the folded measure headed by its fold.

    A flag column reads in its words, a `_date` as a day, a `_month` dashed.
    """
    [rank] = [tool for tool in TOOLS if tool.name == "library_rank_holdings"]
    inputs, _paging = rank.parse({"group_by": "branch_code", "measure": "copy_count"})

    columns = export_module._columns([], inputs, [{"key": "B01", "label": "중앙도서관"}])

    assert [column.header for column in columns] == [
        "지점 코드",
        "이름",
        "건수",
        "사본 수 합계",
    ]
    flag = export_module._column("approved_yn", "approved_yn")
    assert flag.vocabulary is not None and flag.vocabulary["Y"] == "예"
    assert export_module._column("x", "recorded_date").day
    assert export_module._column("x", "recorded_month").month


def test_every_value_is_written_in_its_own_kind(tmp_path: Path) -> None:
    """A flag in its word, a fraction kept, an instant in Korean time, a day as a date.

    A registry day no calendar has (`00000000`) stays as written, and a
    year-month reads `YYYY-MM`.
    """
    columns = [
        ExportColumn("flag", "여부"),
        ExportColumn("amount", "양"),
        ExportColumn("stamp", "시각"),
        ExportColumn("naive", "시각2"),
        ExportColumn("day", "날"),
        ExportColumn("portal", "등록일", day=True),
        ExportColumn("month", "월", month=True),
        ExportColumn("dated", "보고일", day=True),
        ExportColumn("empty", "빈칸"),
    ]
    path = tmp_path / "x.xlsx"
    book = Workbook(path, str(tmp_path), "t", columns)
    row = {
        "flag": True,
        "amount": Decimal("1.5"),
        "stamp": datetime(2026, 1, 1, 0, 0, tzinfo=UTC),
        "naive": datetime(2026, 1, 1, 9, 0),
        "day": date(2026, 2, 3),
        "portal": "00000000",
        "month": "202507",
        "dated": "20260914",
        "empty": None,
    }
    book.start([row])
    book.add([row])
    book.close(cut=False)

    [_header, cells] = list(openpyxl.load_workbook(path)["데이터"].iter_rows(values_only=True))

    assert cells == (
        "예",
        1.5,
        datetime(2026, 1, 1, 9, 0),
        datetime(2026, 1, 1, 9, 0),
        datetime(2026, 2, 3),
        "00000000",
        "2025-07",
        datetime(2026, 9, 14),
        None,
    )


@pytest.mark.asyncio
async def test_a_request_the_tool_would_refuse_is_refused_before_any_read(agent_api) -> None:
    """No file that stops halfway: the tool and its arguments are checked when it is asked."""
    reader = _reader(agent_api, "")
    with pytest.raises(QueryError) as lookup:
        exported(TOOLS, "library_list_title_facets", {}, reader)
    with pytest.raises(QueryError) as unknown:
        exported(TOOLS, "library_drop_tables", {}, reader)
    with pytest.raises(QueryError) as invalid:
        exported(TOOLS, "library_search_titles", {"published_year": ["NOPE"]}, reader)

    assert [error.value.code for error in (lookup, unknown, invalid)] == [
        "query_export_tool_unknown",
        "query_export_tool_unknown",
        "query_export_arguments_invalid",
    ]
