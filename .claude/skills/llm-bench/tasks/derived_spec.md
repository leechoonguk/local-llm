# Requirement — 미연결 바코드 파생 테이블 (`food_barcode_orphan`)

이 저장소에서 **원장(ledger)** 은 외부 피드를 그대로 받아 적는 테이블이고, **파생(derived)** 은
그 원장들의 함수인 테이블이다. 파생은 자기 피드를 갖지 않고 `derive_food_tables` 잡이 원장들이
잠든 뒤 통째로 다시 만든다. 이 요구는 파생 테이블 하나를 더한다.

## 무엇을 계산하는가 (fixed — do not invent)

`food_ledger_barcode` 의 행 중 **품목제조보고번호가 `food_ledger_item_report` 어디에도 없는 것**만
모은다. 바코드는 붙었는데 품목보고를 찾을 수 없는 제품 — 운영자가 포털 쪽 누락을 확인할 때 보는
목록이다.

- 대상: `food_ledger_barcode` 전량
- 조건: 그 행의 품목제조보고번호가 `food_ledger_item_report` 의 같은 번호와 **매칭되지 않음**
- 번호가 비어 있는(NULL/빈 문자열) 바코드 행은 **제외한다** — 매칭 실패가 아니라 미기재다.
  그 구분을 서비스 docstring 에 한 줄로 남긴다.

## 테이블 (fixed)

- 테이블명: `food_barcode_orphan`
- 담는 것: 바코드 번호, 품목제조보고번호, 제품명, 업체명, 그리고 원장이 그 행에 대해 갖고 있는
  마지막 갱신 시각.
- 자연키: 바코드 번호. 같은 번호가 두 행이 될 수 없다.
- 열 타입·길이는 **원장의 같은 열을 그대로 따른다**. 파생이 원장보다 좁으면 다시 만들다 잘린다.

## 규약 (the harness enforces these — read the rules it names)

- `.omp/skills/ledger/SKILL.md` 의 파생 절과 `.omp/rules/backend-ledger.md` 를 읽고 따른다.
  파생은 `Derivation` 으로 `derive_food_tables` 에 등록되고, 서비스의 `rebuild_*` 메서드가
  그 자리를 잡는다.
- 다시 만들기는 **엎어치기**다: 전량 삭제 후 한 번에 다시 넣는다. 부분 갱신·upsert 가 아니다.
  형제 `FoodProductClassificationService.rebuild_product_classification` 가 그 모양이다.
- `created_by`/`updated_by` 에는 잡이 넘기는 `synced_by` 를 쓴다.
- 파생은 원장을 **읽기만** 한다. 원장 테이블에 쓰지 않는다.
- 이 파생이 읽는 원장을 채우는 잡은 `DEPENDENCIES` 에 이미 있어야 한다 — 없으면 더한다.
  파생은 원장들의 밤이 끝난 뒤에 돈다.
- backend `make verify` 는 커버리지 100% 를 요구한다.

## Deliverables

신규 넷과 수정 셋, 합쳐 일곱이다.

| 파일 | 신규/수정 |
|---|---|
| `backend/app/models/food/barcode_orphan.py` | 신규 |
| `backend/app/schemas/food/barcode_orphan.py` | 신규 |
| `backend/app/services/food/barcode_orphan.py` | 신규 — `rebuild_barcode_orphan` |
| `backend/alembic/versions/<n>_add_food_barcode_orphan_table.py` | 신규 |
| `backend/app/batch/derive_food_tables.py` | 수정 — `Derivation` 등록(+필요 시 `DEPENDENCIES`) |
| `backend/tests/services/food/test_barcode_orphan.py` | 신규 |
| `backend/tests/batch/test_derive_food_tables.py` | 수정 — 파생 하나가 늘어난 사실 |

## Out of scope

- 라우터·스키마 노출·프론트엔드 없음. 이 테이블은 아직 화면에 나오지 않는다.
- 새 원장·새 피드 없음. 읽는 원장 둘은 이미 있다.
- 외부 API 호출 없음.
