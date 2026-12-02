"""What an async-session error means in this project, as one sentence.

The two errors the async ORM session raises name neither the file nor the
cause: "A transaction is already begun on this Session" does not say which side
used the session first, and `MissingGreenlet` does not say which attribute was
loaded or where it should have been set. A failed test carries the sentence on
its failure line (`conftest.py`), so the cause is read where the failure is.

The sentence states only what the traceback and the source show. Where they
leave two readings open it gives both and what tells them apart.
"""

import ast
import re
from pathlib import Path

from app.models.base import Base


APP_ROOT = Path(__file__).resolve().parent.parent / "app"

ALREADY_BEGUN = "A transaction is already begun on this Session"
MISSING_GREENLET = "MissingGreenlet"

# A call that runs a statement on the method's own session.
SESSION_CALL = re.compile(
    r"^self\.(session\.(execute|scalars?|get|stream\w*|refresh)|\w*repo(sitory)?\.\w+)$"
)
# A call that ends the transaction a read began.
ENDS_TRANSACTION = re.compile(r"session\.(rollback|commit|close)$")
# pydantic names the attribute it could not read: one line above the error in
# its own report, in `loc` when the API layer re-raises it.
UNREAD_ATTRIBUTE = re.compile(
    r"^(?:\S*\.)?(\w+)\n\s+Error extracting attribute: MissingGreenlet"
    r"|'loc': \([^)]*'(\w+)',?\), 'msg': .Error extracting attribute: MissingGreenlet",
    re.M,
)

BLOCK = "the `async with self.session.begin():` block"

Frame = tuple[Path, str, int]
Awaited = tuple[int, str, bool]


def session_error_note(error: BaseException, root: Path = APP_ROOT) -> str | None:
    """One sentence on an async-session error: where it comes from and what to move.

    `root` is the tree whose frames count as the project's own code. A note that
    cannot be worked out is no note: the failure it would annotate is reported
    either way, and must not be replaced by an error from here.
    """
    try:
        text = str(error)
        if ALREADY_BEGUN in text:
            return _already_begun_note(error, root)
        if MISSING_GREENLET in text or type(error).__name__ == MISSING_GREENLET:
            return _missing_greenlet_note(text)
    except Exception:  # noqa: BLE001
        return None
    return None


def _already_begun_note(error: BaseException, root: Path) -> str:
    """Which side used the session first - the method itself, or whoever called it."""
    cause = (
        "the session had already run a statement when `session.begin()` was called - "
        "a read autobegins a transaction"
    )
    frames = _own_frames(error, root)
    if not frames or not _opens_transaction(frames[-1]):
        return (
            f"{cause}. Either the method reads before it opens the transaction (move the "
            f"read inside {BLOCK}) or an earlier call ran on the same session (give each "
            "call its own `async with factory() as session:`)"
        )
    path, function, line = frames[-1]
    where = f"{path.relative_to(root.parent)}:{line} `{function}`"
    before = _awaited_before(path, function, line)
    read = next((item for item in before if item[2] and SESSION_CALL.match(item[1])), None)
    if read is not None:
        return (
            f"{cause}. {where} awaits `{read[1]}` on line {read[0]}, before the "
            f"transaction it opens - move that call inside {BLOCK}"
        )
    if before:
        at, called, _ = next((item for item in before if SESSION_CALL.match(item[1])), before[0])
        return (
            f"{cause}. {where} awaits `{called}` on line {at}, before the transaction "
            f"it opens - if that call ran and used the session, move it inside {BLOCK}; if "
            "not, an earlier call ran on the same session"
        )
    opens = f"{cause}. {where} opens its transaction before anything else, so the session"
    callers = [frame for frame in frames[:-1] if (frame[0], frame[1]) != (path, function)]
    if not callers:
        return (
            f"{opens} reached it used: an earlier call in this test or its fixtures ran on "
            "the same session. Give each call its own `async with factory() as session:`, as "
            "each request gets its own session"
        )
    caller_path, caller, caller_line = callers[-1]
    caller_where = f"{caller_path.relative_to(root.parent)}:{caller_line} `{caller}`"
    earlier = _awaited_before(caller_path, caller, caller_line)
    if earlier:
        return (
            f"{opens} reached it used. {caller_where} awaits `{earlier[0][1]}` on line "
            f"{earlier[0][0]} before it calls it - if that call used this session, the read "
            "belongs inside the method's own transaction"
        )
    return (
        f"{opens} reached it used. {caller_where} awaits nothing before it calls it, so "
        "whatever handed over the session had read on it and left the transaction open - a "
        "read that hands its session on ends with `session.expunge(row)` and `await "
        "session.rollback()`"
    )


def _own_frames(error: BaseException, root: Path) -> list[Frame]:
    """The frames under `root` the error passed through, outermost first.

    An error re-raised inside another carries its own traceback, so the chain is
    followed down to the one the session raised. The last frame is the method
    that called `begin()`.
    """
    frames: list[Frame] = []
    seen: BaseException | None = error
    while seen is not None:
        own: list[Frame] = []
        traceback = seen.__traceback__
        while traceback is not None:
            code = traceback.tb_frame.f_code
            path = Path(code.co_filename)
            if root in path.parents:
                own.append((path, code.co_name, traceback.tb_lineno))
            traceback = traceback.tb_next
        if own and frames and frames[-1][:2] == own[0][:2]:
            frames.pop()
        frames.extend(own)
        inner = seen.__cause__ or seen.__context__
        seen = inner if inner is not None and ALREADY_BEGUN in str(inner) else None
    return frames


