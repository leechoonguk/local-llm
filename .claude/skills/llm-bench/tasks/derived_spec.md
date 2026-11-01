# Requirement — 소장 공백 파생 테이블 (`library_title_shortage`)

이 저장소에서 **원장(ledger)** 은 외부 피드를 그대로 받아 적는 테이블이고, **파생(derived)** 은
그 원장들의 함수인 테이블이다. 파생은 자기 피드를 갖지 않고 `derive_library_tables` 잡이 원장
동기화가 끝난 뒤 통째로 다시 만든다. 이 요구는 파생 테이블 하나를 더한다.

## 무엇을 계산하는가 (fixed — do not invent)

세 원장(`library_ledger_title`, `library_ledger_holding`, `library_ledger_loan_stat`)의 함수다.
**연합이 목록에 올렸고, 가장 최근 달에 찾는 사람이 있었는데, 어느 지점도 사본을 갖고 있지 않은 판**만
모은다 — 구입·이관을 검토할 목록이다.

- **기준 월**: 대출 원장 전체에서 가장 큰 `period` 하나(포털이 마지막으로 공표한 달).
  판마다의 최근 달이 아니다 — 판 A 의 최근 달이 2년 전이면 A 는 지금 찾는 사람이 없다.
- 대상: 서지 원장의 판(ISBN) 전량. 서지 원장에 없는 ISBN 의 소장·통계는 아무 행에도 닿지 않는다
  (형제 `library_title` 과 같은 규칙 — 설명할 판이 없는 숫자다).
- **수요**: 그 판의 기준 월 대출 원장 행에서 `loan_count + reservation_count > 0`. 기준 월 행이 없는 판은
  수요가 없다.
- **소장 0**: 그 판의 소장 원장 행들의 `copy_count` 합이 0 — 행이 하나도 없거나, 있어도 사본 수가
  0/NULL 뿐인 경우.
- **제외**: 사본은 있는데 전부 대출 중인 판(`copy_count` 합 > 0, `available_count` 합 = 0). 그것은
  공백이 아니라 대기다. 이 구분을 서비스 docstring 에 한 줄로 남긴다.
- 원장의 NULL 수치는 0 으로 읽는다(형제 서비스의 `_count` 가 그렇다).
- 대출 원장이 비어 기준 월이 없으면 표도 빈다 — 정상이다(`floor=None`).

한 판이 한 행이다. 그 행이 담는 것: ISBN, 서명·저자(서지 원장에서), 기준 월, 그 달의 대출 수와 예약 수.

## 테이블 (fixed)

- 테이블명: `library_title_shortage` — 모델 `backend/app/models/library/title_shortage.py`,
  클래스 `LibraryTitleShortage`
- 서비스: `backend/app/services/library/title_shortage.py`, `LibraryTitleShortageService.rebuild_title_shortage`
- 자연키: ISBN 하나. `NATURAL_KEY = ("isbn",)` 를 모델에 둔다(파생은 derive 잡 말고는 아무도 쓰지 않는다).
- 열: `isbn`, `title`, `author`, `period`, `loan_count`, `reservation_count`.
  타입·길이는 **원장의 같은 열을 그대로 따른다**(파생이 원장보다 좁으면 다시 만들다 잘린다).
  수치 두 열은 NOT NULL, 기본 0(NULL 을 0 으로 읽은 뒤의 값이다).

  | 열 | SQLAlchemy 타입 | 출처(원장의 같은 열) |
  |---|---|---|
  | `isbn` | `String(CODE_LENGTH)`, NOT NULL, `unique=True`, `index=True` (`CODE_LENGTH = 32`) | `library_ledger_title.isbn` |
  | `title` | `Text`, nullable | `library_ledger_title.title` |
  | `author` | `Text`, nullable | `library_ledger_title.author` |
  | `period` | `String(PERIOD_LENGTH)`, NOT NULL (`PERIOD_LENGTH = 8`) | `library_ledger_loan_stat.period` |
  | `loan_count` | `Integer`, NOT NULL, `default=0`, `server_default="0"` | `library_ledger_loan_stat.loan_count`(원장은 nullable, 파생은 아니다) |
  | `reservation_count` | `Integer`, NOT NULL, `default=0`, `server_default="0"` | `library_ledger_loan_stat.reservation_count`(같음) |

  테스트는 `LibraryTitleShortage(isbn="2", author="한서윤", period="202609")` 처럼 수치 열을 비워 행을 만들고
  `loan_count == 0` 을 읽는다 — `default=0` 이 없으면 NOT NULL 에서 죽는다.

## 규약 (the harness enforces these — read the rules it names)

- `.omp/skills/ledger/SKILL.md` 의 *Derived tables* 절과 `.omp/rules/backend-ledger.md` 를 읽고 따른다.
  파생은 `Derivation` 으로 `derive_library_tables` 의 `DERIVATIONS` 에 등록되고, 서비스의 `rebuild_*`
  메서드가 그 자리를 잡는다.
