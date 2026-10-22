# ============================================================
# Imports
# ============================================================

from __future__ import annotations

import asyncio
import re
import tempfile
import unicodedata
from collections.abc import (
    AsyncGenerator,
    AsyncIterator,
    Awaitable,
    Callable,
    Mapping,
    Sequence,
)
from contextlib import AbstractAsyncContextManager, aclosing
from dataclasses import dataclass
from datetime import date, datetime
from decimal import Decimal
from pathlib import Path
from typing import Any

import xlsxwriter
from pydantic import BaseModel, ValidationError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import DeclarativeBase

from app.agent.reads.api import AgentApi
from app.agent.reads.entity import EntityCatalog
from app.agent.reads.tool import PATH_PARAM, Tool
from app.agent.registry import DOMAIN
from app.core.exceptions import (
    QUERY_EXPORT_ARGUMENTS_INVALID_CODE,
    QUERY_EXPORT_TOOL_UNKNOWN_CODE,
    QueryError,
)
from app.engine.glossary import LABELS, VALUE_LABELS, YES_NO_LABELS
from app.engine.query import EXPORT_WINDOW, UNQUERIED_COLUMNS, Query


# ============================================================
# Constants
# ============================================================

# What the file is: a workbook Excel opens as one, not a text file it guesses
# at. Measured on the first CSV files: a 14-digit record number read as a number
# and showed as `2.01403E+12`, and a 13-digit code lost its leading zero.
XLSX_MEDIA_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"

# The rows one sheet holds below its header - Excel's own limit. A result past
# it (11.4 million ingredient lines) is cut there and the file says so: a file
# Excel refuses to open is no download.
SHEET_ROWS = 1_048_575

# The bytes the finished file is handed over in.
CHUNK_BYTES = 1 << 20

# A column's width in characters, a Hangul syllable counting two: the header
# and the first window's longest value, inside these bounds.
COLUMN_WIDTH_MIN = 8
COLUMN_WIDTH_MAX = 60

# The sheet the rows are on, and the one that says when they were cut.
DATA_SHEET = "데이터"
NOTE_SHEET = "안내"

# Characters a file name or a sheet name may not carry.
UNSAFE_NAME = re.compile(r'[\\/:*?"<>|\[\]]')

# A registry day as the portal writes it (`20260914`), and a year-month (`202507`).
PORTAL_DAY = re.compile(r"^\d{8}$")
YEAR_MONTH = re.compile(r"^(\d{4})(\d{2})$")


# ============================================================
# Classes
# ============================================================


@dataclass(frozen=True, slots=True)
class Export:
    """A whole result as an Excel workbook: its file name, and its bytes once written."""

    filename: str
    body: AsyncIterator[bytes]


@dataclass(frozen=True, slots=True)
class ExportColumn:
    """One column of the file: the row field it reads, its header, and how its values read.

    `vocabulary` turns a code into the word the screen prints; `day` reads a
    `YYYYMMDD` string as a date and `month` a `YYYYMM` as `YYYY-MM`.
    """

    field: str
    header: str
    vocabulary: dict[str, str] | None = None
    day: bool = False
    month: bool = False


@dataclass(frozen=True, slots=True)
class Reader:
    """What an export reads with: a session, each entity's query, the API, the reader's presence.

    `stopped` is the request's own disconnect check: an xlsx sends nothing
    until its last row, so the server learns of a closed tab only by asking.
    """

    sessions: Callable[[], AbstractAsyncContextManager[AsyncSession]]
    queries: Mapping[type[DeclarativeBase], Query]
    api: AgentApi
    token: str
    stopped: Callable[[], Awaitable[bool]]


