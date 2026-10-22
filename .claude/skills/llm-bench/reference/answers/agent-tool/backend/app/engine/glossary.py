# ============================================================
# Imports
# ============================================================

from __future__ import annotations

from typing import Any, Literal


# ============================================================
# Constants
# ============================================================

# The meaning of every field name the API and the non-ledger tables use - one name,
# one meaning. A field is named once: the column, the response field, the query
# parameter and the screen's TypeScript type carry the same name, declared here with
# what it means. Two readers depend on it:
#
# - `describe_openapi` writes each label, note and value format into the OpenAPI
#   schema, so a client - an agent choosing a tool argument above all - reads what a
#   field means instead of guessing from its spelling;
# - a reviewer, who finds the meaning of a name in one place.
#
# A one-word name (`name`, `status`, `code`) is the row's own property and its label
# is generic; a compound name (`branch_code`) is a concept shared across tables.
# The ledger tables (`<domain>_ledger_*`) keep the portal's wire names and are not here.

#: The only two answers a `_yn` field holds - the `IN ('Y', 'N')` check of every flag
#: column, spelled once so a schema imports it instead of restating it and a reader
#: switches on it. An unanswered flag is `None`, never a third letter.
YesNo = Literal["Y", "N"]

#: The value format a name promises by its ending - written into the description so a
#: caller knows `20260914` is a date without reading the data.
SUFFIX_FORMATS: tuple[tuple[str, str], ...] = (
    ("_yn", "Y 또는 N, 모르거나 해당 없으면 null"),
    ("_date", "YYYYMMDD"),
    ("_date_from", "YYYYMMDD, 이 날짜부터"),
    ("_date_to", "YYYYMMDD, 이 날짜까지"),
    ("_year", "YYYY"),
    ("_at", "ISO 8601 시각"),
    ("_ms", "밀리초"),
    ("_kg", "킬로그램"),
    ("_count", "건수"),
)