- 다시 만들기는 **엎어치기**다: `LedgerStage` 로 스테이징한 뒤 한 트랜잭션에 갈아친다. 형제
  `LibraryTitleService.rebuild_title` 이 세 원장을 `scan_table` 로 읽어 메모리에서 모으는 그 모양이다.
- 파생은 **다른 파생 테이블을 읽지 않는다** — `library_title` 에 이미 `branch_count`·`latest_period` 가
  있지만 읽으면 안 된다(그러면 `DERIVATIONS` 의 순서에 의존하게 된다; 게다가 그 열의 최근 달은 판마다의
  달이라 이 표의 기준 월과 다르다). 읽을 것은 원장뿐이다.
- 모델 docstring 은 이 파생이 무엇을 남기고 무엇을 버리는지 말한다. 형제 모델처럼 측정치와 날짜를
  적는다 — 개발 DB 의 가공 포털 원장은 동기화가 돌기 전엔 비어 있으니 0 행이면 0 행이라고 적는다.
- `created_by`/`updated_by` 에는 잡이 넘기는 `synced_by` 를 쓴다.
- 새 모델은 **두 곳에 등록돼야 한다**: `backend/alembic/env.py`(마이그레이션이 보는 메타데이터)와
  `backend/tests/conftest.py`(테스트 DB 의 `create_all`). `app/models/__init__.py` 는 아니다 —
  거기에는 library 모델이 없다.
- 마이그레이션은 `make migrate-gen m="add library title shortage derived table"` 로 만든다
  (리비전 하나에 표 하나).
- `LedgerStage` 는 엔진에 묶인 세션을 거부한다(스테이지가 TEMP 테이블이다) — 서비스 테스트는
  `pinned` 픽스처(`backend/tests/services/conftest.py`)로 연결을 고정한 세션을 쓴다.
- 잡 테스트(`backend/tests/batch/test_derive_library_tables.py`)는 모든 파생의 행 수를 센다 — 그
  픽스처에 이 표의 행이 하나 생기게 원장 행을 더하고 합계를 고친다.
- backend 커버리지는 100% 여야 한다.

## 조회 엔티티 (fixed — 하네스가 요구한다)

`.omp/rules/backend-agent.md` 의 *Tool Contract* 는 **도메인이 선언한 파생 테이블은 모두 조회 엔티티**라고
정한다 — `backend/tests/engine/test_query.py` 가 원장이 아닌 `library_*` 표 전부와 `ENTITIES` 를 대조한다.
화면은 없어도 챗 에이전트는 이 표를 읽을 수 있어야 한다. 형제는 **`holding` 의 엔티티 층**이다.

- 이름 `title_shortage` — 에이전트 API 의 경로 조각은 `title-shortage` 이 된다(`_` → `-`).
  선언은 `backend/app/schemas/library/title_shortage.py` 의 `ENTITY`, 등재는
  `backend/app/schemas/library/query.py` 의 `ENTITIES` 끝.
- 조건: `isbn` 은 통째로 맞추고 값은 서지 엔티티의 것(`"library_title.isbn"`), `period` 는 표 자신의 값에서
  고르는 선택(`FACETS`). 묶음(`groups`): `period`, `author`. 키 `("isbn",)`, 기본 순서 ISBN 오름차순.
- 스키마 넷: `LibraryTitleShortageReadResponse`, `LibraryTitleShortageQueryFilter`,
  `LibraryTitleShortageRankFilter`, `LibraryTitleShortageFacets`(`period` 하나) — 형제 `schemas/library/holding.py`
  와 같은 모양. 리포지토리 `backend/app/repositories/library/title_shortage.py` 는 읽기만 한다.
- 서비스에 엔티티의 네 읽기(`list_title_shortages`, `count_title_shortages`, `list_title_shortage_groups`,
  `count_title_shortage_groups`)와 패싯 읽기(`list_title_shortage_facets` → `LibraryTitleShortageFacets`)를 더한다.
  시그니처는 형제 `LibraryHoldingService` 의 같은 자리 메서드(`list_holdings`·`count_holdings`·`list_holding_groups`·
  `count_holding_groups`·`list_holding_facets`)와 같다. `rebuild_title_shortage(synced_by: str) -> int` 는 쓴 행 수를 돌려준다.
  **다섯은 전부 공개 메서드다**(테스트가 서비스 인스턴스에서 이 이름으로 직접 부른다) — 이름 그대로, 밑줄 접두 없이,
  별칭·사본(`*_query_facets`, `*_rows` 류) 없이. 라우터·툴·`ENTITY_READS` 가 부르는 것도 이 다섯이다 — 공개 이름이
  "자기 클래스만 부른다"거나 "아무도 안 부른다"고 나오면 호출자를 이 이름에 배선하는 것이 답이고 이름을 바꾸는 것이 아니다.
  형제 `title.py` 에는 패싯 메서드가 둘(`list_title_facets`·`list_title_query_facets`) 있지만 그건 서지의 사정이다 — 이 표의
  형제는 `holding.py`(패싯 하나)다.

  | `LibraryTitleShortageService(session)` 메서드 | 시그니처(형제 `holding.py` 와 같은 자리) |
  |---|---|
  | `list_title_shortages` | `(offset: int = 0, limit: int = 100, filters: BaseModel \| None = None, sort: str \| None = None, order: str = "asc") -> Sequence[LibraryTitleShortage]` — 테스트는 `filters=` 키워드로 부른다 |
  | `count_title_shortages` | `(filters: BaseModel \| None = None) -> int` |
  | `list_title_shortage_groups` | `(offset: int, limit: int, filters: BaseModel, sort: str \| None = None, order: str = "asc") -> list[RankRow]` — 테스트는 `(0, 10, ranked, "row_count", "desc")` 로 위치 인자 다섯을 넘긴다 |
  | `count_title_shortage_groups` | `(filters: BaseModel) -> int` |
  | `list_title_shortage_facets` | `() -> LibraryTitleShortageFacets` — `facets.period == ["202609"]` 를 읽는다 |
  | `rebuild_title_shortage` | `(synced_by: str) -> int` |
