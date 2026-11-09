"""Every CRUD service and repository, walked the way a request walks it.

The rule is the template's, not any one domain's: the row `create_*` returned is
there for the next session, `to_read` accepts what `get_*` hands back, a
one-field update changes that field and nothing else, and a missing id is a
`NotFoundError`. Each step runs in its own session - one shared session lets
the identity map answer for a commit that never happened.

The request is built from the schema's own fields. A domain whose validation
refuses a synthetic value (a code that must name a known job, a template that
must compile) is skipped by name: it keeps the rules in its own tests.
"""

import contextlib
import importlib
import inspect
import pkgutil
import re
import types
import typing
from collections.abc import Iterator
from datetime import UTC, date, datetime
from decimal import Decimal
from enum import Enum
from typing import Any
from uuid import UUID, uuid4

import pytest
from pydantic import BaseModel
from sqlalchemy import inspect as sa_inspect
from sqlalchemy.exc import NoInspectionAvailable

import app.repositories
import app.services


MISSING_UUID = uuid4()
VERBS = ("create", "get", "update", "delete")

# One synthetic value per scalar type; `variant` 1 is a second, different value.
SCALARS: tuple[tuple[type, Any], ...] = (
    (bool, lambda variant: variant == 0),
    (int, lambda variant: 7 + variant),
    (float, lambda variant: 1.5 + variant),
    (Decimal, lambda variant: Decimal(3 + variant)),
    (UUID, lambda _variant: uuid4()),
    (datetime, lambda variant: datetime(2026, 1, 2 + variant, tzinfo=UTC)),
    (date, lambda variant: date(2026, 1, 2 + variant)),
)


@pytest.fixture(autouse=True)
def _outside_coverage(request: pytest.FixtureRequest) -> Iterator[None]:
    """These walks stay out of the coverage floor - a domain's lines are its own tests' to reach.

    What pytest-cov's `no_cover` marker does, done here because the marker itself
    fails when the run has no coverage at all (`--no-cov`, as `make test-fast` runs).
    """
    plugin = request.config.pluginmanager.getplugin("_cov")
    controller = getattr(plugin, "cov_controller", None)
    if controller is None:
        yield
        return
    controller.pause()
    yield
    controller.resume()


def _modules(package: types.ModuleType) -> Iterator[types.ModuleType]:
    """Every importable module under the package - one that cannot import has its own red test."""
    for info in pkgutil.walk_packages(package.__path__, f"{package.__name__}."):
        if info.ispkg:
            continue
        try:
            yield importlib.import_module(info.name)
        except Exception:  # noqa: S112
            continue


def _own_classes(module: types.ModuleType, suffix: str) -> list[type]:
    return [
        cls
        for _, cls in inspect.getmembers(module, inspect.isclass)
        if cls.__module__ == module.__name__ and cls.__name__.endswith(suffix)
    ]


def _model_param(function: Any, suffix: str) -> type[BaseModel] | None:
    """The schema class a method takes - `*CreateRequest`, `*UpdateInternal`, ...

    Skips the test when the annotations cannot be resolved at run time (a name
    imported for the type checker only): the signature is then not ours to judge.
    """
    try:
        hints = typing.get_type_hints(function)
    except Exception as error:
        pytest.skip(f"{function.__qualname__}: annotations do not resolve - {error}")
    for name, hint in hints.items():
        if name == "return" or not inspect.isclass(hint) or not issubclass(hint, BaseModel):
            continue
        if hint.__name__.endswith(suffix):
            return hint
    return None


def _required_count(function: Any) -> int:
    parameters = list(inspect.signature(function).parameters.values())[1:]
    return sum(1 for parameter in parameters if parameter.default is inspect.Parameter.empty)


def _services() -> list[Any]:
    """`(Service, noun)` for each `create_/get_/update_/delete_<noun>` family in app.services."""
    found = []
    for module in _modules(app.services):
        for cls in _own_classes(module, "Service"):
            for name in dir(cls):
                noun = name.removeprefix("create_")
                if noun != name and all(hasattr(cls, f"{verb}_{noun}") for verb in VERBS):
                    found.append(pytest.param(cls, noun, id=cls.__name__))
    return found


def _repositories() -> list[Any]:
    """Each repository in app.repositories that carries the four template methods."""
    return [
        pytest.param(cls, id=cls.__name__)
        for module in _modules(app.repositories)
        for cls in _own_classes(module, "Repository")
        if all(hasattr(cls, verb) for verb in VERBS)
    ]


