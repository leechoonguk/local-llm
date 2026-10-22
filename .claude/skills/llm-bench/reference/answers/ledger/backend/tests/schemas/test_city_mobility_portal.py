"""The wire conventions every ledger fed from the 도시 모빌리티 포털 reads through."""

from pydantic import BaseModel

from app.schemas.city_mobility_portal import (
    CityMobilityPortalCount,
    CityMobilityPortalRecord,
    CityMobilityPortalText,
)


class _Record(BaseModel):
    text: CityMobilityPortalText = None
    count: CityMobilityPortalCount = None


def _count(wire: object) -> int | None:
    return _Record.model_validate({"count": wire}).count


def test_text_reads_a_sparse_column_as_absent() -> None:
    """The portal sends empty strings instead of omitting a field; they read as None."""
    assert _Record.model_validate({"text": "  시청 앞 공영주차장 "}).text == "시청 앞 공영주차장"
    assert _Record.model_validate({"text": "   "}).text is None
    assert _Record.model_validate({"text": None}).text is None
    assert _Record.model_validate({"text": 1234}).text is None
    assert CityMobilityPortalRecord.key_text(" 1010001000001 ") == "1010001000001"
    assert CityMobilityPortalRecord.key_text("") is None


def test_count_reads_published_text_as_a_number() -> None:
    """총 주차면수 arrives as text, sometimes with a thousands separator."""
    assert _count("120") == 120
    assert _count("1,024") == 1024


def test_count_is_none_when_the_portal_declines_to_say() -> None:
    """A blank count is not zero, and prose in a count costs the reading, never the record."""
    assert _count("") is None
    assert _count("미정") is None
    assert _count(None) is None


def test_count_leaves_a_value_that_is_not_a_portal_string_to_the_field() -> None:
    """The same schema answers the API, whose clients send numbers."""
    assert _count(7) == 7
