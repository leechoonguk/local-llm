"""Patch: what it places, and its bindings pointed at what the state holds."""

from __future__ import annotations

from app.agent.screen.spec import Patch


def test_a_patch_says_what_it_places() -> None:
    """The loop routes a line by what it is: a typed element, or a plain patch."""
    element = Patch(op="add", path="/elements/t1", value={"type": "Table"})
    assert element.element_id == "t1"
    assert Patch(op="add", path="/elements/t1/props", value={"type": "x"}).element_id is None
    assert Patch(op="add", path="/elements/t1", value={"props": {}}).element_id is None
    assert Patch(op="add", path="/root", value="a").element_id is None


def test_a_binding_written_as_the_state_patch_path_is_made_relative_to_the_state() -> None:
    """Measured: `/state/i1/total` drew a dash over 1,267 - json-render reads `/i1/total`.

    Only a leading `/state/` goes, only on a `$state` binding: a prop that is
    plain text keeps what it says, and a correct binding is left alone.
    """
    patch = Patch(
        op="add",
        path="/elements/m1",
        value={
            "type": "Metric",
            "props": {
                "value": {"$state": "/state/i1/total"},
                "label": "/state/i1",
                "rows": [{"$state": "/i2/data/items"}],
            },
        },
    )

    assert patch.rebased.value == {
        "type": "Metric",
        "props": {
            "value": {"$state": "/i1/total"},
            "label": "/state/i1",
            "rows": [{"$state": "/i2/data/items"}],
        },
    }


def test_a_binding_into_the_page_the_model_was_shown_reads_the_page_the_state_holds() -> None:
    """Measured by `make agent-eval`: `/i1/summary/0/record_count` held nothing over a real count.

    `summary` and an inspect's `items` are prefixes of `data.items` in the same
    order, so the move is exact; any other path is left as the model wrote it.
    """
    patch = Patch(
        op="add",
        path="/elements/m1",
        value={
            "type": "Metric",
            "props": {
                "value": {"$state": "/i1/summary/0/record_count"},
                "rows": {"$state": "/state/i2/items"},
                "total": {"$state": "/i1/total"},
            },
        },
    )

    assert patch.rebased.value["props"] == {
        "value": {"$state": "/i1/data/items/0/record_count"},
        "rows": {"$state": "/i2/data/items"},
        "total": {"$state": "/i1/total"},
    }


def test_a_patch_on_the_wire_carries_a_value_unless_it_removes() -> None:
    """The stream's `patch` event: `remove` has no value to send, every other op does."""
    assert Patch(op="add", path="/elements/a", value=1).as_json() == {
        "op": "add",
        "path": "/elements/a",
        "value": 1,
    }
    assert Patch(op="remove", path="/elements/a").as_json() == {
        "op": "remove",
        "path": "/elements/a",
    }