def _text(name: str, metadata: list[Any], variant: int) -> str:
    """A string the field's own length and pattern accept, if one of a few shapes does."""
    low = next((m.min_length for m in metadata if getattr(m, "min_length", None)), 0)
    high = next((m.max_length for m in metadata if getattr(m, "max_length", None)), 60)
    pattern = next((m.pattern for m in metadata if getattr(m, "pattern", None)), None)
    stem = re.sub(r"[^a-z0-9]", "", name.lower()) or "x"
    shapes = (
        "probe@example.com" if "email" in name else f"P{variant}{stem.upper()}",
        f"p{variant}{stem}",
        f"p{variant}-{stem}",
        f"{variant + 1}",
        f"https://p{variant}.example/{stem}",
    )
    texts = [(shape + "x" * low)[:high] for shape in shapes]
    return next((text for text in texts if pattern is None or re.search(pattern, text)), texts[0])


def _value(annotation: Any, metadata: list[Any], name: str, variant: int = 0) -> Any:
    """A value of the field's type; `None` where this walk has nothing to offer."""
    origin = typing.get_origin(annotation)
    arguments = [a for a in typing.get_args(annotation) if a is not type(None)]
    if origin in (typing.Union, types.UnionType, typing.Annotated):
        return _value(arguments[0], metadata, name, variant)
    if origin is typing.Literal:
        return arguments[variant % len(arguments)]
    if origin is not None:
        return origin() if origin in (list, set, dict) else None
    if not inspect.isclass(annotation):
        return None
    if issubclass(annotation, Enum):
        members = list(annotation)
        return members[variant % len(members)]
    if issubclass(annotation, BaseModel):
        return _build(annotation)
    if issubclass(annotation, str):
        return _text(name, metadata, variant)
    lower = next((m.ge for m in metadata if getattr(m, "ge", None) is not None), 0)
    for scalar, make in SCALARS:
        if issubclass(annotation, scalar):
            value = make(variant)
            return value + lower if scalar is int else value
    return None


def _build(model: type[BaseModel], given: dict[str, Any] | None = None) -> BaseModel:
    """The model from its required fields alone, plus what the caller fixes."""
    given = given or {}
    data = {
        name: _value(field.annotation, field.metadata, name)
        for name, field in model.model_fields.items()
        if field.is_required() and name not in given
    }
    return model(**data, **given)


def _held(row: Any) -> dict[str, Any]:
    """What the object holds now, without a query - an expired attribute is left out."""
    if isinstance(row, BaseModel):
        return {name: getattr(row, name) for name in type(row).model_fields}
    try:
        state = sa_inspect(row)
    except NoInspectionAvailable:
        return {}
    return {
        attribute.key: getattr(row, attribute.key)
        for attribute in state.mapper.column_attrs
        if attribute.key not in state.unloaded
    }


def _same(left: Any, right: Any) -> bool:
    """Equal as stored values - SQLite hands a timestamp back without its zone."""
    if isinstance(left, datetime) and isinstance(right, datetime):
        return left.replace(tzinfo=None) == right.replace(tzinfo=None)
    return left == right


def _changed(current: Any, field: Any, name: str) -> Any:
    """A value for the field that differs from the one the row holds, or `None`."""
    if isinstance(current, bool):
        return not current
    new = _value(field.annotation, field.metadata, name, 1)
    return None if new is None or _same(new, current) else new


async def _refusal(call: Any) -> str | None:
    """Why the awaited call is not a NotFoundError - `None` when it is one."""
    try:
        await call
    except Exception as error:
        if any(cls.__name__ == "NotFoundError" for cls in type(error).__mro__):
            return None
        return f"raised {type(error).__name__}: {str(error)[:120]}"
    return "returned instead of raising"


