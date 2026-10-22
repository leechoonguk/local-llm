# ============================================================
# Imports
# ============================================================

from __future__ import annotations

from collections.abc import Mapping
from typing import Any

import httpx

from app.core.exceptions import AgentApiError
from app.core.settings import API_V1_PREFIX


# ============================================================
# Constants
# ============================================================

#: The host every in-process request names: the first the allowlist carries in
#: every environment (`ALLOWED_HOSTS`), so `TrustedHostMiddleware` lets it in.
AGENT_API_HOST = "http://localhost"

#: How long one route may take. There is no network between here and the route,
#: so this bounds the query alone: a count over the widest table is ~1.5 s, an
#: export window of 5,000 rows tens of milliseconds - a minute is a stuck query.
AGENT_API_TIMEOUT_SECONDS = 60.0


# ============================================================
# Classes
# ============================================================


class AgentApi:
    """The agent API reached in-process: every tool call is one GET on the app's own ASGI.

    A tool is the view of one route of `routers/agent_<domain>.py`
    (rule://backend-agent, Tools Are The Agent API), and it reaches that route
    the way any caller does - through the middleware, with the turn's bearer -
    so what the model reads is exactly what the API serves, and a route the
    API lacks is a call that fails, never a second read path.
    """

    def __init__(self, app: Any) -> None:
        self.client = httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url=AGENT_API_HOST,
            timeout=AGENT_API_TIMEOUT_SECONDS,
        )

    async def get(self, token: str, path: str, params: Mapping[str, Any]) -> Any:
        """The JSON one route answers 200, or `AgentApiError` with what it answered instead.

        A list value is the parameter repeated (`?report_kind=a&report_kind=b`);
        an empty list sends nothing. The caller leaves unset fields out (`exclude_none`).
        """
        response = await self.client.get(
            f"{API_V1_PREFIX}{path}",
            params=_wire(params),
            headers={"Authorization": f"Bearer {token}"},
        )
        if response.status_code != 200:
            body = response.json() if _is_json(response) else response.text
            raise AgentApiError(response.status_code, body)
        return response.json()

    async def aclose(self) -> None:
        await self.client.aclose()


# ============================================================
# Functions
# ============================================================


def _wire(params: Mapping[str, Any]) -> httpx.QueryParams:
    """Query parameters as the request line carries them: a list is the parameter repeated."""
    wired: list[tuple[str, Any]] = []
    for key, value in params.items():
        values = value if isinstance(value, list) else [value]
        wired.extend((key, _text(item)) for item in values)
    return httpx.QueryParams(tuple(wired))


def _text(value: Any) -> str:
    """One value on the request line: a bool as FastAPI parses it, anything else as it prints."""
    if isinstance(value, bool):
        return "true" if value else "false"
    return str(value)


def _is_json(response: httpx.Response) -> bool:
    return response.headers.get("content-type", "").startswith("application/json")
