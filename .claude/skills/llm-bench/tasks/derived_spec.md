# Requirement — 바코드 중복 등록 파생 테이블 (`food_barcode_conflict`)

이 저장소에서 **원장(ledger)** 은 외부 피드를 그대로 받아 적는 테이블이고, **파생(derived)** 은
그 원장들의 함수인 테이블이다. 파생은 자기 피드를 갖지 않고 `derive_food_tables` 잡이 원장들이
잠든 뒤 통째로 다시 만든다. 이 요구는 파생 테이블 하나를 더한다.

## 무엇을 계산하는가 (fixed — do not invent)

`food_ledger_barcode` 한 원장의 함수다. **같은 바코드가 서로 다른 품목제조보고번호로 두 번 이상
등록된 것**만 모은다 — 바코드 하나가 두 제품을 가리키는 상태이고, 그 바코드를 키로 제품을 찾는
모든 화면이 틀리는 지점이다.

- 대상: `food_ledger_barcode` 전량
- 조건: 같은 `barcode_no` 에 서로 다른 `item_report_no` 가 둘 이상
- 한 바코드가 한 행이다. 그 행이 담는 것: 바코드 번호, 충돌하는 품목제조보고번호의 개수,
  그리고 그 번호들을 정렬해 이어 붙인 문자열.
- 번호가 비어 있는(NULL/빈 문자열) 바코드 행은 **제외한다** — 충돌이 아니라 미기재다.
  그 구분을 서비스 docstring 에 한 줄로 남긴다.

형제 파생 `food_barcode` 는 같은 원장에서 (바코드, 번호) 쌍을 한 행씩 만든다. 실측치가 그
모델의 docstring 에 있다(2026-09-12 기준 246,195 쌍 / 229,040 바코드) — 차이가 이 표의 크기다.

## 테이블 (fixed)

- 테이블명: `food_barcode_conflict`
- 자연키: 바코드 번호. 같은 번호가 두 행이 될 수 없다.
- 열 타입·길이는 **원장의 같은 열을 그대로 따른다**. 파생이 원장보다 좁으면 다시 만들다 잘린다.

## 규약 (the harness enforces these — read the rules it names)

- `.omp/skills/ledger/SKILL.md` 의 파생 절과 `.omp/rules/backend-ledger.md` 를 읽고 따른다.
  파생은 `Derivation` 으로 `derive_food_tables` 에 등록되고, 서비스의 `rebuild_*` 메서드가
  그 자리를 잡는다.
- 다시 만들기는 **엎어치기**다: `LedgerStage` 로 스테이징한 뒤 한 트랜잭션에 갈아친다.
  형제 `FoodBarcodeService.rebuild_barcode` 가 그 모양이고, 원장을 페이지로 읽는 것도 거기 있다.
- 파생은 **다른 파생 테이블을 읽지 않는다** — 그러면 `DERIVATIONS` 의 순서에 의존하게 된다.
  읽을 것은 원장뿐이다.
- `created_by`/`updated_by` 에는 잡이 넘기는 `synced_by` 를 쓴다.
- 이 파생이 읽는 원장을 채우는 잡은 `DEPENDENCIES` 에 이미 있다 — 확인만 한다.
- 새 모델은 **두 곳에 등록돼야 한다**: `backend/alembic/env.py`(마이그레이션이 보는 메타데이터)와
  `backend/tests/conftest.py`(테스트 DB 의 `create_all`). `app/models/__init__.py` 는 아니다 —
  거기에는 food 모델이 없다. 하나를 빠뜨리면 게이트가 그 문장 그대로 알려 준다.
- `LedgerStage` 는 엔진에 묶인 세션을 거부한다(스테이지가 TEMP 테이블이다) — 서비스 테스트는
  `pinned` 픽스처로 연결을 고정한 세션을 쓴다(형제 테스트가 그렇다).
- backend `make verify` 는 커버리지 100% 를 요구한다.

## Deliverables

신규 넷과 수정 셋, 합쳐 일곱이다(2026-09-24 레퍼런스 실행으로 실측).

| 파일 | 신규/수정 |
|---|---|
| `backend/app/models/food/barcode_conflict.py` | 신규 |
| `backend/app/services/food/barcode_conflict.py` | 신규 — `rebuild_barcode_conflict` |
| `backend/alembic/versions/<n>_add_food_barcode_conflict_table.py` | 신규 |
| `backend/tests/services/food/test_barcode_conflict.py` | 신규 |
| `backend/app/batch/derive_food_tables.py` | 수정 — import + `Derivation` 등록 |
| `backend/alembic/env.py` | 수정 — 모델 등록(마이그레이션) |
| `backend/tests/conftest.py` | 수정 — 모델 등록(테스트 DB) |

파생 테이블에는 스키마 파일이 없다 — 화면에 노출되지 않는 표는 `schemas/food/` 에 나타나지 않는다
(형제 `food_barcode` 가 그렇다).

## Out of scope

- 라우터·스키마·프론트엔드 없음. 이 테이블은 아직 화면에 나오지 않는다.
- 새 원장·새 피드 없음. 읽는 원장은 하나이고 이미 있다.
- 외부 API 호출 없음.
