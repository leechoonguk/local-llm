# ============================================================
# Imports
# ============================================================

from typing import Literal

from pydantic import BaseModel, ConfigDict


# ============================================================
# Classes
# ============================================================


#: `write_todos`' own vocabulary for one item of the plan - deepagents', not a column's.
AgentTodoStatus = Literal["pending", "in_progress", "completed"]


class AgentTodo(BaseModel):
    """One item of a run's plan, as the agent's `write_todos` last wrote it.

    Validated here and stored as a plain object: the plan is deepagents' shape,
    not a row of ours, so `agent_run.todos` carries `{content, status}` dicts.
    """

    model_config = ConfigDict(extra="forbid")

    content: str
    status: AgentTodoStatus