class _ServiceWalk:
    """One service's family of methods and what walking them found."""

    def __init__(self, factory: Any, service: type, noun: str) -> None:
        self.factory = factory
        self.service = service
        self.noun = noun
        self.create, self.get, self.update, self.delete = (
            getattr(service, f"{verb}_{noun}") for verb in VERBS
        )
        self.issues: list[str] = []
        self.kinds: set[str] = set()

    def note(self, kind: str, text: str) -> None:
        """One finding per kind - five fields failing the same way are one defect."""
        if kind not in self.kinds:
            self.kinds.add(kind)
            self.issues.append(text)

    async def read_back(self, item_id: Any, schemas: types.ModuleType) -> None:
        """A fresh session finds the row, and `to_read` takes it as the router would hand it."""
        try:
            async with self.factory() as session:
                found = await self.get(self.service(session), item_id)
        except Exception as error:
            self.note(
                "get",
                f"get_{self.noun}(id) of the row just created raised "
                f"{type(error).__name__}: {str(error)[:120]} - was the create committed?",
            )
            return
        to_read = getattr(schemas, "to_read", None)
        if to_read is None or len(inspect.signature(to_read).parameters) != 1:
            return
        try:
            read = to_read(found)
        except Exception as error:
            self.note(
                "to_read",
                f"to_read(get_{self.noun}(id)) raised {type(error).__name__}: {str(error)[:200]}",
            )
            return
        if getattr(read, "id", item_id) != item_id:
            self.note(
                "to_read", f"to_read(...).id is {getattr(read, 'id', None)!r}, not the row's id"
            )

    async def listed(self, item_id: Any) -> None:
        """The list method that needs no argument carries the created row."""
        for name in sorted(dir(self.service)):
            method = getattr(self.service, name)
            if not (
                name.startswith("list_") and self.noun in name and _required_count(method) == 0
            ):
                continue
            try:
                async with self.factory() as session:
                    rows = await method(self.service(session))
            except Exception as error:
                self.note("list", f"{name}() raised {type(error).__name__}: {str(error)[:120]}")
                return
            if item_id not in [getattr(row, "id", None) for row in rows]:
                self.note("list", f"{name}() does not carry the row just created")
            return

    async def update_one(
        self, item_id: Any, patch: BaseModel, name: str, held: dict[str, Any]
    ) -> dict[str, Any]:
        """Send one field and read the row in a fresh session: it moved, the rest stayed."""
        new = getattr(patch, name)
        try:
            async with self.factory() as session:
                returned = _held(await self.update(self.service(session), item_id, patch, "walk-b"))
            async with self.factory() as session:
                stored = _held(await self.get(self.service(session), item_id))
        except Exception as error:
            self.note(
                "update",
                f"update_{self.noun}(id, {{{name}: {new!r}}}) raised "
                f"{type(error).__name__}: {str(error)[:160]}",
            )
            return held
        if name in returned and not _same(returned[name], new):
            self.note(
                "returned",
                f"update_{self.noun} sent {name}={new!r} and returned {returned[name]!r}",
            )
        if name in stored and not _same(stored[name], new):
            self.note(
                "stored",
                f"update_{self.noun} sent {name}={new!r}; a fresh session reads "
                f"{stored[name]!r} - was the update committed?",
            )
        if stored.get("updated_by", "walk-b") != "walk-b":
            self.note(
                "actor",
                f"update_{self.noun}: updated_by is {stored['updated_by']!r}, not the caller",
            )
        spilled = [
            other
            for other, before in held.items()
            if other not in (name, "updated_by", "updated_at", "version")
            and other in stored
            and not _same(stored[other], before)
        ]
        if spilled:
            self.note("spill", f"update_{self.noun} sent only {name} and also changed {spilled}")
        return {**held, **stored}

    async def updated(self, item_id: Any, held: dict[str, Any], request: type[BaseModel]) -> None:
        """Every field the update request carries, one at a time - switches first."""
        names = sorted(request.model_fields, key=lambda name: not isinstance(held.get(name), bool))
        for name in names:
            if name not in held or "password" in name:
                continue
            new = _changed(held[name], request.model_fields[name], name)
            if new is None:
                continue
            try:
                patch = _build(request, {name: new})
            except Exception as error:
                self.note(
                    "patch",
                    f"{request.__name__}({name}={new!r}) alone is refused: {str(error)[:160]}",
                )
                continue
            held = await self.update_one(item_id, patch, name, held)

    async def missing(self, request: type[BaseModel]) -> None:
        """Read, update and delete of an id no row has all raise NotFoundError."""
        calls: dict[str, Any] = {
            f"get_{self.noun}": lambda service: self.get(service, MISSING_UUID),
            f"delete_{self.noun}": lambda service: self.delete(service, MISSING_UUID),
        }
        with contextlib.suppress(Exception):
            patch = _build(request)
            calls[f"update_{self.noun}"] = lambda service: self.update(
                service, MISSING_UUID, patch, "walk-b"
            )
        for name, call in calls.items():
            async with self.factory() as session:
                why = await _refusal(call(self.service(session)))
            if why:
                self.note(name, f"{name}(a missing id) {why} - expected NotFoundError")

    async def deleted(self, item_id: Any) -> None:
        """After the delete, the next session's read is a NotFoundError."""
        try:
            async with self.factory() as session:
                await self.delete(self.service(session), item_id)
        except Exception as error:
            self.note(
                "delete",
                f"delete_{self.noun}(id) raised {type(error).__name__}: {str(error)[:120]}",
            )
            return
        async with self.factory() as session:
            why = await _refusal(self.get(self.service(session), item_id))
        if why:
            self.note(
                "delete",
                f"get_{self.noun}(id) after delete_{self.noun}(id) {why} - expected NotFoundError",
            )


