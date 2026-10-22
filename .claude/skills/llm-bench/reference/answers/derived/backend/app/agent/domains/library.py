# ============================================================
# Imports
# ============================================================

from __future__ import annotations

from typing import Any

from app.agent.domain import Domain, Fact
from app.agent.tools.library import TOOLS
from app.engine.glossary import VALUE_LABELS
from app.schemas.library.query import EDGES, ENTITIES
from app.schemas.library_portal import SOURCE_TIMEZONE


# ============================================================
# Constants
# ============================================================

#: The closed vocabularies whose screen words claim a condition in a sentence:
#: `영어` claims a read narrowed by `language_code=eng` (or a ranking that holds
#: it as a group), so "영어 책 12권" over an unnarrowed read is refused.
_CLAIMED_FIELDS = ("language_code",)


def _claimed() -> dict[str, tuple[tuple[str, Any], ...]]:
    """Each claiming word, spaces out, with every condition whose screen word it is."""
    claimed: dict[str, list[tuple[str, Any]]] = {}
    for field in _CLAIMED_FIELDS:
        for code, label in VALUE_LABELS[field].items():
            claimed.setdefault("".join(label.split()), []).append((field, code))
    return {word: tuple(conditions) for word, conditions in sorted(claimed.items())}


#: The library the agent serves (rule://backend-agent, The Domain): three query
#: entities - the catalogue's titles, the branches' holdings, and the titles
#: asked for and held nowhere - the first two joined by one edge, the ten tools
#: over them, and the words a sentence claims by.
LIBRARY = Domain(
    name="library",
    entities=ENTITIES,
    edges=EDGES,
    tools=TOOLS,
    source_timezone=SOURCE_TIMEZONE,
    collector_description=(
        "도서관 데이터 수집 담당. 조회할 대상(서명·저자·지점), 기간, 필요한 집계(group_by)를 "
        "구체적으로 지시하면 툴로 조회한다. 답은 수집 담당이 받은 조회 응답들(results)과 "
        "메모(note)다."
    ),
    query_examples=(
        "예: '대출이 많은 영어 책' → "
        '{"entity":"title","where":["language_code=eng"],"sort":"latest_loan_count",'
        '"order":"desc"} '
        "(주제 분류 조건을 덧붙이지 않는다 - 말하지 않은 분류로 거르면 답이 줄어든다). "
        "'주제 분류별 서지 수' → "
        '{"entity":"title","where":[...],"group_by":"subject_code"}. '
        "'지점별 대출 가능 사본 수' → "
        '{"entity":"holding","group_by":"branch_name","measure":"available_count"} '
        "(사본 수는 holding 에서 센다 - 서지의 행 수는 사본 수가 아니다). "
        "'찾는 사람은 있는데 어느 지점에도 없는 책' → "
        '{"entity":"title_shortage","sort":"reservation_count","order":"desc"} '
        "(최근 달은 포털이 마지막으로 공표한 달 하나다 - 판마다의 최근 달이 아니다)."
    ),
    where_example='["title~역사", "available_count>=1", "language_code=kor"]',
    related_example=(
        "서지의 소장 지점. 예: 서지의 소장 지점 → "
        '{"entity":"title","id":"<행의 id>","edge":"holdings"}'
    ),
    partial_hint="질문이 말하는 분류는 주제 분류로, 그 밖에 서명·저자·발행연도 등",
    claimed=_claimed(),
    measures={
        "대출 건수": ("latest_loan_count", "최근 달 대출 수"),
        "예약 건수": ("latest_reservation_count", "최근 달 예약 수"),
    },
    measure_remedy="title 을 읽어 그 값을 바인딩하거나, 문장에서 뺀다",
    facts=(
        Fact(
            words=("소장 지점", "지점에 있", "비치되어"),
            argument="branch_name",
            field="branch_name",
            tool_part="holding",
            remedy=(
                "지점의 소장을 말했지만 어느 결과도 지점별 소장을 담지 않았다 - holding 을 "
                "읽거나 서지의 holdings 엣지를 읽어 바인딩하거나, 문장에서 뺀다"
            ),
        ),
    ),
    # A title no month counted has no latest counts: unmeasured, not 0.
    measured_entities=frozenset({"title"}),
    rank_records={"isbn": "title"},
)
