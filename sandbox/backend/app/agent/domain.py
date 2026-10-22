# ============================================================
# Imports
# ============================================================

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass, field
from typing import Any
from zoneinfo import ZoneInfo

from app.agent.reads.tool import Tool
from app.engine.query import Entity
from app.engine.relations import Edge


# ============================================================
# Classes
# ============================================================


@dataclass(frozen=True, slots=True)
class Fact:
    """A property a sentence may claim of a row that only a read carrying it backs.

    The screen refuses a sentence naming one of `words` when no result it
    read holds the property: none was asked by `argument`, none came from a
    tool whose name holds `tool_part`, and no row carries `field`. The model's
    own knowledge chooses what to read, never what the screen says.
    """

    words: tuple[str, ...]
    argument: str
    field: str
    tool_part: str
    #: What the problem tells the model to read instead.
    remedy: str


@dataclass(frozen=True, slots=True)
class Domain:
    """What one data domain hands the agent: its entities, its tools and its words.

    The agent layer is generic - the harness, the reads, the screen and the
    roles name no table. Everything they need to know about the data they
    serve is declared here once, by the domain (`app/agent/domains/<name>.py`),
    and the registry (`app/agent/registry.py`) names which domain the agent
    serves. A second domain is a second declaration, not an edit of the layer.
    """

    #: The domain's name: the agent API's prefix (`/agent/<name>/`), the tools'
    #: prefix (`<name>_<verb>_<noun>`) and the roles' graph names.
    name: str
    #: Every query entity the agent reads, in the order the prompt lists them.
    entities: tuple[Entity, ...]
    #: Every edge between two of them, as `(source, edge, target)`.
    edges: tuple[tuple[Entity, Edge, Entity], ...]
    #: The declared tools - each one GET route of the agent API.
    tools: tuple[Tool, ...]
    #: The calendar the source dates its rows in - an export's "today" and its times.
    source_timezone: ZoneInfo
    #: What a report's collector is told it is for (`task`'s description).
    collector_description: str
    #: The examples the query tool's description ends with - the calls a small
    #: model follows rather than a rule it reads past.
    query_examples: str
    #: One `where` list as the model writes it, for the query tool's schema.
    where_example: str
    #: One example of an edge walked, for the related-rows tool's description.
    related_example: str
    #: The narrowings a partial page's note suggests: "질문이 말하는 종류는 ...".
    partial_hint: str
    #: Words a sentence claims a condition by, with the conditions a result read
    #: with (or a group it holds) backs each by (`field`, `code`).
    claimed: Mapping[str, tuple[tuple[str, Any], ...]] = field(default_factory=dict)
    #: Words naming a measured value, with the column a bound result must hold
    #: to back it and the column's label: `word -> (column, label)`.
    measures: Mapping[str, tuple[str, str]] = field(default_factory=dict)
    #: What a measure word's problem tells the model to read.
    measure_remedy: str = ""
    #: Properties a sentence may claim that only a read carrying them backs.
    facts: tuple[Fact, ...] = ()
    #: Entities whose number columns are measured on some rows only - a missing
    #: value is unmeasured, not 0, and a read by one says its coverage.
    measured_entities: frozenset[str] = frozenset()
    #: A ranking's group key that is a record's own key, and the entity it opens.
    rank_records: Mapping[str, str] = field(default_factory=dict)

    @property
    def chat_name(self) -> str:
        """The chat's graph name - what a span says the turn ran."""
        return f"{self.name}_chat"

    @property
    def report_name(self) -> str:
        """The report planner's graph name."""
        return f"{self.name}_report"

    @property
    def api_prefix(self) -> str:
        """Where the domain's agent API is mounted: every tool's endpoint is under it."""
        return f"/agent/{self.name}"