@pytest.mark.parametrize(("service", "noun"), _services())
async def test_service_round_trip(factory, service: type, noun: str) -> None:
    """Create, read, list, update field by field, miss and delete - each in its own session."""
    walk = _ServiceWalk(factory, service, noun)
    create_request = _model_param(walk.create, "CreateRequest")
    update_request = _model_param(walk.update, "UpdateRequest")
    template = (
        _required_count(walk.create),
        _required_count(walk.update),
        _required_count(walk.get),
    )
    if create_request is None or update_request is None or template != (2, 3, 1):
        pytest.skip(f"{service.__name__}: create/update/get are not the template's signatures")
    try:
        request = _build(create_request)
        async with factory() as session:
            created = await walk.create(service(session), request, "walk-a")
            item_id, held = created.id, _held(created)
    except Exception as error:
        pytest.skip(
            f"{service.__name__}: a synthetic create request is refused - "
            f"{type(error).__name__}: {str(error)[:120]}"
        )
    if held.get("created_by", "walk-a") != "walk-a":
        walk.note("actor", f"create_{noun}: created_by is {held['created_by']!r}, not the caller")
    for name in request.model_fields_set:
        if (
            name in held
            and "password" not in name
            and not _same(held[name], getattr(request, name))
        ):
            walk.note(
                "create",
                f"create_{noun} was sent {name}={getattr(request, name)!r} "
                f"and returned {held[name]!r}",
            )
    await walk.read_back(item_id, importlib.import_module(create_request.__module__))
    await walk.listed(item_id)
    await walk.updated(item_id, held, update_request)
    await walk.missing(update_request)
    await walk.deleted(item_id)
    assert not walk.issues, (
        f"{service.__name__}, each step in its own session as a request runs it:\n  "
        + "\n  ".join(walk.issues)
    )


@pytest.mark.parametrize("repository", _repositories())
async def test_repository_round_trip(factory, repository: type) -> None:
    """`create`, `get`, `update` and `delete` as the services call them, a session each."""
    create_internal = _model_param(repository.create, "CreateInternal")
    update_internal = _model_param(repository.update, "UpdateInternal")
    key = (list(inspect.signature(repository.update).parameters)[1:2] or [""])[0]
    assert create_internal is not None and update_internal is not None, (
        f"{repository.__name__}: create and update take the domain's *CreateInternal and "
        "*UpdateInternal, as every repository here does"
    )
    if not re.search(r"(^|_)id$", key):
        pytest.skip(f"{repository.__name__}: update takes the row, not its id")
    try:
        actor = {"created_by": "walk-a"} if "created_by" in create_internal.model_fields else {}
        internal = _build(create_internal, actor)
        async with factory() as session, session.begin():
            created = await repository(session).create(internal)
        item_id = created.id
    except Exception as error:
        pytest.skip(
            f"{repository.__name__}: a synthetic internal is refused - "
            f"{type(error).__name__}: {str(error)[:120]}"
        )
    issues: list[str] = []
    try:
        async with factory() as session:
            if await repository(session).get(item_id) is None:
                issues.append("get(id) in a fresh session does not find what create returned")
        async with factory() as session, session.begin():
            if await repository(session).update(MISSING_UUID, _build(update_internal)) is not None:
                issues.append("update(a missing id) returned a row, not None")
            if await repository(session).delete(MISSING_UUID):
                issues.append("delete(a missing id) answered true")
        async with factory() as session, session.begin():
            await repository(session).delete(item_id)
        async with factory() as session:
            if await repository(session).get(item_id) is not None:
                issues.append("get(id) after delete(id) still finds the row")
    except Exception as error:
        issues.append(f"raised {type(error).__name__}: {str(error)[:160]}")
    assert not issues, f"{repository.__name__}, each step in its own session:\n  " + "\n  ".join(
        issues
    )
