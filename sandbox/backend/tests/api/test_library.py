"""Library API tests — the read-only surface over the derived title table.

The rows come from the nightly derive job, never from a request, so the API
here is a window onto a table another process owns: paging, filtering,
sorting, one row with its namesakes, and the absence of every write verb.
"""

from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from app.dependencies import core as deps_core
from app.models.library.title import LibraryTitle


async def _seed(*rows: object) -> None:
    """Rows the way the derive job leaves them - written into the client's own database."""
    async with deps_core.async_session_factory() as session:
        session.add_all(rows)
        await session.commit()


def _title(isbn: str, title: str, **columns: object) -> LibraryTitle:
    columns.setdefault("subject_code", "813")
    columns.setdefault("language_code", "kor")
    return LibraryTitle(isbn=isbn, title=title, **columns)


@pytest.mark.asyncio
async def test_list_titles_filters_and_sorts_and_the_total_agrees(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    """A fragment on the title, a whole value on the subject, a server-side sort."""
    await _seed(
        _title("9788900000031", "Practical Gardening", subject_code="525", language_code="eng"),
        _title("9788900000017", "바다의 지도", latest_loan_count=9),
        _title("9788900000024", "별을 세는 밤", latest_loan_count=5),
    )

    page = client.get("/api/v1/library/title/", params={"limit": 20}, headers=auth_headers)
    assert page.status_code == 200
    assert page.json()["total"] == 3
    assert [t["isbn"] for t in page.json()["items"]] == [
        "9788900000017",
        "9788900000024",
        "9788900000031",
    ]
    novels = client.get(
        "/api/v1/library/title/",
        params={"subject_code": "813", "title": "지도"},
        headers=auth_headers,
    )
    assert [t["title"] for t in novels.json()["items"]] == ["바다의 지도"]
    assert novels.json()["total"] == 1
    ranked = client.get(
        "/api/v1/library/title/",
        params={"subject_code": "813", "sort": "latest_loan_count", "order": "desc"},
        headers=auth_headers,
    )
    assert [t["latest_loan_count"] for t in ranked.json()["items"]] == [9, 5]
    refused = client.get("/api/v1/library/title/", params={"sort": "id"}, headers=auth_headers)
    assert refused.status_code == 422
    assert client.get("/api/v1/library/title/").status_code == 401


@pytest.mark.asyncio
async def test_title_facets_and_detail_with_its_namesakes(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    """The facets are the rows' own values; the detail lists the author's other editions."""
    await _seed(
        _title("1", "바다의 지도", author="한서윤"),
        _title("2", "별을 세는 밤", author="한서윤"),
        _title("3", "Practical Gardening", subject_code="525", language_code="eng"),
    )

    facets = client.get("/api/v1/library/title/facets", headers=auth_headers)
    assert facets.status_code == 200
    assert facets.json() == {"subject_code": ["525", "813"], "language_code": ["eng", "kor"]}

    rows = client.get("/api/v1/library/title/", headers=auth_headers).json()["items"]
    by_isbn = {row["isbn"]: row for row in rows}
    detail = client.get(f"/api/v1/library/title/{by_isbn['1']['id']}", headers=auth_headers)
    assert detail.status_code == 200
    assert [t["isbn"] for t in detail.json()["same_author"]] == ["2"]
    lonely = client.get(f"/api/v1/library/title/{by_isbn['3']['id']}", headers=auth_headers)
    assert lonely.json()["same_author"] == []
    missing = client.get(f"/api/v1/library/title/{uuid4()}", headers=auth_headers)
    assert missing.status_code == 404