- 배선: `dependencies/entity.py` 의 `ENTITY_READS["title_shortage"]`, `services/library/relation.py` 의 `QUERIES`,
  `dependencies/query.py` 의 쿼리 의존성 셋, `dependencies/services.py` 의 `LibraryTitleShortageServiceDep`.
- 라우트(`routers/agent_library.py`): `GET /agent/library/title-shortage/`, `/title-shortage/facets`,
  `/title-shortage/rank`. 툴(`agent/tools/library.py`) 셋: `library_search_title_shortages`(search),
  `library_rank_title_shortages`(rank), `library_list_title_shortage_facets`(lookup) — `period` 의 `ValueSource` 는
  패싯 툴, `isbn` 은 이미 있는 `ISBN`.
- 도메인 선언(`agent/domains/library.py`)의 엔티티·툴 수 주석과 예시 하나, `api/agent_library.http` 의 세 블록,
  프런트 타입 미러(`frontend/src/types/library.ts` 의 `LibraryTitleShortage` — `check-frontend-types`).
- 엔티티 목록을 열거하는 기존 테스트 둘(`tests/agent/reads/test_entity.py`, `tests/services/library/test_relation.py`)
  과 API 테스트(`tests/api/test_agent_library.py`)를 고친다. 하네스(`app/agent/reads/`, `app/agent/harness/`)는
  고치지 않는다.

## Deliverables

신규 여섯과 수정 열일곱, 합쳐 스물셋이다(2026-10-23 레퍼런스 풀이로 확정).

| 파일 | 신규/수정 |
|---|---|
| `backend/app/models/library/title_shortage.py` | 신규 |
| `backend/app/services/library/title_shortage.py` | 신규 — `rebuild_title_shortage` + 엔티티 읽기 |
| `backend/app/schemas/library/title_shortage.py` | 신규 — `ENTITY` + 네 클래스 |
| `backend/app/repositories/library/title_shortage.py` | 신규 — 읽기 |
| `backend/alembic/versions/15_add_library_title_shortage_derived_table.py` | 신규 |
| `backend/tests/services/library/test_title_shortage.py` | 신규 |
| `backend/app/batch/derive_library_tables.py` | 수정 — import + `Derivation` 등록 |
| `backend/alembic/env.py` | 수정 — 모델 등록(마이그레이션) |
| `backend/tests/conftest.py` | 수정 — 모델 등록(테스트 DB) |
| `backend/tests/batch/test_derive_library_tables.py` | 수정 — 픽스처 행과 합계 |
| `backend/app/schemas/library/query.py` | 수정 — `ENTITIES` |
| `backend/app/dependencies/entity.py` | 수정 — `ENTITY_READS` |
| `backend/app/dependencies/query.py`, `backend/app/dependencies/services.py` | 수정 |
| `backend/app/services/library/relation.py` | 수정 — `QUERIES` |
| `backend/app/routers/agent_library.py` | 수정 — 세 라우트 |
| `backend/app/agent/tools/library.py` | 수정 — 세 툴 |
| `backend/app/agent/domains/library.py` | 수정 — 주석·예시 |
| `api/agent_library.http` | 수정 — 세 블록 |
| `frontend/src/types/library.ts` | 수정 — 읽기 타입 미러 |
| `backend/tests/api/test_agent_library.py` | 수정 |
| `backend/tests/agent/reads/test_entity.py`, `backend/tests/services/library/test_relation.py` | 수정 — 엔티티 열거 |

## Out of scope

- 화면(`/library/*` 라우트·페이지)·엣지 없음. 이 테이블은 아직 화면에 나오지 않는다 — 에이전트 API 의
  라우트는 브라우저 호출자를 요구하지 않는다.
- 새 원장·새 피드·새 잡 없음. 읽는 원장 셋은 이미 있고 이미 자기 잡이 채운다.
- 외부 API 호출 없음.