#: What each name means, in the words a screen would print.
LABELS: dict[str, str] = {
    "accepts": "받는 툴 결과 모델",
    "access_token": "액세스 토큰",
    "active": "채팅이 쓰는 모델 여부",
    "activity": "대화 진행 상황",
    "agent_conversation_id": "대화 ID",
    "agent_prompt_id": "에이전트 프롬프트 ID",
    "agent_run_id": "에이전트 실행 ID",
    "aggregate": "집계 방식 - sum 합, avg 평균, min 최소, max 최대",
    "alias": "이명",
    "api_token": "API 토큰",
    "api_token_set": "API 토큰 설정 여부",
    "arguments": "툴 인자",
    "attempts": "시도 횟수",
    "author": "저자",
    "available_branch_count": "대출 가능 사본이 있는 지점 수",
    "available_count": "대출 가능 사본 수",
    "base_url": "기준 URL",
    "body": "알림 본문",
    "bootstrap_path": "세션 준비 경로",
    "branch_code": "지점 코드",
    "branch_count": "소장 지점 수",
    "branch_name": "지점명",
    "call_number": "청구기호",
    "candidates": "후보 값",
    "canonical_payload": "정규화된 응답",
    "code": "코드",
    "completion_token_count": "응답 토큰 수",
    "component_id": "컴포넌트 ID",
    "connect_timeout_ms": "연결 제한시간(ms)",
    "contains": "포함 문자열 - 이 글자가 들어간 값만 (선택지 검색)",
    "content": "내용",
    "conversation": "대화",
    "conversation_id": "대화 ID",
    "conversation_key": "대화 키 (채팅 주소의 ?c=, 클라이언트가 만든 대화 ID)",
    "copy_count": "사본 수",
    "created_at": "등록일시",
    "created_by": "등록자",
    "cron": "CRON",
    "description": "설명",
    "direction": "방향",
    "display_name": "표시명",
    "duration_ms": "소요 시간(ms)",
    "elements": "json-render 스펙 요소",
    "email": "이메일",
    "enabled": "사용 여부",
    "entity": "엔티티",
    "error_code": "오류 코드",
    "error_detail": "오류 상세",
    "event": (
        "규칙이 듣는 이벤트 - batch_run_failed 배치 실행 실패, batch_run_interrupted 배치 실행 중단"
    ),
    "expected_values": "허용 값",
    "expires_at": "만료 시각",
    "fields": "필드",
    "finished_at": "종료 시각",
    "format": "형식",
    "group_by": "묶는 기준",
    "hashed_password": "비밀번호 해시",
    "holdings": "소장 지점",
    "id": "ID",
    "idempotent": "멱등",
    "inputs": "입력값",
    "integration_call_id": "외부 호출 ID",
    "isbn": "ISBN-13",
    "key": "키",
    "kind": "종류",
    "label": "이름",
    "language_code": "본문 언어 코드 (ISO 639-2)",
    "latest_loan_count": "최근 달 대출 수",
    "latest_period": "최근 집계 월",
    "latest_reservation_count": "최근 달 예약 수",
    "level": "레벨",
    "library_holding_id": "소장 ID",
    "library_title_id": "서지 ID",
    "limit": "한 페이지 행 수",
    "llm_id": "LLM ID",
    "loan_count": "대출 수",
    "location": "위치",
    "locator_kind": "위치 지정 방식",
    "match_mode": "헤더 검사",
    "max_output_tokens": "최대 출력 토큰 수",
    "max_retries": "재시도 횟수",
    "measure": "집계할 숫자 열",
    "message": "메시지",
    "messages": "메시지 목록",
    "metadata": "호출 메타데이터",
    "method": "회수 방법",
    "min_interval_ms": "최소 호출 간격(ms)",
    "model": "모델 ID",
    "name": "이름",
    "note": "비고",
    "ok": "처리 여부",
    "op": "패치 연산",
    "operation_code": "오퍼레이션 코드",
    "operations": "오퍼레이션",
    "order": "정렬 방향 - asc 오름차순, desc 내림차순",
    "ordinal": "표시순서",
    "outcome": "결과",
    "page_size": "페이지 크기",
    "password": "비밀번호",
    "path": "분류 경로",
    "path_template": "경로",
    "period": "집계 월",
    "phase": "챗 턴 단계",
    "position": "순서",
    "prompt_token_count": "프롬프트 토큰 수",
    "props": "컴포넌트 props",
    "props_schema": "props JSON Schema",
    "provider": "LLM 제공자 형식",
    "provider_code": "공급자 코드",
    "published_year": "발행연도",
    "publisher": "출판사",
    "purpose": "용도",
    "query": "검색 낱말",
    "question": "요청 내용",
    "quota_codes": "한도 코드",
    "range_end": "구간 끝",
    "range_start": "구간 시작",
    "read": "읽음 여부 - true 읽음, false 안 읽음",
    "read_timeout_ms": "읽기 제한시간(ms)",
    "reason": "사유",
    "reasoning_effort": "추론 강도",
    "received": "수신 건수",
    "record_key": "기록 키",
    "report_running": "보고서 작성 중 여부",
    "report_spec": "보고서 화면",
    "request_body": "요청 본문",
    "request_headers": "요청 헤더",
    "request_id": "요청 ID",
    "request_media_type": "요청 미디어 타입",
    "request_schema": "요청 스키마",
    "required": "필수",
    "reservation_count": "예약 수",
    "response_body": "응답 본문",
    "response_format": "응답 형식",
    "response_headers": "응답 헤더",
    "response_root": "응답 루트",
    "result": "결과",
    "retry_base_ms": "재시도 기본 대기(ms)",
    "retry_max_ms": "재시도 최대 대기(ms)",
    "revoked_at": "폐기 시각",
    "role": "역할 - 대화는 말한 쪽, 계정은 admin·operator·analyst",
    "roles": "받는 역할 - admin, operator, analyst",
    "root": "스펙 루트 요소 ID",
    "rotation_group": "로테이션 그룹",
    "row_count": "건수",
    "row_total": "전체 행 수 (모든 그룹의 행 수 합)",
    "rows": "표의 행",
    "rules": "규칙 본문",
    "run": "보고서 실행",
    "running": "실행 중",
    "running_question": "작성 중인 턴의 질문",
    "running_turn_key": "작성 중인 턴 키",
    "secret_name": "자격 증명 이름",
    "secrets": "자격 증명",
    "segment_key": "분할 키",
    "segment_values": "분할 값",
    "sensitive": "민감",
    "settled_at": "마지막으로 끝난 시각",
    "slots": "슬롯",
    "sort": "정렬 기준",
    "source": "출처",
    "source_updated_at": "최종수정일시",
    "spec": "json-render 스펙 템플릿",
    "started_at": "시작 시각",
    "status": "상태",
    "status_code": "HTTP 상태 코드",
    "steps": "보고서 단계",
    "stopped_by": "중지한 사용자",
    "subject": "보고서 대상 (엔티티와 조건)",
    "subject_code": "주제 분류 코드 (KDC)",
    "summary": "요약",
    "system_prompt": "시스템 프롬프트",
    "text": "텍스트",
    "thinking_mode": "사고(thinking) 모드",
    "timeout_ms": "호출 제한 시간(ms)",
    "title": "제목",
    "todos": "할 일 목록",
    "token_hash": "토큰 해시",
    "token_type": "토큰 유형",
    "tool": "툴 이름",
    "trace_id": "트레이스 ID",
    "transport": "전송 방식",
    "trigger": "실행 계기",
    "triggered_by": "실행한 사용자",
    "turn_key": "챗 턴 키",
    "types": "유형",
    "unavailable_count": "지금 대출할 수 없는 사본 수 (사본 수 - 대출 가능 사본 수)",
    "unread": "안 읽은 알림만 보기",
    "updated_at": "수정일시",
    "updated_by": "수정한 사용자",
    "url": "URL",
    "user_id": "사용자 ID",
    "username": "사용자명",
    "value": "값",
    "value_source": "값 출처",
    "value_type": "값 타입",
    "version": "버전",
    "where": "숫자·연도·연월 조건 (열<=값, 열>=값, 열<값, 열>값, 열=값)",
    "wire_path": "와이어 경로",
    "written": "기록 건수",
    "years": "연도별",
}