class _Rows:
    """A tool's whole result as plain rows, `EXPORT_WINDOW` at a time, in its page's order.

    An entity's rows - a search, a ranking, an edge walked from one row - come
    off one server-side cursor over the entity's `Query`; a route of its own
    (a product's declarations) is read through the agent API a window at a
    time, as the tool reads it.
    """

    def __init__(
        self,
        catalog: EntityCatalog,
        tool: Tool,
        inputs: BaseModel,
        paging: dict[str, Any],
        reader: Reader,
    ) -> None:
        self.tool = tool
        self.inputs = inputs
        self.paging = paging
        self.reader = reader
        self.entity = catalog.read_by(tool)
        self.edge = catalog.edge_of(tool)

    async def read(self, session: AsyncSession, limit: int) -> AsyncGenerator[list[dict[str, Any]]]:
        """Up to `limit` rows, a window at a time - a number a number, a day a string."""
        if self.entity is None:
            async for rows in self._windows(limit):
                yield rows
            return
        query = self.reader.queries[self.entity.model]
        sort, order = self.paging.get("sort"), self.paging.get("order", "asc")
        if self.tool.kind == "rank":
            stream = query.stream_groups(session, self.inputs, sort, order, limit, EXPORT_WINDOW)
        elif self.edge is not None:
            [path_id] = PATH_PARAM.findall(self.tool.endpoint)
            parent = await session.get(self.edge.source, getattr(self.inputs, path_id))
            if parent is None:
                return
            stream = query.stream_related(
                session, parent, self.edge, self.inputs, sort, order, limit, EXPORT_WINDOW
            )
        else:
            stream = query.stream(session, self.inputs, sort, order, limit, EXPORT_WINDOW)
        model = self.tool.item_model
        async with aclosing(stream) as windows:
            async for rows in windows:
                yield [model.model_validate(row).model_dump(mode="python") for row in rows]

    async def _windows(self, limit: int) -> AsyncIterator[list[dict[str, Any]]]:
        """The route's own pages read one after another until a short one."""
        offset = 0
        while offset < limit:
            size = min(EXPORT_WINDOW, limit - offset)
            page = await self.tool.page(
                self.reader.api, self.reader.token, self.inputs, self.paging, offset, size
            )
            if page:
                yield [row.model_dump(mode="python") for row in page]
            if len(page) < size:
                return
            offset += size


class Workbook:
    """The file being written, sheet row by sheet row, in constant memory.

    XlsxWriter keeps one row in memory at a time and writes the rest to
    `directory`, so a sheet of a million rows costs no more than one of ten.
    """

    def __init__(self, path: Path, directory: str, title: str, columns: list[ExportColumn]) -> None:
        self.book = xlsxwriter.Workbook(
            str(path), {"constant_memory": True, "tmpdir": directory, "remove_timezone": True}
        )
        self.book.set_properties({"title": title})
        self.columns = columns
        self.sheet = self.book.add_worksheet(DATA_SHEET)
        self.head = self.book.add_format(
            {"bold": True, "bg_color": "#F2F4F6", "bottom": 1, "valign": "vcenter"}
        )
        self.whole = self.book.add_format({"num_format": "#,##0"})
        self.fraction = self.book.add_format({"num_format": "#,##0.####"})
        self.day = self.book.add_format({"num_format": "yyyy-mm-dd"})
        self.stamp = self.book.add_format({"num_format": "yyyy-mm-dd hh:mm"})
        self.written = 0

    def start(self, sample: list[dict[str, Any]]) -> None:
        """The header, frozen and filtered, and each column as wide as its sample needs."""
        for index, column in enumerate(self.columns):
            texts = [column.header, *(_text(column, row.get(column.field)) for row in sample)]
            width = max(_display_width(text) for text in texts) + 2
            self.sheet.set_column(index, index, min(max(width, COLUMN_WIDTH_MIN), COLUMN_WIDTH_MAX))
            self.sheet.write_string(0, index, column.header, self.head)
        self.sheet.freeze_panes(1, 0)

    def add(self, rows: list[dict[str, Any]]) -> None:
        """Each row below the last, a cell per column in its own kind."""
        for row in rows:
            self.written += 1
            for index, column in enumerate(self.columns):
                self._cell(self.written, index, column, row.get(column.field))

    def close(self, cut: bool) -> None:
        """The filter over what was written, the note when the rows were cut, and the file."""
        self.sheet.autofilter(0, 0, self.written, len(self.columns) - 1)
        if cut:
            note = self.book.add_worksheet(NOTE_SHEET)
            note.set_column(0, 0, COLUMN_WIDTH_MAX * 2)
            note.write_string(
                0,
                0,
                f"엑셀 한 시트에 담을 수 있는 {SHEET_ROWS:,}행까지만 담았습니다. "
                "나머지가 필요하면 조건을 좁혀 다시 받으세요.",
            )
        self.book.close()

    def _cell(self, row: int, col: int, column: ExportColumn, value: Any) -> None:
        if value is None or value == "":
            return
        if isinstance(value, bool):
            self.sheet.write_string(row, col, YES_NO_LABELS["Y" if value else "N"])
        elif isinstance(value, int | float | Decimal):
            number = float(value)
            fmt = self.whole if number.is_integer() else self.fraction
            self.sheet.write_number(row, col, number, fmt)
        elif isinstance(value, datetime):
            self.sheet.write_datetime(row, col, _local(value), self.stamp)
        elif isinstance(value, date):
            moment = datetime(value.year, value.month, value.day)
            self.sheet.write_datetime(row, col, moment, self.day)
        elif column.day and isinstance(value, str) and PORTAL_DAY.match(value):
            moment = _portal_day(value)
            if moment is None:
                self.sheet.write_string(row, col, value)
            else:
                self.sheet.write_datetime(row, col, moment, self.day)
        else:
            # Always a string: a number, a code or a `=…` the registry wrote stays as written.
            self.sheet.write_string(row, col, _text(column, value))


