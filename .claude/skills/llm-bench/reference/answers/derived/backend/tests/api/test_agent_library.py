"""Agent API tests - the library's query entities as the chat's tools read them.

`routers/agent_library.py` serves every query entity's list, facets and rank,
and every declared edge's related rows, each the view of one declared tool.
The rows are the derive job's, written here into the client's own database.
"""

from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from app.dependencies import core as deps_core
from app.models.library.title_shortage import LibraryTitleShortage
from tests.agent.rows import holding_row, title_row


BASE = "/api/v1/agent/library"


async def _seed(*rows: object) -> None:
    """Rows the way the derive job leaves them - written into the client's own database."""
    async with deps_core.async_session_factory() as session:
        session.add_all(rows)
        await session.commit()


async def _shelf() -> None:
    """Three titles, two of them held; one title held by two branches."""
    await _seed(
        title_row("9788900000001", title="한국사 이야기", latest_loan_count=3),
        title_row(
            "9788900000002",
            title="History of Rome",
            language_code="eng",
            subject_code="920",
            published_year="2019",
            latest_loan_count=9,
        ),
        title_row("9788900000003", title="별을 세는 밤", branch_count=0, published_year="2021"),
        holding_row("9788900000001", "B01", branch_name="중앙도서관", available_count=1),
        holding_row("9788900000001", "B02", branch_name="동부분관", available_count=0),
        holding_row("9788900000002", "B01", branch_name="중앙도서관", copy_count=5),
    )


