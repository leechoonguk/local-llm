"""AgentApi: one GET on the app's own ASGI, the parameters as the request line carries them."""

from __future__ import annotations

import pytest

from app.agent.reads.api import _wire
from app.core.exceptions import AgentApiError
from tests.agent.rows import seed, title_row


@pytest.mark.asyncio
async def test_a_get_carries_the_bearer_repeats_a_list_and_spells_a_flag(
    factory, agent_api, asker_token
) -> None:
    """A list value is the parameter repeated, a bool its lowercase word; the asker's bearer rides.

    Two languages sent as one list narrow to both; the same call with no bearer
    is the route's 401, raised with its status and body.
    """
    await seed(
        factory,
        title_row("1", language_code="kor"),
        title_row("2", language_code="eng"),
        title_row("3", language_code="jpn"),
    )

    both = await agent_api.get(
        asker_token, "/agent/library/title/", {"language_code": ["kor", "jpn"], "limit": 5}
    )
    assert both["total"] == 2
    assert {item["language_code"] for item in both["items"]} == {"kor", "jpn"}
    assert str(_wire({"a": True, "b": False, "c": [1, 2], "d": []})) == "a=true&b=false&c=1&c=2"
    with pytest.raises(AgentApiError) as refused:
        await agent_api.get("", "/agent/library/title/", {})
    assert refused.value.status_code == 401
    assert refused.value.problems() == ["Incorrect username or password"]
