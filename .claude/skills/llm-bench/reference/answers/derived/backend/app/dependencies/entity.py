# ============================================================
# Imports
# ============================================================

from __future__ import annotations

from collections.abc import Mapping
from typing import Annotated

from fastapi import Depends
from sqlalchemy.orm import DeclarativeBase

from app.engine.query import EntityReads, Query
from app.engine.relations import Edge
from app.schemas.library import holding, title, title_shortage
from app.schemas.library.query import EDGES
from app.services.library.holding import LibraryHoldingService
from app.services.library.relation import QUERIES
from app.services.library.title import LibraryTitleService
from app.services.library.title_shortage import LibraryTitleShortageService


# ============================================================
# Constants
# ============================================================

#: Every query entity's reads, in `ENTITIES` order - the one place the agent
#: API finds a service by an entity's name.
ENTITY_READS: dict[str, EntityReads] = {
    "title": EntityReads(
        entity=title.ENTITY,
        list=LibraryTitleService.list_title_rows,
        count=LibraryTitleService.count_title_rows,
        list_groups=LibraryTitleService.list_title_groups,
        count_groups=LibraryTitleService.count_title_groups,
        row_model=title.LibraryTitleReadResponse,
    ),
    "holding": EntityReads(
        entity=holding.ENTITY,
        list=LibraryHoldingService.list_holdings,
        count=LibraryHoldingService.count_holdings,
        list_groups=LibraryHoldingService.list_holding_groups,
        count_groups=LibraryHoldingService.count_holding_groups,
        row_model=holding.LibraryHoldingReadResponse,
    ),
    "title_shortage": EntityReads(
        entity=title_shortage.ENTITY,
        list=LibraryTitleShortageService.list_title_shortages,
        count=LibraryTitleShortageService.count_title_shortages,
        list_groups=LibraryTitleShortageService.list_title_shortage_groups,
        count_groups=LibraryTitleShortageService.count_title_shortage_groups,
        row_model=title_shortage.LibraryTitleShortageReadResponse,
    ),
}

#: Every edge as the agent API serves it, by its source entity's name and the
#: edge's - the two the route's path spells (`/title/{id}/holdings`) - and the
#: reads of the entity at its far end.
EDGE_READS: dict[tuple[str, str], tuple[Edge, EntityReads]] = {
    (source.name, edge.name): (edge, ENTITY_READS[target.name]) for source, edge, target in EDGES
}


# ============================================================
# Functions
# ============================================================


def get_entity_queries() -> Mapping[type[DeclarativeBase], Query]:
    """Each query entity's compiled query by its model - what a whole result streams off."""
    return QUERIES


EntityQueriesDep = Annotated[Mapping[type[DeclarativeBase], Query], Depends(get_entity_queries)]