@pytest.mark.asyncio
async def test_title_list_narrows_by_every_role_and_sorts(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    """A fragment, a picked value, a year list and a `where` bound narrow the page and its total."""
    await _shelf()

    page = client.get("/api/v1/agent/library/title/", headers=auth_headers).json()
    assert page["total"] == 3
    assert [row["isbn"] for row in page["items"]] == [
        "9788900000001",
        "9788900000002",
        "9788900000003",
    ]
    english = client.get(
        "/api/v1/agent/library/title/", params={"language_code": "eng"}, headers=auth_headers
    ).json()
    assert [row["title"] for row in english["items"]] == ["History of Rome"]
    fragment = client.get(
        "/api/v1/agent/library/title/", params={"title": "별"}, headers=auth_headers
    ).json()
    assert fragment["total"] == 1
    years = client.get(
        "/api/v1/agent/library/title/",
        params=[("published_year", "2019"), ("published_year", "2021")],
        headers=auth_headers,
    ).json()
    assert years["total"] == 2
    busy = client.get(
        "/api/v1/agent/library/title/",
        params={"where": "latest_loan_count>=5", "sort": "latest_loan_count", "order": "desc"},
        headers=auth_headers,
    ).json()
    assert [row["latest_loan_count"] for row in busy["items"]] == [9]


@pytest.mark.asyncio
async def test_a_bad_condition_and_a_missing_login_are_refused(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    """A `where` on a text column, an unknown sort and no bearer never reach the table."""
    text_where = client.get(
        "/api/v1/agent/library/title/", params={"where": "title>=3"}, headers=auth_headers
    )
    assert text_where.status_code == 422
    unknown_sort = client.get(
        "/api/v1/agent/library/holding/", params={"sort": "id"}, headers=auth_headers
    )
    assert unknown_sort.status_code == 422
    for path in ("/title/", "/title/facets", "/title/rank", "/holding/", "/holding/facets"):
        assert client.get(f"{BASE}{path}").status_code == 401


@pytest.mark.asyncio
async def test_facets_are_the_rows_own_values(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    """Each select offers what the rows hold, sorted, nothing else."""
    await _shelf()

    titles = client.get("/api/v1/agent/library/title/facets", headers=auth_headers).json()
    assert titles == {
        "subject_code": ["911", "920"],
        "language_code": ["eng", "kor"],
        "published_year": ["2024", "2021", "2019"],
    }
    holdings = client.get("/api/v1/agent/library/holding/facets", headers=auth_headers).json()
    assert holdings == {"branch_code": ["B01", "B02"], "branch_name": ["동부분관", "중앙도서관"]}


@pytest.mark.asyncio
async def test_a_ranking_counts_groups_folds_a_measure_and_says_its_years(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    """Groups with their rows, a summed measure, the whole folded, and the years spanned unsaid."""
    await _shelf()

    by_subject = client.get(
        "/api/v1/agent/library/title/rank",
        params={"group_by": "subject_code", "sort": "row_count", "order": "desc"},
        headers=auth_headers,
    ).json()
    assert [(row["key"], row["row_count"]) for row in by_subject["items"]] == [
        ("911", 2),
        ("920", 1),
    ]
    assert (by_subject["total"], by_subject["row_total"]) == (2, 3)
    assert by_subject["years"] == ["2019", "2024"]
    by_year = client.get(
        "/api/v1/agent/library/title/rank",
        params={"group_by": "published_year"},
        headers=auth_headers,
    ).json()
    assert by_year["years"] is None
    copies = client.get(
        "/api/v1/agent/library/holding/rank",
        params={"group_by": "branch_name", "measure": "copy_count", "sort": "value"},
        headers=auth_headers,
    ).json()
    assert [(row["key"], row["value"]) for row in copies["items"]] == [
        ("동부분관", 2),
        ("중앙도서관", 7),
    ]
    assert copies["years"] is None
    ungrouped = client.get(
        "/api/v1/agent/library/title/rank", params={"group_by": "isbn"}, headers=auth_headers
    )
    assert ungrouped.status_code == 422


@pytest.mark.asyncio
async def test_holdings_list_and_the_edge_from_one_title(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    """The holding list narrows by its branch; a title's edge reaches only its own branches."""
    await _shelf()

    central = client.get(
        "/api/v1/agent/library/holding/", params={"branch_name": "중앙도서관"}, headers=auth_headers
    ).json()
    assert central["total"] == 2
    titles = client.get("/api/v1/agent/library/title/", headers=auth_headers).json()["items"]
    first = next(row for row in titles if row["isbn"] == "9788900000001")
    edge = client.get(
        f"/api/v1/agent/library/title/{first['id']}/holdings", headers=auth_headers
    ).json()
    assert [row["branch_code"] for row in edge["items"]] == ["B01", "B02"]
    assert edge["total"] == 2
    shelved = client.get(
        f"/api/v1/agent/library/title/{first['id']}/holdings",
        params={"where": "available_count>=1"},
        headers=auth_headers,
    ).json()
    assert [row["branch_name"] for row in shelved["items"]] == ["중앙도서관"]
    missing = client.get(f"/api/v1/agent/library/title/{uuid4()}/holdings", headers=auth_headers)
    assert missing.status_code == 404


@pytest.mark.asyncio
async def test_title_shortages_list_offer_their_month_and_rank_by_author(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    """The shortage list narrows by its month, offers the months it holds, and folds per author."""
    await _seed(
        LibraryTitleShortage(
            isbn="9788900000001",
            title="바다의 지도",
            author="한서윤",
            period="202609",
            loan_count=3,
        ),
        LibraryTitleShortage(
            isbn="9788900000002", author="한서윤", period="202609", reservation_count=5
        ),
        LibraryTitleShortage(isbn="9788900000003", author="이도현", period="202609"),
    )

    page = client.get(
        "/api/v1/agent/library/title-shortage/",
        params={"period": "202609", "sort": "reservation_count", "order": "desc"},
        headers=auth_headers,
    ).json()
    assert page["total"] == 3
    assert [row["isbn"] for row in page["items"]][0] == "9788900000002"
    facets = client.get(
        "/api/v1/agent/library/title-shortage/facets", headers=auth_headers
    ).json()
    assert facets == {"period": ["202609"]}
    by_author = client.get(
        "/api/v1/agent/library/title-shortage/rank",
        params={"group_by": "author", "measure": "reservation_count", "sort": "value"},
        headers=auth_headers,
    ).json()
    assert [(row["key"], row["value"]) for row in by_author["items"]] == [
        ("이도현", 0),
        ("한서윤", 5),
    ]
    for path in ("/title-shortage/", "/title-shortage/facets", "/title-shortage/rank"):
        assert client.get(f"{BASE}{path}").status_code == 401
