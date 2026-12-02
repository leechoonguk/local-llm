"""The session note - what a failed test says about the two async-session errors."""

from pathlib import Path
from uuid import uuid4

import pytest
from sqlalchemy import text
from sqlalchemy.exc import InvalidRequestError, MissingGreenlet
from sqlalchemy.ext.asyncio import AsyncSession

from app.services.component import ComponentService
from tests.session_notes import ALREADY_BEGUN, session_error_note


HERE = Path(__file__).resolve().parent
ONE = text("SELECT 1")
UNREAD = "  Error extracting attribute: MissingGreenlet: greenlet_spawn has not been called"


class _Writer:
    """A service-shaped object: each write method is one way to meet a used session."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def read(self) -> None:
        await self.session.execute(ONE)

    async def opens_first(self) -> None:
        async with self.session.begin():
            await self.session.execute(ONE)

    async def reads_first(self) -> None:
        await self.session.execute(ONE)
        async with self.session.begin():
            await self.session.execute(ONE)

    async def reads_in_a_condition(self) -> None:
        if await self.session.scalar(ONE) is None:
            return
        async with self.session.begin():
            await self.session.execute(ONE)

    async def calls_own_first(self) -> None:
        await self.read()
        async with self.session.begin():
            await self.session.execute(ONE)

    async def second_transaction(self) -> None:
        async with self.session.begin():
            await self.session.execute(ONE)
        await self.session.execute(ONE)
        async with self.session.begin():
            await self.session.execute(ONE)

    async def reads_on_a_branch_not_taken(self, *, early: bool = False) -> None:
        if early:
            await self.session.execute(ONE)
            return

        async def helper() -> None:
            await self.session.execute(ONE)

        async with self.session.begin():
            await helper()

    async def detaches_then_meets_a_used_session(self) -> None:
        await self.session.execute(ONE)
        await self.session.rollback()
        await _Writer(self.session).read()
        async with self.session.begin():
            await self.session.execute(ONE)

    async def wraps_the_error(self) -> None:
        try:
            await self.reads_first()
        except InvalidRequestError as error:
            raise RuntimeError(f"write failed: {error}") from error


async def _route(writer: _Writer) -> None:
    """A caller that reads and then writes on one session, as a handler might."""
    await writer.read()
    await writer.opens_first()


async def _handler(writer: _Writer) -> None:
    """A caller that only writes: whoever gave it the session had read on it."""
    await writer.opens_first()


async def _note(call, factory, *, used: bool = False, error: type[Exception] = InvalidRequestError):
    """The note for the error `call` raises, frames under tests/ counted as the project's.

    `used` hands the call a session that has already run a statement.
    """
    async with factory() as session:
        if used:
            await session.execute(ONE)
        with pytest.raises(error) as caught:
            await call(_Writer(session))
    note = session_error_note(caught.value, root=HERE)
    assert note is not None
    return note


async def test_a_read_before_the_transaction_is_named_with_its_line(factory) -> None:
    """The method's own session call above its `begin()` is the cause, and is quoted."""
    note = await _note(_Writer.reads_first, factory)

    assert "`reads_first` awaits `self.session.execute` on line " in note
    assert "move that call inside the `async with self.session.begin():` block" in note


async def test_a_read_in_a_condition_above_the_transaction_ran_too(factory) -> None:
    """The test of an `if` always runs, so the lookup in it is named as the cause."""
    note = await _note(_Writer.reads_in_a_condition, factory)

    assert "`reads_in_a_condition` awaits `self.session.scalar` on line " in note
    assert "move that call inside" in note


async def test_another_awaited_call_before_the_transaction_is_named_as_a_possible_read(
    factory,
) -> None:
    """A call that may or may not use the session is named without deciding."""
    note = await _note(_Writer.calls_own_first, factory)

    assert "`calls_own_first` awaits `self.read` on line " in note
    assert "if that call ran and used the session, move it inside" in note


async def test_a_statement_between_two_transactions_is_named(factory) -> None:
    """Calls inside an earlier `begin()` block are not the cause; the one between them is."""
    note = await _note(_Writer.second_transaction, factory)

    assert "`second_transaction` awaits `self.session.execute` on line " in note
    assert "move that call inside" in note


async def test_a_read_on_a_branch_is_not_stated_as_the_cause(factory) -> None:
    """A read under a branch that returned may not have run; a nested function did not."""
    note = await _note(_Writer.reads_on_a_branch_not_taken, factory, used=True)

    assert "`reads_on_a_branch_not_taken` awaits `self.session.execute` on line " in note
    assert "if that call ran and used the session" in note
    assert "an earlier call ran on the same session" in note


async def test_a_read_the_method_rolled_back_is_not_named(factory) -> None:
    """Calls up to a `rollback()` ended their own transaction; the one after it is named."""
    note = await _note(_Writer.detaches_then_meets_a_used_session, factory)

    assert "awaits `_Writer(self.session).read` on line " in note
    assert "`self.session.execute`" not in note


