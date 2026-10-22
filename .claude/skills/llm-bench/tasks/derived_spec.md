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

## Deliverables

신규 넷과 수정 넷, 합쳐 여덟이다(계획 — 레퍼런스 풀이로 확정한다).

| 파일 | 신규/수정 |
|---|---|
| `backend/app/models/library/title_shortage.py` | 신규 |
| `backend/app/services/library/title_shortage.py` | 신규 — `rebuild_title_shortage` |
| `backend/alembic/versions/15_add_library_title_shortage_derived_table.py` | 신규 |
| `backend/tests/services/library/test_title_shortage.py` | 신규 |
| `backend/app/batch/derive_library_tables.py` | 수정 — import + `Derivation` 등록 |
| `backend/alembic/env.py` | 수정 — 모델 등록(마이그레이션) |
| `backend/tests/conftest.py` | 수정 — 모델 등록(테스트 DB) |
| `backend/tests/batch/test_derive_library_tables.py` | 수정 — 픽스처 행과 합계 |

파생 테이블이라도 화면·API 에 나가지 않으면 스키마 파일이 없다 — 이 표는 아직 `schemas/library/` 에
나타나지 않는다.

## Out of scope

- 라우터·스키마·에이전트 엔티티·프론트엔드 없음. 이 테이블은 아직 화면에 나오지 않는다.
- 새 원장·새 피드·새 잡 없음. 읽는 원장 셋은 이미 있고 이미 자기 잡이 채운다.
- 외부 API 호출 없음.
