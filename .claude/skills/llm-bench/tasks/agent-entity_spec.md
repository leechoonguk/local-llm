# Requirement — 월별 대출 통계를 에이전트 조회 엔티티로 (`loan_stat`)

챗 에이전트는 도서관 데이터를 **조회 엔티티**로 읽는다: 지금은 `title`(서지)과 `holding`(지점별 소장)
둘이고, 그 위에 일곱 툴이 있다. 판 하나의 **최근 한 달**은 `title` 의 열(`latest_period`,
`latest_loan_count`)로 읽히지만, "지난 1년 동안 매달 대출이 어땠나", "2026년 9월 대출이 가장 많은 판"은
읽을 수 없다 — 월별 통계 자체가 엔티티가 아니기 때문이다(`backend/app/schemas/library/query.py` 의
주석이 그렇게 말한다). 이 요구는 `loan_stat` 을 세 번째 조회 엔티티로 더한다.

## 왜 파생 테이블부터인가 (fixed — do not shortcut)

조회 엔티티는 **파생 테이블**의 조회 계약이다(`.omp/rules/backend-agent.md` *Tool Contract* 끝,
`backend/app/engine/query.py` 의 `Entity`). 원장(`library_ledger_loan_stat`)은 포털의 사본이라 라우트를
갖지 않는다(`.omp/rules/backend-ledger.md`) — 원장 위에 엔티티를 세우면 안 된다. 그래서 이 과제는
원장을 그대로 비추는 파생 테이블 `library_loan_stat` 을 먼저 세우고, 그 위에 엔티티를 선언한다.
형제는 **`library_holding` 의 모든 층**이다: 원장 하나를 비추고, 서지 원장에서 서명을 빌려 오며,
서지 원장에 없는 ISBN 은 버리고, 엔티티로 읽힌다.

## 파생 테이블 (fixed)

- 테이블명 `library_loan_stat`, 모델 `backend/app/models/library/loan_stat.py` 의 `LibraryLoanStat`,
  자연키 `NATURAL_KEY = ("isbn", "period")`.
- 열: `isbn`, `period`, `title`(서지 원장에서 빌린다), `loan_count`, `reservation_count`.
  폭은 원장의 같은 열을 따른다. 수치 두 열은 NOT NULL 기본 0 — 원장의 NULL 은 0 으로 읽는다
  (형제 `LibraryHoldingService` 의 `_count`).
- 대출 원장의 행 하나가 이 표의 행 하나다. 단, 서지 원장에 그 ISBN 이 없으면 버린다(형제와 같은 규칙).
  모델 docstring 에 남기는 것과 버리는 것을 측정치·날짜와 함께 적는다(개발 DB 원장이 비어 있으면 0 이라고).
- 서비스 `backend/app/services/library/loan_stat.py` 의 `LibraryLoanStatService`:
  `rebuild_loan_stat(synced_by) -> int`(엎어치기, `LedgerStage`, `floor=None`) 와 엔티티의 네 읽기
  (`list_loan_stats`, `count_loan_stats`, `list_loan_stat_groups`, `count_loan_stat_groups`) 와
  패싯 읽기(`list_loan_stat_facets`). 리포지토리 `backend/app/repositories/library/loan_stat.py` 는 읽기만
  한다 — 쓰기는 derive 잡의 것이다.
- `derive_library_tables` 의 `DERIVATIONS` 에 등록한다. 이 표는 엣지가 없다.
- 새 모델은 `backend/alembic/env.py` 와 `backend/tests/conftest.py` 두 곳에 등록하고,
  마이그레이션은 `make migrate-gen m="add library loan stat derived table"` 로 만든다.

## 엔티티 (fixed)

- 이름 `loan_stat` — 에이전트 API 의 경로 조각은 `loan-stat` 이 된다(`check-backend-agent` 가 엔티티 이름의
  `_` 를 `-` 로 읽는다).
- 선언은 `backend/app/schemas/library/loan_stat.py` 의 `ENTITY` 에, 등재는 `backend/app/schemas/library/query.py`
  의 `ENTITIES` 끝에. 그 파일의 "통계는 엔티티가 아니다" 주석은 이제 거짓이다 — 고친다.
- 조건: `isbn` 은 통째로 맞추고 값은 서지 엔티티의 것(`"library_title.isbn"`, 형제 holding 과 같다),
  `period` 는 표 자신의 값에서 고르는 선택(`FACETS`) — 달은 `YYYYMM` 여섯 글자다.
  두 수치는 이름 규칙대로 범위·정렬·집계가 된다.
- 묶음(`groups`): `period`, `isbn`(판 하나의 열쇠 — 랭킹이 그 판의 서지를 연다).
- 키 `("isbn", "period")`, 기본 순서 ISBN 오름차순·달 내림차순.
- 읽기 응답 `LibraryLoanStatReadResponse`, 필터 `LibraryLoanStatQueryFilter`, 랭킹 필터
  `LibraryLoanStatRankFilter`, 패싯 `LibraryLoanStatFacets` — 형제 `schemas/library/holding.py` 의 네 클래스와
  같은 모양이다. 파생 표의 스키마 가족은 `Base` + `ReadResponse` 다.