async def test_an_error_wrapped_in_another_is_followed_to_the_method_that_raised_it(
    factory,
) -> None:
    """The frame that re-raised is not the one that called `begin()`."""
    note = await _note(_Writer.wraps_the_error, factory, error=RuntimeError)

    assert "`reads_first` awaits `self.session.execute` on line " in note
    assert "`wraps_the_error` awaits" not in note


async def test_a_caller_that_awaited_something_first_is_named(factory) -> None:
    """The method opens its transaction first, so the note points at who called it."""
    note = await _note(_route, factory)

    assert "`opens_first` opens its transaction before anything else" in note
    assert "tests/test_session_notes.py:" in note
    assert "`_route` awaits `writer.read` on line " in note
    assert "if that call used this session" in note


async def test_a_caller_that_awaited_nothing_was_handed_a_used_session(factory) -> None:
    """Neither the method nor its caller read: the session arrived with a transaction open."""
    note = await _note(_handler, factory, used=True)

    assert "`_handler` awaits nothing before it calls it" in note
    assert "`session.expunge(row)` and `await session.rollback()`" in note


async def test_a_test_that_shares_one_session_is_told_to_open_one_per_call(factory) -> None:
    """No project frame above the method: the earlier call was the test's own."""
    async with factory() as session:
        await session.execute(ONE)
        with pytest.raises(InvalidRequestError) as caught:
            await ComponentService(session).delete_component(uuid4())

    note = session_error_note(caught.value)

    assert note is not None
    assert "app/services/component.py:" in note
    assert "`delete_component` opens its transaction before anything else" in note
    assert "Give each call its own `async with factory() as session:`" in note


def test_the_error_text_alone_gets_both_readings() -> None:
    """Without a frame that opened a transaction the note decides nothing."""
    note = session_error_note(AssertionError(f"create: {InvalidRequestError.__name__}: x"))
    quoted = session_error_note(AssertionError(f"update: {ALREADY_BEGUN}"))

    assert note is None
    assert quoted is not None
    assert "Either the method reads before it opens the transaction" in quoted


def test_an_unread_attribute_is_named_with_where_it_is_set() -> None:
    """A column the database rewrites on UPDATE is set where the row is written."""
    note = session_error_note(
        ValueError(f"1 validation error for ReadResponse\nupdated_at\n{UNREAD}")
    )

    assert note is not None
    assert "`updated_at` is rewritten by the database on UPDATE" in note
    assert "`row.updated_at = …` before `await self.session.flush()`" in note
    assert "`updated_at=…` in the `.values(…)`" in note


def test_an_attribute_the_api_layer_reports_is_named_too() -> None:
    """A response the API layer could not build names the attribute in `loc`."""
    note = session_error_note(
        ValueError(
            "1 validation error:\n  {'type': 'get_attribute_error', 'loc': ('response', "
            "'updated_at'), 'msg': \"Error extracting attribute: MissingGreenlet: greenlet\"}"
        )
    )

    assert note is not None
    assert "`updated_at` is rewritten by the database on UPDATE" in note


def test_an_unread_relationship_is_told_to_load_in_the_query() -> None:
    """A relationship is loaded by the query that reads the row."""
    note = session_error_note(ValueError(f"1 validation error for ReadResponse\nfields\n{UNREAD}"))

    assert note is not None
    assert "`fields` is a relationship" in note


def test_plain_columns_unread_together_mean_the_row_was_expired() -> None:
    """Columns the database does not rewrite are unreadable only on an expired row."""
    note = session_error_note(
        ValueError(
            f"3 validation errors for ReadResponse\nid\n{UNREAD}\nitems.0.name\n{UNREAD}\n"
            f"updated_at\n{UNREAD}"
        )
    )

    assert note is not None
    assert "`id`, `name`, `updated_at`: plain columns are unreadable only when" in note
    assert "`session.expunge(row)` before the rollback" in note


def test_an_unnamed_attribute_gets_every_cause_and_other_errors_get_none() -> None:
    """Without the attribute's name the note lists the causes; other errors carry no note."""
    note = session_error_note(MissingGreenlet("greenlet_spawn has not been called"))

    assert note is not None
    assert "An UPDATE expires the columns the database rewrites" in note
    assert "`selectinload`" in note
    assert "a rollback expires every attribute" in note
    assert session_error_note(ValueError("something else")) is None


def test_a_note_that_cannot_be_worked_out_is_no_note(monkeypatch: pytest.MonkeyPatch) -> None:
    """The failure is reported either way; the note never replaces it with its own error."""

    def broken(*_: object) -> list[object]:
        raise OSError("source file is gone")

    monkeypatch.setattr("tests.session_notes._own_frames", broken)

    assert session_error_note(InvalidRequestError(ALREADY_BEGUN)) is None
