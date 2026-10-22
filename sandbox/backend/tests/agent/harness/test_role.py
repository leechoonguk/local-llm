"""A role's answer as the model is offered it."""

from __future__ import annotations

from tests.agent.stubs import SHOW


def test_an_answer_is_offered_under_its_own_name_and_words() -> None:
    """The answer tool the model calls is named by `name` and described by `description`.

    LangChain names a schema's tool by its `title` and describes it by its
    `description`: a strategy that dropped them would offer the model a tool
    under a name no role checks for.
    """
    [spec] = SHOW.strategy.schema_specs

    assert (spec.name, spec.description) == ("show", "답을 낸다")
    assert spec.json_schema["required"] == ["text"]