## 에이전트 API 와 툴 (the harness enforces these — read the rules it names)

- `.omp/rules/backend-agent.md` 의 *The Domain*, *Tool Contract*, *Tools Are The Agent API* 를 읽고 따른다.
- 라우트(`backend/app/routers/agent_library.py`): `GET /agent/library/loan-stat/`, `/loan-stat/facets`,
  `/loan-stat/rank` — 형제 holding 의 세 핸들러와 같은 모양이다. 엔티티의 읽기는
  `backend/app/dependencies/entity.py` 의 `ENTITY_READS["loan_stat"]` 로 찾고, 내보내기가 쓰는 컴파일된
  쿼리는 `backend/app/services/library/relation.py` 의 `QUERIES` 에 든다. 쿼리 의존성
  (`LibraryLoanStatQueryDep`·`LibraryLoanStatRankQueryDep`·`LibraryLoanStatSortQuery`)은
  `backend/app/dependencies/query.py`, 서비스 의존성 `LibraryLoanStatServiceDep` 는
  `backend/app/dependencies/services.py` 에 둔다.
- 툴(`backend/app/agent/tools/library.py`) 셋, 각각 위 라우트 하나의 뷰다:
  `library_search_loan_stats`(search), `library_rank_loan_stats`(rank), `library_list_loan_stat_facets`(lookup).
  이름은 `<domain>_<verb>_<noun>` 이다. `purpose` 는 한 문장, 툴 이름도 경로도 쓰지 않는다.
- 통째로 맞추는 조건마다 `ValueSource` 가 그 값을 어느 툴의 어느 필드가 주는지 말한다 — `period` 는
  `library_list_loan_stat_facets`, `isbn` 은 서지 검색(`ISBN`, 이미 있는 상수를 쓴다).
  `backend/tests/agent/tools/test_library.py` 의 파라미터 테스트가 **모든 툴**을 돌며 이것을 확인한다.
- 이 엔티티의 열 이름은 글로서리(`backend/app/engine/glossary.py` 의 `LABELS`)에 이미 있다(`period`,
  `loan_count`, `reservation_count`, `isbn`, `title`) — 새 이름을 만들었다면 거기에 라벨을 더해야 하고,
  그 전에 기존 이름을 쓸 수 없었는지 본다.
- 도메인 선언(`backend/app/agent/domains/library.py`)의 수집 담당 설명·예시는 이 엔티티를 안다 — 월별 대출을
  묻는 예시 하나를 더한다. 하네스(`app/agent/reads/`, `app/agent/harness/`)는 고치지 않는다: 엔티티는
  선언에서 생성된다.
- 요청 파일 `api/agent_library.http` 에 세 라우트의 블록을 더한다(목록·패싯·랭킹, 각 200).
  `.omp/rules/backend-api-http.md` 가 블록 제목의 `(...)` 근거를 요구한다.
- API 테스트 `backend/tests/api/test_agent_library.py` 는 새 엔티티의 목록·패싯·랭킹을 읽는다.
- backend 커버리지는 100% 여야 한다.

## Deliverables

신규 여섯과 수정 열넷, 합쳐 스물이다(계획 — 레퍼런스 풀이로 확정한다).

| 파일 | 신규/수정 |
|---|---|
| `backend/app/models/library/loan_stat.py` | 신규 |
| `backend/app/schemas/library/loan_stat.py` | 신규 — `ENTITY` + 네 클래스 |
| `backend/app/repositories/library/loan_stat.py` | 신규 — 읽기 |
| `backend/app/services/library/loan_stat.py` | 신규 — rebuild + 읽기 |
| `backend/alembic/versions/15_add_library_loan_stat_derived_table.py` | 신규 |
| `backend/tests/services/library/test_loan_stat.py` | 신규 |
| `backend/alembic/env.py`, `backend/tests/conftest.py` | 수정 — 모델 등록 |
| `backend/app/batch/derive_library_tables.py` | 수정 — `Derivation` |
| `backend/tests/batch/test_derive_library_tables.py` | 수정 — 잡이 쓴 행 수가 는다 |
| `backend/app/schemas/library/query.py` | 수정 — `ENTITIES` |
| `backend/app/dependencies/entity.py` | 수정 — `ENTITY_READS` |
| `backend/app/dependencies/query.py`, `backend/app/dependencies/services.py` | 수정 |
| `backend/app/services/library/relation.py` | 수정 — `QUERIES` |
| `backend/app/routers/agent_library.py` | 수정 — 세 라우트 |
| `backend/app/agent/tools/library.py` | 수정 — 세 툴과 ValueSource |
| `backend/app/agent/domains/library.py` | 수정 — 설명·예시 |
| `api/agent_library.http` | 수정 |
| `backend/tests/api/test_agent_library.py` | 수정 |

## Out of scope

- 화면(`/library/*` 라우트·프론트엔드) 없음. 에이전트 API 의 라우트는 브라우저 호출자를 요구하지 않는다.
- 엣지 없음(`title → loan_stats` 는 이 과제가 아니다).
- 원장·피드·잡의 변경 없음. 원장은 이미 있고 이미 자기 잡이 채운다.