# ============================================================
# Functions
# ============================================================


def exported(
    tools: Sequence[Tool],
    name: str,
    arguments: dict[str, Any],
    reader: Reader,
) -> Export:
    """The whole result a bound page is one page of, read again by its request, as a workbook.

    A chat or report table binds a page of at most fifty rows; its state
    carries the request (`query`: the declared tool and its arguments), and
    this reads that request's every row in the order the page was in - an
    entity's off one server-side cursor over its own `Query` (`QUERIES`), a
    route of its own a window at a time through the agent API. The request is
    checked before the first byte: a tool that is no list, or arguments it
    refuses, is a 422 the reader sees - never a file that stops halfway.
    Measured: a report asked for "every business" of one registry entry showed twenty
    of 355,046 rows and had no way to the rest.

    The file reads as the screen does: the entity's own columns (not the row's
    id, version or audit stamps, not a column the entity hides as no fact of
    it), codes in the screen's words, days as dates, numbers as numbers and
    numbers-that-are-names as text.
    """
    tool = next((tool for tool in tools if tool.name == name), None)
    if tool is None or not tool.paged:
        raise QueryError(f"{name!r} is no list tool", QUERY_EXPORT_TOOL_UNKNOWN_CODE)
    try:
        inputs, paging = tool.parse(arguments)
    except ValidationError as exc:
        raise QueryError(str(exc), QUERY_EXPORT_ARGUMENTS_INVALID_CODE) from exc
    catalog = EntityCatalog(tools)
    entity = catalog.rows_of(tool)
    hidden = set() if entity is None else set(entity.hidden)
    subject = (
        tool.purpose.split(" - ")[0].strip() if entity is None else catalog.entity_name(entity)
    )
    group = getattr(inputs, "group_by", None)
    by = None if group is None else LABELS.get(group, group)
    # `검사·조치 기록` by `기록 종류` reads as `검사·조치 기록 종류별`, not with 기록 twice.
    if by is not None and subject.split()[-1] == by.split()[0]:
        by = " ".join(by.split()[1:]) or by
    title = subject if by is None else f"{subject} {by}별"
    today = datetime.now(DOMAIN.source_timezone).strftime("%Y%m%d")
    filename = UNSAFE_NAME.sub("_", f"{title}_{today}.xlsx").replace(" ", "_")
    fields = [
        field
        for field in tool.item_fields()
        if field not in UNQUERIED_COLUMNS and field not in hidden
    ]
    rows = _Rows(catalog, tool, inputs, paging, reader)
    return Export(filename, _body(rows, reader, fields, inputs, title))


