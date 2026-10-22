"""A sample schema of its own that holds every role the query engine compiles.

The library's two entities hold a few roles each; the engine serves every
role, so its tests read a table declared here, on a metadata of its own - the
app's `Base` never sees it and no migration owes it.
"""

from __future__ import annotations

import uuid
from collections.abc import Sequence
from datetime import datetime
from decimal import Decimal
from typing import Any
from uuid import uuid4

from sqlalchemy import (
    DateTime,
    Index,
    Integer,
    Numeric,
    String,
    Uuid,
    and_,
    exists,
    func,
    not_,
    null,
    select,
)
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import DeclarativeBase, Mapped, foreign, mapped_column, relationship, remote

from app.engine.query import FACETS, Column, Entity, Query
from app.models.base import AuditMixin


class SampleBase(DeclarativeBase):
    """The sample's own metadata - created per test, never the app's."""


class SampleParent(SampleBase, AuditMixin):
    """A row other rows hang off, and that hangs off another of its kind."""

    __tablename__ = "sample_parent"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    code: Mapped[str] = mapped_column(String(32), unique=True)
    name: Mapped[str | None] = mapped_column(String(64), default=None)
    parent_code: Mapped[str | None] = mapped_column(String(32), default=None)

    rows: Mapped[list[SampleRow]] = relationship(
        primaryjoin=lambda: foreign(SampleRow.parent_code) == SampleParent.code,
        viewonly=True,
        lazy="raise_on_sql",
    )
    parent: Mapped[SampleParent | None] = relationship(
        primaryjoin=lambda: remote(SampleParent.code) == foreign(SampleParent.parent_code),
        viewonly=True,
        lazy="raise_on_sql",
    )


class SampleRow(SampleBase, AuditMixin):
    """One row of every role: a fragment, a closed list, a facet, numbers, a day, a year."""

    __tablename__ = "sample_row"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    code: Mapped[str] = mapped_column(String(32))
    name: Mapped[str | None] = mapped_column(String(64), default=None)
    note: Mapped[str | None] = mapped_column(String(64), default=None)
    kind: Mapped[str | None] = mapped_column(String(8), default=None)
    category: Mapped[str | None] = mapped_column(String(32), default=None)
    parent_code: Mapped[str | None] = mapped_column(String(32), default=None)
    amount: Mapped[Decimal | None] = mapped_column(Numeric(12, 3), default=None)
    quantity: Mapped[int | None] = mapped_column(Integer, default=None)
    recorded_date: Mapped[str | None] = mapped_column(String(8), default=None)
    recorded_year: Mapped[str | None] = mapped_column(String(4), default=None)
    approved_yn: Mapped[str | None] = mapped_column(String(1), default=None)
    digest: Mapped[str | None] = mapped_column(String(64), default=None)
    source_updated_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), default=None
    )


class SampleTag(SampleBase, AuditMixin):
    """A list hanging off a row - what an `all_of` column asks every value of."""

    __tablename__ = "sample_tag"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    row_code: Mapped[str] = mapped_column(String(32))
    tag: Mapped[str] = mapped_column(String(32))
    alias: Mapped[str | None] = mapped_column(String(32), default=None)


class LetteredBase(DeclarativeBase):
    """A metadata never created: its index is PostgreSQL's alone."""


class SampleLettered(LetteredBase):
    """A table with a character index - compiled, never created (SQLite has no such index)."""

    __tablename__ = "sample_lettered"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    name: Mapped[str | None] = mapped_column(String(64), default=None)
    other: Mapped[str | None] = mapped_column(String(64), default=None)


Index(
    "ix_sample_lettered_name_letters",
    func.string_to_array(SampleLettered.name, null()),
    postgresql_using="gin",
)
Index("ix_sample_lettered_other", SampleLettered.other)


def _tagged(tags: Sequence[str]) -> Any:
    return exists().where(SampleTag.row_code == SampleRow.code, SampleTag.tag.in_(tags))


def _untagged(words: Sequence[str]) -> Any:
    return and_(
        *(
            not_(exists().where(SampleTag.row_code == SampleRow.code, SampleTag.tag.like(f"%{w}%")))
            for w in words
        )
    )


async def tags_of(session: AsyncSession, names: Sequence[str]) -> list[str]:
    """The tags an alias names - what a resolved column reads its values into."""
    found = select(SampleTag.tag).where(SampleTag.alias.in_(names)).distinct()
    return list((await session.execute(found)).scalars().all())


#: Every role on one table, and every exception the engine reads.
ROW = Entity(
    name="row",
    model=SampleRow,
    exact={
        "kind": ("a", "b"),
        "category": FACETS,
        "parent_code": "sample_parent.code",
    },
    groups=("category", "kind", "recorded_year", "recorded_month"),
    hidden={"digest": "a row's fingerprint, no reader's question"},
    virtual=(
        Column("recorded_month", "month", virtual=True),
        Column("tagged", "flag", virtual=True, default=True),
        Column("tag", "exact", virtual=True, all_of=True),
        Column("alias", "exact", virtual=True, all_of=True),
        Column("any_alias", "exact", virtual=True),
        Column("without_tag", "text", virtual=True),
    ),
    key=("code",),
    default_order=(("amount", "desc"),),
    offered=("kind",),
    folded=("note",),
)

#: The same table bound with every hook a repository may hand the engine.
ROW_QUERY = Query(
    ROW,
    base=lambda: select(SampleRow),
    bindings={"recorded_month": func.substr(SampleRow.recorded_date, 1, 6)},
    predicates={
        "tagged": lambda _: exists().where(SampleTag.row_code == SampleRow.code),
        "tag": _tagged,
        "alias": _tagged,
        "any_alias": _tagged,
        "without_tag": _untagged,
    },
    labels={"category": func.max(func.upper(SampleRow.category))},
    resolvers={"alias": tags_of, "any_alias": tags_of},
)

#: A parent table with no number - a ranking folds nothing but its count.
PARENT = Entity(
    name="parent",
    model=SampleParent,
    groups=("name",),
    key=("code",),
    default_order=(("code", "asc"),),
)


async def _named(session: AsyncSession, rows: list[Any]) -> list[Any]:
    for row in rows:
        row.name = f"{row.name}!"
    return rows


PARENT_QUERY = Query(PARENT, base=lambda: select(SampleParent), links=_named)

LETTERED = Entity(name="lettered", model=SampleLettered)
LETTERED_QUERY = Query(LETTERED, base=lambda: select(SampleLettered))
