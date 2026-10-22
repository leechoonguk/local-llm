"""The edges between derived tables, read off the models rather than declared twice."""

from __future__ import annotations

from app.engine.relations import edges_of
from app.models.library.holding import LibraryHolding
from app.models.library.title import LibraryTitle
from app.schemas.library.query import EDGES, ENTITIES


def test_edges_are_read_off_a_model_in_declaration_order_with_their_cardinality() -> None:
    """A `Mapped[list[...]]` edge is many; a model that declares none has no edge."""
    (holdings,) = edges_of(LibraryTitle)
    assert holdings.name == "holdings"
    assert holdings.source is LibraryTitle and holdings.target is LibraryHolding
    assert holdings.many
    assert holdings.slug() == "holdings"
    assert edges_of(LibraryHolding) == ()


def test_every_edge_joins_two_query_entities() -> None:
    """Each relationship of an entity's model is one edge whose far end is an entity too.

    The count is the models' relationships - one removed from a model is one
    fewer here, which is how a route and a tool that served it are noticed.
    """
    assert len(EDGES) == sum(len(edges_of(entity.model)) for entity in ENTITIES) == 1
    by_name = {entity.name: entity for entity in ENTITIES}
    for source, edge, target in EDGES:
        assert edge.source is source.model
        assert edge.target is target.model
        assert by_name[target.name] is target
    title = by_name["title"]
    assert [(e.name, target.name) for source, e, target in EDGES if source is title] == [
        ("holdings", "holding")
    ]
