"""Glossary tests — every declared name reaches the OpenAPI schema with its meaning."""

import pytest

from app.engine.glossary import LABELS, NOTES, SYNONYMS, describe_openapi


def _schema() -> dict:
    return {
        "components": {
            "schemas": {
                "Row": {
                    "properties": {
                        "settled_at": {"type": "string"},
                        "isbn": {"type": "string"},
                        "title": {"type": "string", "description": "hand-written"},
                        "not_declared_anywhere": {"type": "string"},
                    }
                }
            }
        },
        "paths": {
            "/rows/": {
                "get": {"parameters": [{"name": "recorded_date_from", "in": "query"}]},
            }
        },
    }


def test_describe_openapi_fills_label_note_and_format() -> None:
    """A client reads what a field means and how its value is written, not only its spelling.

    The note carries what the label cannot; the suffix promises the format, so
    a `_at` reads as a moment without a sample of the data.
    """
    props = describe_openapi(_schema())["components"]["schemas"]["Row"]["properties"]
    assert props["settled_at"]["description"].startswith(LABELS["settled_at"])
    assert NOTES["settled_at"] in props["settled_at"]["description"]
    assert props["settled_at"]["description"].endswith("ISO 8601 시각")
    assert props["isbn"]["description"] == LABELS["isbn"]


def test_describe_openapi_keeps_hand_written_and_skips_undeclared() -> None:
    """A description the code wrote is the more specific one; an unknown name gets no guess."""
    props = describe_openapi(_schema())["components"]["schemas"]["Row"]["properties"]
    assert props["title"]["description"] == "hand-written"
    assert "description" not in props["not_declared_anywhere"]


def test_describe_openapi_prefers_the_longest_suffix_on_parameters(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """A range bound says which end it is - `_date_from` wins over `_date`."""
    monkeypatch.setitem(LABELS, "recorded_date_from", "기록일")
    operation = describe_openapi(_schema())["paths"]["/rows/"]["get"]
    assert operation["parameters"][0]["description"].endswith("YYYYMMDD, 이 날짜부터")


def test_no_synonym_is_itself_a_declared_name() -> None:
    """A banned second name that is also declared would be allowed and forbidden at once."""
    banned = {name for names in SYNONYMS.values() for name in names}
    assert banned.isdisjoint(LABELS)
    assert set(SYNONYMS) <= set(LABELS)


def test_the_served_schema_carries_the_glossary() -> None:
    """The app's own /openapi.json is described, not only a hand-built schema.

    This is the surface an agent reads its tool arguments from; a response
    field there without a meaning is one it has to guess.
    """
    from app.main import app

    schema = app.openapi()
    holding = schema["components"]["schemas"]["LibraryHoldingReadResponse"]["properties"]
    assert holding["branch_code"]["description"] == LABELS["branch_code"]
