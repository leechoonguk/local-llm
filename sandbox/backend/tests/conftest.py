"""Shared fixtures: an isolated SQLite client, auth headers, and a hermetic env.

Every fixture here exists to keep a test from depending on something outside its
own file — the production engine, an ambient environment variable, or a token
minted by another test.
"""

import os
import re
from collections.abc import AsyncIterator

import pytest
from fastapi.testclient import TestClient
from langgraph.checkpoint.memory import InMemorySaver
from sqlalchemy import event
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)
from sqlalchemy.pool import StaticPool

from app.agent.reads.api import AgentApi
from app.core.security import create_access_token
from app.core.settings import Settings, settings
from app.main import app
from app.models.agent.conversation import AgentConversation  # noqa: F401 — on metadata
from app.models.agent.message import AgentMessage  # noqa: F401 — on metadata
from app.models.agent.prompt import AgentPrompt  # noqa: F401 — on metadata
from app.models.agent.run import AgentRun  # noqa: F401 — on metadata
from app.models.agent.step import AgentStep  # noqa: F401 — on metadata
from app.models.base import Base
from app.models.batch.run import BatchRun  # noqa: F401 — on metadata
from app.models.batch.schedule import BatchSchedule  # noqa: F401 — on metadata
from app.models.batch.step import BatchStep  # noqa: F401 — on metadata
from app.models.component import Component  # noqa: F401 — on metadata
from app.models.integration.call import IntegrationCall  # noqa: F401 — on metadata
from app.models.integration.field import IntegrationField  # noqa: F401 — on metadata
from app.models.integration.operation import IntegrationOperation  # noqa: F401 — on metadata
from app.models.integration.provider import Integration  # noqa: F401 — on metadata
from app.models.integration.secret import IntegrationSecret  # noqa: F401 — on metadata
from app.models.library.holding import LibraryHolding  # noqa: F401 — on metadata
from app.models.library.ledger_holding import LibraryLedgerHolding  # noqa: F401 — on metadata
from app.models.library.ledger_loan_stat import LibraryLedgerLoanStat  # noqa: F401 — on metadata
from app.models.library.ledger_title import LibraryLedgerTitle  # noqa: F401 — on metadata
from app.models.library.title import LibraryTitle  # noqa: F401 — on metadata
from app.models.llm import Llm  # noqa: F401 — on metadata
from app.models.refresh import Refresh  # noqa: F401 — on metadata
from app.models.user import User  # noqa: F401 — on metadata
from tests.agent.scripted import take_transcripts
from tests.session_notes import session_error_note


# Prevent scheduler from starting during tests
settings.env = "test"


@pytest.fixture(autouse=True)
def isolate_settings_environment(monkeypatch: pytest.MonkeyPatch) -> dict[str, str]:
    """Hide ambient environment variables that map to Settings fields.

    `Settings(_env_file=None, ...)` bypasses the .env file but **not**
    `os.environ`: pydantic-settings reads the process environment first. A shell
    (or CI job) that exported the root .env — `REDIS_URL`, `ITEMS_PER_USER`, … —
    therefore changed what the settings tests observed, and the same commit was
    green in one terminal and red in another.

    The names come from the model, not a hardcoded list, so a new field cannot
    reintroduce the leak. What was hidden is returned, because one test starts
    a subprocess that imports the app and needs the suite's own environment
    (`[tool.pytest.ini_options] env`) - the process it starts, not this one.
    """
    hidden: dict[str, str] = {}
    for field in Settings.model_fields:
        for name in (field.upper(), field):
            value = os.environ.get(name)
            if value is not None:
                hidden[name] = value
            monkeypatch.delenv(name, raising=False)
    return hidden


