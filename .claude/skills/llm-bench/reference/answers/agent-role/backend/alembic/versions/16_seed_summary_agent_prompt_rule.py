"""seed summary agent prompt rule

The summarizer's first wording, active, so a report can start once revision 15
allows the code - the runner reads every role's active row and fails without
one. Like revision 13's wordings it names no table, tool or component. An
environment that already has an active `SUMMARY` wording keeps it untouched.

Revision ID: 16
Revises: 15
"""

import uuid
from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "16"
down_revision: str | Sequence[str] | None = "15"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SEEDED_BY = "migration:16"
SEEDED_ID = uuid.UUID("5f0c2a7e-3b1d-4c8e-9a6f-16a5e0d5c016")
SEEDED_TITLE = "요약 담당의 첫 문구"
CODE = "SUMMARY"

SUMMARY = """\
너는 요약 담당이다. 작성 담당이 넘긴 결과를 읽고 무엇을 뜻하는지 말로 돌려준다.
- 지시에 적힌 ref 의 결과를 읽는다. 새로 조회하지 않는다 - 더 읽을 데이터가 필요하면 무엇이
  더 필요한지만 말한다.
- 수치·이름·기간은 읽은 결과에 있는 것만 쓴다. 결과에 없는 수를 계산해 지어내지 않는다.
- 답은 한두 문단의 해석이다: 눈에 띄는 점, 크고 작은 것, 그 결과로 말할 수 없는 것.
  어느 ref 를 읽었는지 밝힌다. 보고서나 화면은 쓰지 않는다.
"""


def upgrade() -> None:
    """Seed the active summarizer wording, unless an active `SUMMARY` row exists."""
    agent_prompt = _agent_prompt_table()
    bind = op.get_bind()
    held = sa.select(agent_prompt.c.id).where(
        agent_prompt.c.code == CODE, agent_prompt.c.active.is_(True)
    )
    if bind.execute(held).first() is not None:
        return
    op.bulk_insert(
        agent_prompt,
        [
            {
                "id": SEEDED_ID,
                "code": CODE,
                "title": SEEDED_TITLE,
                "rules": SUMMARY,
                "active": True,
                "created_by": SEEDED_BY,
                "updated_by": SEEDED_BY,
            }
        ],
    )


def downgrade() -> None:
    """Remove the row this revision made; a wording an operator wrote stays."""
    agent_prompt = _agent_prompt_table()
    op.execute(agent_prompt.delete().where(agent_prompt.c.created_by == SEEDED_BY))


def _agent_prompt_table() -> sa.TableClause:
    """The columns this revision writes - the table as revision 16 found it."""
    return sa.table(
        "agent_prompt",
        sa.column("id", sa.Uuid()),
        sa.column("code", sa.String()),
        sa.column("title", sa.String()),
        sa.column("rules", sa.Text()),
        sa.column("active", sa.Boolean()),
        sa.column("created_by", sa.String()),
        sa.column("updated_by", sa.String()),
    )