async def _body(
    rows: _Rows,
    reader: Reader,
    fields: list[str],
    inputs: BaseModel,
    title: str,
) -> AsyncIterator[bytes]:
    """The workbook written as the rows arrive, then handed over whole.

    An xlsx is a zip finished only at `close`, so nothing is sent until every
    row is in: the reader's button spins, and the bytes follow at once. A
    reader gone before then stops the read - measured: a 1.3 million row export
    whose tab was closed went on reading the database for minutes.
    """
    with tempfile.TemporaryDirectory() as directory:
        path = Path(directory) / "export.xlsx"
        book: Workbook | None = None
        cut = False
        async with (
            reader.sessions() as session,
            aclosing(rows.read(session, SHEET_ROWS + 1)) as read,
        ):
            async for window in read:
                if await reader.stopped():
                    return
                if book is None:
                    book = Workbook(path, directory, title, _columns(fields, inputs, window))
                    await asyncio.to_thread(book.start, window)
                room = SHEET_ROWS - book.written
                cut = len(window) > room
                await asyncio.to_thread(book.add, window[:room])
                if cut:
                    break
        if book is None:
            book = Workbook(path, directory, title, _columns(fields, inputs, []))
            await asyncio.to_thread(book.start, [])
        await asyncio.to_thread(book.close, cut)
        with path.open("rb") as handle:
            while chunk := await asyncio.to_thread(handle.read, CHUNK_BYTES):
                yield chunk


def _columns(
    fields: list[str], inputs: BaseModel, sample: list[dict[str, Any]]
) -> list[ExportColumn]:
    """The file's columns: a list's own fields, or a ranking's group, name, count and measure.

    A ranking row is `key`, `label`, `row_count`, `value`. The key reads in the
    grouped column's words; the label is kept only where it says more than the
    key does (a licence's business name); the value only when a measure was
    folded, headed by the measure and how it was folded. Measured: a ranking's
    file headed "기록 종류, 이름표, 행 수, 값" repeated the key and the count.
    """
    group = getattr(inputs, "group_by", None)
    if group is None:
        return [_column(field, field) for field in fields]
    columns = [_column("key", group)]
    if any(row.get("label") not in (None, row.get("key")) for row in sample):
        columns.append(ExportColumn("label", LABELS["label"]))
    columns.append(ExportColumn("row_count", LABELS["row_count"]))
    measure = getattr(inputs, "measure", None)
    if measure is not None:
        folded = VALUE_LABELS["aggregate"].get(getattr(inputs, "aggregate", "sum"), "")
        columns.append(ExportColumn("value", f"{LABELS.get(measure, measure)} {folded}".strip()))
    return columns


def _column(field: str, name: str) -> ExportColumn:
    """A column reading `field`, worded and read as the column `name` is."""
    vocabulary = VALUE_LABELS.get(name) or (YES_NO_LABELS if name.endswith("_yn") else None)
    return ExportColumn(
        field,
        LABELS.get(name, name),
        vocabulary=vocabulary,
        day=name.endswith("_date"),
        month=name.endswith("_month"),
    )


def _text(column: ExportColumn, value: Any) -> str:
    """A value as the screen words it: a code as its word, a year-month dashed."""
    if value is None:
        return ""
    text = str(value)
    if column.vocabulary is not None:
        return column.vocabulary.get(text, text)
    if column.month and (month := YEAR_MONTH.match(text)):
        return f"{month[1]}-{month[2]}"
    if column.day and PORTAL_DAY.match(text):
        return f"{text[:4]}-{text[4:6]}-{text[6:]}"
    return text


def _portal_day(value: str) -> datetime | None:
    """A registry's `YYYYMMDD` as a date, or None for one no calendar has (`00000000`)."""
    try:
        return datetime(int(value[:4]), int(value[4:6]), int(value[6:]))
    except ValueError:
        return None


def _local(moment: datetime) -> datetime:
    """A stored instant as Korean wall time, the zone dropped - a cell holds no zone."""
    if moment.tzinfo is None:
        return moment
    return moment.astimezone(DOMAIN.source_timezone).replace(tzinfo=None)


def _display_width(text: str) -> int:
    """How many character cells a text takes - a Hangul syllable or other wide letter two."""
    return sum(2 if unicodedata.east_asian_width(char) in "WF" else 1 for char in text)