@pytest.fixture()
async def client() -> AsyncIterator[TestClient]:
    """Isolated in-memory SQLite client.

    The REAL get_session() dependency runs against a test engine swapped in
    place of the production one — the request lifecycle (session create /
    yield / close) is exercised, not a dependency override.
    """
    from app.dependencies import core as deps_core

    engine = create_async_engine(
        "sqlite+aiosqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    with_postgresql_functions(engine)
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    # Point the session factory used by get_session() at the test engine.
    deps_core.async_session_factory = async_sessionmaker(
        engine, class_=AsyncSession, expire_on_commit=False
    )

    with TestClient(app) as c:
        # The lifespan opens no checkpointer in tests: the chat's threads live
        # in this client's own process memory.
        app.state.agent_checkpointer = InMemorySaver()
        yield c

    deps_core.async_session_factory = async_sessionmaker(  # reset for other fixtures
        engine, class_=AsyncSession, expire_on_commit=False
    )
    await engine.dispose()


@pytest.fixture()
def auth_headers(client: TestClient) -> dict[str, str]:
    """Create a test user and return Bearer auth headers."""
    client.post(
        "/api/v1/user/",
        json={"username": "tester", "email": "tester@example.com", "password": "secret-pass"},
    )
    response = client.post(
        "/api/v1/auth/login",
        data={"username": "tester", "password": "secret-pass"},
    )
    token = response.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture()
async def engine():
    """In-memory SQLite engine with all tables — for repository/service tests."""
    engine = create_async_engine(
        "sqlite+aiosqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    with_postgresql_functions(engine)
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    yield engine
    await engine.dispose()


def with_postgresql_functions(engine: AsyncEngine) -> None:
    """Give the SQLite double the PostgreSQL functions the app's SQL may name.

    `regexp_replace(text, pattern, replacement, flags)` is the one PostgreSQL
    function this project's SQL has needed; SQLite has no regex at all, so the
    function is Python's. Registered on connect, before the first connection -
    the pool is static, so that is the only one.
    """

    @event.listens_for(engine.sync_engine, "connect")
    def _register(dbapi_connection, _record) -> None:
        dbapi_connection.create_function("regexp_replace", 4, _regexp_replace)


def _regexp_replace(text: str | None, pattern: str, replacement: str, _flags: str) -> str | None:
    return None if text is None else re.sub(pattern, replacement, text)


@pytest.fixture()
def factory(engine):
    """Session factory bound to the in-memory engine."""
    return async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)


@pytest.fixture()
async def agent_api(factory) -> AsyncIterator[AgentApi]:
    """The agent API over the test engine - what a tool call under `factory`'s rows reaches.

    The app's session dependency is pointed at `factory` for the test, as
    `client` points it at its own engine, so a route the tool calls reads the
    rows the test seeded.
    """
    from app.dependencies import core as deps_core

    previous = deps_core.async_session_factory
    deps_core.async_session_factory = factory
    api = AgentApi(app)
    yield api
    await api.aclose()
    deps_core.async_session_factory = previous


@pytest.fixture()
async def asker_token(factory) -> str:
    """A bearer of a user the test engine holds - the token a turn hands its tools."""
    async with factory() as session:
        # Never logged in: the token is minted, as a report's is (`AgentRunner`).
        user = User(username="asker", email="asker@example.com", hashed_password="unused")
        session.add(user)
        await session.commit()
        return create_access_token(str(user.id))


@pytest.hookimpl(wrapper=True)
def pytest_runtest_makereport(item: pytest.Item, call: pytest.CallInfo[None]):  # noqa: ARG001
    """A failed test reports what its error alone does not say.

    A scripted model's calls are attached as a section. An ORM session error gets
    one sentence on the failure line itself (`tests/session_notes.py`).
    """
    note = session_error_note(call.excinfo.value) if call.excinfo is not None else None
    report = yield
    if note is not None and report.failed:
        crash = getattr(report.longrepr, "reprcrash", None)
        if crash is not None:
            first, _, rest = crash.message.partition("\n")
            crash.message = f"{first} - {note}" + (f"\n{rest}" if rest else "")
        report.sections.append(("session note", note))
    if report.when == "call" and report.failed:
        transcripts = take_transcripts()
        if transcripts:
            report.sections.append(("scripted model transcript", transcripts))
    elif report.when == "teardown":
        take_transcripts()
    return report
