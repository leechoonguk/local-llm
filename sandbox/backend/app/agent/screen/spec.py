# ============================================================
# Imports
# ============================================================

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Any

from app.schemas.component import BINDING_KEY


# ============================================================
# Constants
# ============================================================

# The paths a patch writes in a json-render spec: the root, the state, an element.
ROOT_PATH = "/root"
STATE_PATH = "/state"
STATE_PREFIX = f"{STATE_PATH}/"
ELEMENTS_PREFIX = "/elements/"

# A binding into the rows the model was shown - an envelope's `summary`, an
# inspect answer's `items` - which the state holds as `data.items`.
SHOWN_PAGE = re.compile(r"^/(?P<ref>[^/]+)/(?:summary|items)(?P<rest>/.*)?$")


# ============================================================
# Classes
# ============================================================


@dataclass(frozen=True, slots=True)
class Patch:
    """One json-render spec patch (RFC 6902): a placed element, a root, a tool's state."""

    op: str
    path: str
    value: Any = None

    @property
    def rebased(self) -> Patch:
        """The patch with every `$state` binding in its value made relative to the state.

        json-render reads `{"$state": "/sr/total"}` from the spec's state, and
        the model writes the state's own patch path, `/state/sr`. Measured on
        oMLX Qwen3.6-35B-A3B: a metric and a table bound as `/state/i1/total`
        and `/state/i2/data/items` drew a dash and "no data" over a state that
        held 1,267 and five rows. The prefix is dropped once, so the binding
        names what the state really has.

        And a binding into the page the model was *shown* is moved onto the page
        the state *holds*: an envelope lists `summary` (the first rows' key
        fields) and an inspect answer `items`, both prefixes of `data.items` in
        the same order. Measured by `make agent-eval`: a metric bound to
        `/i1/summary/0/record_count` held nothing, over a state whose
        `/i1/data/items/0/record_count` held the number.
        """
        return Patch(op=self.op, path=self.path, value=_rebased(self.value))

    @property
    def element_id(self) -> str | None:
        """`t1` in `/elements/t1`, when the patch places a whole typed element."""
        if not self.path.startswith(ELEMENTS_PREFIX) or not isinstance(self.value, dict):
            return None
        element_id = self.path.removeprefix(ELEMENTS_PREFIX)
        if "/" in element_id or not isinstance(self.value.get("type"), str):
            return None
        return element_id

    def as_json(self) -> dict[str, Any]:
        patch: dict[str, Any] = {"op": self.op, "path": self.path}
        if self.op != "remove":
            patch["value"] = self.value
        return patch


# ============================================================
# Functions
# ============================================================


def element_path(element_id: str) -> str:
    """The patch path one element is placed at: `/elements/<id>`."""
    return f"{ELEMENTS_PREFIX}{element_id}"


def _rebased(value: Any) -> Any:
    """`value` with each `$state` binding pointed at what the state holds (see `Patch.rebased`)."""
    if isinstance(value, dict):
        binding = value.get(BINDING_KEY)
        if isinstance(binding, str):
            return {**value, BINDING_KEY: _state_path(binding)}
        return {key: _rebased(item) for key, item in value.items()}
    if isinstance(value, list):
        return [_rebased(item) for item in value]
    return value


def _state_path(path: str) -> str:
    """A binding path without the patch path's `/state`, and with a shown page moved onto `data`."""
    if path.startswith(STATE_PREFIX):
        path = path.removeprefix(STATE_PATH)
    match = SHOWN_PAGE.match(path)
    return path if match is None else f"/{match['ref']}/data/items{match['rest'] or ''}"
