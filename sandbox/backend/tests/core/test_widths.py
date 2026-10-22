"""A schema never admits a value wider than the column it lands in.

`app.core.widths` is what a model's `String(...)` and its schema's
`Field(max_length=...)` both read. A schema bound wider than its column passes
a value that the INSERT then refuses - on a ledger that fails the whole page
for one long name, on a run it leaves the row RUNNING. Pairs every schema
module with the model module of the same path and compares each field's bound
with the column of the same name.
"""

import importlib
import pkgutil
from types import ModuleType

import pytest
from annotated_types import MaxLen
from pydantic import BaseModel
from sqlalchemy import String

import app.schemas
from app.models.base import Base


def _schema_modules() -> list[ModuleType]:
    return [
        importlib.import_module(info.name)
        for info in pkgutil.walk_packages(app.schemas.__path__, "app.schemas.")
        if not info.ispkg
    ]


def _column_widths(module_name: str) -> dict[str, int]:
    """Every `String(n)` column the model module of the same path declares, by name."""
    widths: dict[str, int] = {}
    for mapper in Base.registry.mappers:
        if mapper.class_.__module__ != module_name:
            continue
        for column in mapper.columns:
            if isinstance(column.type, String) and column.type.length is not None:
                widths[column.name] = column.type.length
    return widths


def _bounds(model: type[BaseModel]) -> dict[str, int]:
    """Every field of `model` with a `max_length`, by name."""
    return {
        name: meta.max_length
        for name, field in model.model_fields.items()
        for meta in field.metadata
        if isinstance(meta, MaxLen)
    }


def _reads_only(model: type[BaseModel]) -> bool:
    """A filter, a facet set or a response: its bounds are a query's, never a column's."""
    return any(word in model.__name__ for word in ("Filter", "Facets", "Response"))


def _pairs() -> list[tuple[str, str, int, int]]:
    found = []
    for module in _schema_modules():
        widths = _column_widths(module.__name__.replace("app.schemas.", "app.models.", 1))
        if not widths:
            continue
        for value in vars(module).values():
            if not (isinstance(value, type) and issubclass(value, BaseModel)):
                continue
            if value.__module__ != module.__name__ or _reads_only(value):
                continue
            for name, bound in _bounds(value).items():
                if name in widths:
                    found.append((f"{value.__name__}.{name}", name, bound, widths[name]))
    return found


PAIRS = _pairs()


def test_the_pairing_reaches_ledgers_runs_and_settings() -> None:
    """The comparison below covers the tables the widths were shared for."""
    owners = {owner.split(".")[0] for owner, *_ in PAIRS}
    assert {"LibraryLedgerHoldingMutable", "BatchRunBase", "LlmCreateRequest"} <= owners


@pytest.mark.parametrize(("owner", "column", "bound", "width"), PAIRS, ids=[p[0] for p in PAIRS])
def test_a_schema_bound_fits_its_column(owner: str, column: str, bound: int, width: int) -> None:
    """A value the schema accepts is one the column stores."""
    assert bound <= width, f"{owner} admits {bound} characters into {column} String({width})"
