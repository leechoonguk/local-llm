"""Library rows the agent-layer tests read - a title and the branches holding it."""

from __future__ import annotations

from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.models.library.holding import LibraryHolding
from app.models.library.title import LibraryTitle


def title_row(isbn: str = "9788900000001", **fields: Any) -> LibraryTitle:
    """One catalogued edition with every count set, so a read can sort and sum it."""
    values: dict[str, Any] = {
        "isbn": isbn,
        "title": "한국사 이야기",
        "author": "김작가",
        "publisher": "가상출판",
        "published_year": "2024",
        "subject_code": "911",
        "language_code": "kor",
        "branch_count": 1,
        "copy_count": 2,
        "available_count": 1,
        "latest_period": "202609",
        "latest_loan_count": 3,
        "latest_reservation_count": 0,
    }
    return LibraryTitle(**{**values, **fields})


def holding_row(
    isbn: str = "9788900000001", branch_code: str = "B01", **fields: Any
) -> LibraryHolding:
    """One branch's copies of one edition."""
    values: dict[str, Any] = {
        "isbn": isbn,
        "branch_code": branch_code,
        "branch_name": "중앙도서관",
        "call_number": "911-김12",
        "title": "한국사 이야기",
        "copy_count": 2,
        "available_count": 1,
    }
    return LibraryHolding(**{**values, **fields})


async def seed(factory: async_sessionmaker[AsyncSession], *rows: Any) -> list[Any]:
    """Write the rows and hand them back with their ids."""
    async with factory() as session:
        session.add_all(rows)
        await session.commit()
        for row in rows:
            await session.refresh(row)
    return list(rows)
