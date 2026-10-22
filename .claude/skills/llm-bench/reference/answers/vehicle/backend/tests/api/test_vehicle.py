"""Vehicle domain tests — CRUD over HTTP, auth, the 404 and 409 paths, grounded-first order."""

from uuid import uuid4

from fastapi.testclient import TestClient


def _create(client: TestClient, headers: dict[str, str], **fields: object) -> dict[str, object]:
    body = {"plate": "12가3456", "note": "현장 A 전담"} | fields
    response = client.post("/api/v1/vehicle/", json=body, headers=headers)
    assert response.status_code == 201
    return response.json()


def test_create_vehicle(client: TestClient, auth_headers: dict[str, str]) -> None:
    """A new vehicle is in service, never inspected, at revision 1."""
    created = _create(client, auth_headers)
    assert created["grounded"] is False
    assert created["inspected_at"] is None
    assert created["version"] == 1
    assert created["created_by"] == "tester"


def test_create_vehicle_plate_conflict(client: TestClient, auth_headers: dict[str, str]) -> None:
    """A second vehicle with a taken plate is a 409 carrying the field's code."""
    _create(client, auth_headers)
    response = client.post(
        "/api/v1/vehicle/", json={"plate": "12가3456", "note": "중복"}, headers=auth_headers
    )
    assert response.status_code == 409
    assert response.json()["code"] == "plate_taken"


def test_create_vehicle_plate_bounds(client: TestClient, auth_headers: dict[str, str]) -> None:
    """An empty or over-long plate is a 422 at the boundary, not a database error."""
    for plate in ("", "X" * 41):
        response = client.post(
            "/api/v1/vehicle/", json={"plate": plate, "note": "n"}, headers=auth_headers
        )
        assert response.status_code == 422


def test_list_vehicles_grounded_first(client: TestClient, auth_headers: dict[str, str]) -> None:
    """The default order is grounded first; the plate filter narrows page and total together."""
    _create(client, auth_headers, plate="11가1111")
    _create(client, auth_headers, plate="22나2222", grounded=True)

    page = client.get("/api/v1/vehicle/", headers=auth_headers).json()
    assert [v["plate"] for v in page["items"]] == ["22나2222", "11가1111"]
    assert page["total"] == 2

    filtered = client.get("/api/v1/vehicle/", params={"plate": "나"}, headers=auth_headers)
    assert filtered.json()["total"] == 1


def test_list_vehicles_requires_auth(client: TestClient) -> None:
    """The vehicle is not a public resource — an anonymous caller is refused."""
    assert client.get("/api/v1/vehicle/").status_code == 401


def test_get_vehicle(client: TestClient, auth_headers: dict[str, str]) -> None:
    """A row created through the API is addressable by the id the API returned."""
    vehicle_id = _create(client, auth_headers)["id"]
    response = client.get(f"/api/v1/vehicle/{vehicle_id}", headers=auth_headers)
    assert response.status_code == 200
    assert response.json()["plate"] == "12가3456"


def test_get_vehicle_not_found(client: TestClient, auth_headers: dict[str, str]) -> None:
    """A missing id is a 404 through the domain exception, not a bare HTTPException."""
    assert client.get(f"/api/v1/vehicle/{uuid4()}", headers=auth_headers).status_code == 404


def test_update_vehicle(client: TestClient, auth_headers: dict[str, str]) -> None:
    """Grounding a car and recording its inspection bumps the revision."""
    vehicle_id = _create(client, auth_headers)["id"]
    response = client.patch(
        f"/api/v1/vehicle/{vehicle_id}",
        json={"grounded": True, "inspected_at": "2026-09-01T09:00:00+09:00"},
        headers=auth_headers,
    )
    assert response.status_code == 200
    assert response.json()["grounded"] is True
    assert response.json()["version"] == 2


def test_update_vehicle_not_found(client: TestClient, auth_headers: dict[str, str]) -> None:
    """Updating a missing id is the same 404 — the handler answers every path alike."""
    response = client.patch(
        f"/api/v1/vehicle/{uuid4()}", json={"grounded": True}, headers=auth_headers
    )
    assert response.status_code == 404


def test_delete_vehicle(client: TestClient, auth_headers: dict[str, str]) -> None:
    """A deleted vehicle is gone for the next read."""
    vehicle_id = _create(client, auth_headers)["id"]
    response = client.delete(f"/api/v1/vehicle/{vehicle_id}", headers=auth_headers)
    assert response.json() == {"ok": True}
    assert client.get(f"/api/v1/vehicle/{vehicle_id}", headers=auth_headers).status_code == 404


def test_delete_vehicle_not_found(client: TestClient, auth_headers: dict[str, str]) -> None:
    """Deleting a missing id is a 404, not a silent success."""
    assert client.delete(f"/api/v1/vehicle/{uuid4()}", headers=auth_headers).status_code == 404
