# ============================================================
# Imports
# ============================================================

from __future__ import annotations

from app.engine.query import Entity
from app.engine.relations import Edge, edges_of
from app.schemas.library import holding, title, title_shortage


# ============================================================
# Constants
# ============================================================

#: Every query entity the library's agent API and the chat read
#: (rule://backend-agent). `check-backend-agent` holds each to its routes and
#: its tools. The loan statistics are no entity: what a title's newest month
#: counted is a column of the title.
ENTITIES: tuple[Entity, ...] = (
    title.ENTITY,
    holding.ENTITY,
    title_shortage.ENTITY,
)

#: The entity each derived model is declared as - how an edge's far end is named.
_BY_MODEL: dict[type, Entity] = {entity.model: entity for entity in ENTITIES}

#: Every edge between two query entities, read off the models in `ENTITIES`
#: order (rule://backend-relations). The agent API serves one route per edge
#: and `query_related` walks it; an edge pointing at no entity is a KeyError at
#: import - a declaration error, not a gap to skip.
EDGES: tuple[tuple[Entity, Edge, Entity], ...] = tuple(
    (source, edge, _BY_MODEL[edge.target]) for source in ENTITIES for edge in edges_of(source.model)
)
