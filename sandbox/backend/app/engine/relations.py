# ============================================================
# Imports
# ============================================================

from __future__ import annotations

from dataclasses import dataclass

from sqlalchemy import inspect
from sqlalchemy.orm import DeclarativeBase


# ============================================================
# Classes
# ============================================================


@dataclass(frozen=True, slots=True)
class Edge:
    """One `relationship()` between two derived tables, read off the model that declares it.

    The declaration is the edge (rule://backend-relations): nothing here is
    written per edge, so an edge declared on a model is one the agent API
    serves and `query_related` walks the moment it exists.
    """

    #: The model the edge is declared on.
    source: type[DeclarativeBase]
    #: The relationship attribute's name (`ingredients`, `business`).
    name: str
    #: The model the edge points at - the source itself on a self edge.
    target: type[DeclarativeBase]
    #: `Mapped[list[...]]` - many rows at the far end, or at most one.
    many: bool

    def slug(self) -> str:
        """The edge as a path segment: `label_allergens` is `label-allergens`."""
        return self.name.replace("_", "-")


# ============================================================
# Functions
# ============================================================


def edges_of(model: type[DeclarativeBase]) -> tuple[Edge, ...]:
    """Every relationship the model declares, as edges, in declaration order."""
    return tuple(
        Edge(
            source=model,
            name=relationship.key,
            target=relationship.mapper.class_,
            many=bool(relationship.uselist),
        )
        for relationship in inspect(model).relationships
    )