#: The sentence a label alone does not say - the join a key makes, the vocabulary a kind holds.
NOTES: dict[str, str] = {
    "note": (
        "실행이나 실행 단위가 결과와 별도로 남긴 말 - 건너뛴 실행이 선 이유, 실패 없이 건너뛴 "
        "건(본문 미제공 등). 실패의 말은 error_detail 이고, 실패한 실행(FAILED·INTERRUPTED)과 "
        "실패한 단위에만 있다."
    ),
    "settled_at": (
        "대화의 마지막 턴이 저장된 시각과 그 대화가 맡긴 보고서들이 끝난 시각 중 가장 늦은 "
        "것. 화면은 마지막으로 본 값과 비교해 새로 끝난 답을 표시한다."
    ),
    "turn_key": (
        "서버가 실행 중인 챗 턴 하나를 가리키는 키 - 테이블 행이 아니라 프로세스 메모리의 "
        "턴이다. GET /<domain>/chat/turns/{turn_key} 로 이어받고 DELETE 로 중지한다."
    ),
}

#: Names that mean a declared one and may not be used for it - each was a second name
#: for the same value somewhere in this tree before the naming standard.
SYNONYMS: dict[str, tuple[str, ...]] = {}

#: The words a closed vocabulary's codes read as - the ones the screens print
#: (`frontend/src/locales`), so a downloaded file says `영어` where the row holds
#: `eng`. Measured: the first files carried the raw codes beside a screen that
#: showed the words.
VALUE_LABELS: dict[str, dict[str, str]] = {
    "aggregate": {"sum": "합계", "avg": "평균", "min": "최소", "max": "최대"},
    "language_code": {"kor": "한국어", "eng": "영어", "jpn": "일본어", "chi": "중국어"},
}

#: A `_yn` column's two values, whichever column it is.
YES_NO_LABELS: dict[str, str] = {"Y": "예", "N": "아니오"}


# ============================================================
# Functions
# ============================================================


def describe_openapi(schema: dict[str, Any]) -> dict[str, Any]:
    """Fill every schema property and parameter the glossary knows with its meaning.

    A description the code wrote by hand is kept: this fills what is missing and
    never overwrites. Walks the component schemas' properties and every path
    operation's parameters - the two places a field name reaches a client.
    """
    for component in schema.get("components", {}).get("schemas", {}).values():
        for name, prop in component.get("properties", {}).items():
            _fill(prop, name)
    for operations in schema.get("paths", {}).values():
        for operation in operations.values():
            for parameter in operation.get("parameters", []):
                _fill(parameter, parameter["name"])
    return schema


def _fill(target: dict[str, Any], name: str) -> None:
    """Write the description of one name into a property or parameter that has none."""
    text = describe_name(name)
    if text is not None and "description" not in target:
        target["description"] = text


def describe_name(name: str) -> str | None:
    """Label, note and value format of one declared name; None for a name not declared.

    The one wording of a name: the OpenAPI schema and the agent's tool schemas
    both read it, so a caller and the model are told the same thing.
    """
    label = LABELS.get(name)
    if label is None:
        return None
    parts = [label]
    note = NOTES.get(name)
    if note is not None:
        parts.append(note)
    suffix = max(
        (suffix for suffix, _ in SUFFIX_FORMATS if name.endswith(suffix)), key=len, default=None
    )
    if suffix is not None:
        parts.append(dict(SUFFIX_FORMATS)[suffix])
    return " - ".join(parts)