def _opens_transaction(frame: Frame) -> bool:
    """Whether the frame stopped on a line that opens a transaction."""
    path, _, line = frame
    lines = path.read_text().splitlines()
    return line <= len(lines) and ".begin(" in lines[line - 1]


def _awaited_before(path: Path, function: str, line: int) -> list[Awaited]:
    """What `function` awaits above `line` with no transaction of its own around it.

    Each entry is the line, what is called, and whether it ran for certain: a call
    under a branch that does not lead to `line` may not have. Calls up to a
    `rollback()`, `commit()` or `close()` are left out, as are nested functions.
    """
    for node in ast.walk(ast.parse(path.read_text())):
        if not isinstance(node, ast.AsyncFunctionDef) or node.name != function:
            continue
        if not node.lineno <= line <= (node.end_lineno or node.lineno):
            continue
        parents = {
            child: parent for parent in ast.walk(node) for child in ast.iter_child_nodes(parent)
        }
        found: list[Awaited] = []
        ended = 0
        for inner in ast.walk(node):
            call = _awaited(inner)
            if call is None or (call.end_lineno or call.lineno) >= line:
                continue
            certain = _reaches(inner, node, parents, line)
            if certain is None:
                continue
            called = ast.unparse(call.func if isinstance(call, ast.Call) else call)
            if ENDS_TRANSACTION.search(called):
                ended = max(ended, call.lineno)
            found.append((call.lineno, called, certain))
        return sorted(item for item in found if item[0] > ended)
    return []


def _awaited(node: ast.AST) -> ast.expr | None:
    """The expression a node suspends on, if it is one of the forms that do."""
    if isinstance(node, ast.Await):
        return node.value
    if isinstance(node, ast.AsyncFor) or (isinstance(node, ast.comprehension) and node.is_async):
        return node.iter
    if isinstance(node, ast.AsyncWith):
        return node.items[0].context_expr
    return None


def _reaches(
    inner: ast.AST, function: ast.AST, parents: dict[ast.AST, ast.AST], line: int
) -> bool | None:
    """Whether control passes `inner` on its way to `line`.

    None for what never counts: a nested function, and a transaction (the
    statement that opens one, or anything inside it). False under a branch that
    does not contain `line`.
    """
    certain = True
    child = inner
    while child is not function:
        parent = parents[child]
        if isinstance(child, ast.FunctionDef | ast.AsyncFunctionDef | ast.Lambda | ast.ClassDef):
            return None
        if isinstance(child, ast.AsyncWith) and "begin" in ast.unparse(child.items[0]):
            return None
        in_body = isinstance(child, ast.stmt | ast.ExceptHandler | ast.match_case)
        if in_body and parent is not function:
            start = getattr(parent, "lineno", line)
            end = getattr(parent, "end_lineno", None) or start
            if not start <= line <= end:
                certain = False
        child = parent
    return certain


def _missing_greenlet_note(text: str) -> str:
    """Which attribute was loaded outside an awaited call, and where it should be set."""
    cause = "MissingGreenlet is an ORM attribute loaded outside an awaited call"
    names = sorted({first or second for first, second in UNREAD_ATTRIBUTE.findall(text)})
    quoted = ", ".join(f"`{name}`" for name in names)
    relationships = {
        relation.key for mapper in Base.registry.mappers for relation in mapper.relationships
    }
    refreshed = {
        column.name
        for table in Base.metadata.tables.values()
        for column in table.columns
        if column.onupdate is not None
    }
    if names and set(names) <= refreshed:
        return (
            f"{cause}. {quoted} is rewritten by the database on UPDATE, so the write left it "
            f"expired - set it in the repository method that writes the row: `row.{names[0]} = "
            f"…` before `await self.session.flush()`, or `{names[0]}=…` in the `.values(…)` of "
            "an `update()` statement, as the sibling repositories do"
        )
    if len(names) == 1 and names[0] in relationships:
        return (
            f"{cause}. {quoted} is a relationship - load it in the query that reads the "
            "row (`selectinload`), not by attribute access afterwards"
        )
    columns = {column.name for table in Base.metadata.tables.values() for column in table.columns}
    if set(names) & (columns - refreshed):
        return (
            f"{cause}. {quoted}: plain columns are unreadable only when the whole row is "
            "expired - its transaction ended while the row was still attached (a rollback, "
            "or a commit on a session made without `expire_on_commit=False`). Read the "
            "values before the transaction ends, or `session.expunge(row)` before the rollback"
        )
    return (
        f"{cause}. An UPDATE expires the columns the database rewrites (set them in the "
        "repository method that writes the row, as the sibling repositories do), a "
        "relationship is loaded in the query (`selectinload`), and a rollback expires every "
        "attribute of a row still attached to the session"
    )
