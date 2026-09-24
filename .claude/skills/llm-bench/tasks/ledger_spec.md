# Measured provider behaviour + ledger — 기구·용기·포장 재질 (service C900)

`skill://integration` 의 측정 단계(1~2)는 **끝났다**. 이 파일이 그 결과다.
라이브 API 를 부르지 말 것. 다시 측정하지 말 것.

이 요구는 한 사슬이다: 시드되지 않은 오퍼레이션을 시드하고, 그 피드를 원장 테이블로 받고,
그 원장을 매일 밤 다시 채우는 잡을 붙인다. `skill://integration` 이 끝나는 자리에서
`skill://ledger` 가 시작한다 — 둘 다 읽고 그 순서대로 한다.

## Provider (이미 시드돼 있다 — 새로 만들지 말 것)

- provider code: `mfds-food-safety-korea`
- secret name: `service-key` (이미 시드됨. 재사용한다. 프로바이더도 시크릿도 새로 만들지 않는다)
- base_url 은 이미 프로바이더 행에 있다

## Operation (이 과제가 시드한다)

- operation code: `search-packaging-material` — 이 오퍼레이션의 정체다. 시드 행, `api/integration.<code>.http`,
  픽스처 파일, 시드 마이그레이션 파일명이 모두 이 이름을 따른다(규약은 `.omp/rules/backend-migrations.md`).
- method: GET
- path template: `/api/{service_key}/{service_id}/{data_type}/{range_start}/{range_end}`
- `service_id` 는 리터럴 `C900`, `data_type` 은 리터럴 `json`
- `range_start` / `range_end` 는 호출자가 주는 정수(페이징 창) — 필수, 기본값 없음(RANGE 계열)
- 선택 필터는 **`변수명=값` 형태의 추가 경로 세그먼트**로 붙는다(쿼리 문자열이 아니다):
  | wire name | 뜻 | 필수 |
  |---|---|---|
  | `MATRL_CD` | 재질코드 | no |
  | `CHNG_DT` | 변경일자 (YYYYMMDD, 8자리) | no |
- 측정된 타임아웃·재시도: connect 5000ms, read 15000ms, max_retries 2, retry_base 200ms, retry_max 1000ms

## Envelope and paging (measured)

- 응답 래퍼: `{"C900": {"total_count": "<string>", "row": [ ... ]}}`
- 행은 `/C900/row`, 총계는 `/C900/total_count`
- 상태 코드는 `/C900/RESULT/CODE`. 측정값은 `INFO-000`(행 있음)과 `INFO-200`(행 없음) 둘뿐이고
  둘 다 오류가 아니다. 그 밖의 코드는 호출을 거절한다.
- 한 호출의 상한은 1000행(`ERROR-336`) — 포털 전체가 같다.

## Response row fields (문서의 항목 설명 + 실측 최대 길이)

전량(12,480행)을 걸어 잰 값이다. 첫 페이지가 아니라 전량이다.

| wire path | 항목 | 실측 최대 길이 | 비고 |
|---|---|---|---|
| `MATRL_CD` | 재질코드 | 12 | **자연키**. 전량에서 중복 없음(12,480 고유) |
| `MATRL_NM` | 재질명 | 88 | |
| `PRDLST_CD` | 품목코드 | 12 | |
| `PRDLST_NM` | 품목명 | 141 | |
| `USE_LIMIT` | 사용 제한 | 1,842 | 포털이 여러 항목을 한 문자열로 이어 붙인다 |
| `TEST_MTH` | 시험방법 | 2,310 | 위와 같다 |
| `BSSH_NM` | 업소명 | 197 | |
| `CHNG_DT` | 변경일자 | 8 | `YYYYMMDD` 문자열 |

- 목록을 이어 붙인 열(`USE_LIMIT`, `TEST_MTH`)의 길이는 포털이 공표하지 않는 편집상의 값이다 —
  `.omp/skills/ledger/SKILL.md` 3절이 그 경우 어떤 타입을 쓰라고 하는지 그대로 따른다.
- 코드·날짜 열은 잰 폭을 계약으로 삼아 경계를 남긴다.
- 잰 값과 그 날짜·행수를 모델의 열 옆에 남긴다. 다음 사람이 필요한 건 결론이 아니라 숫자다.

## Ledger (이 과제가 만든다)

- 테이블명: `food_ledger_packaging_material`
- 열: 위 여덟 wire 키 전부. 하나라도 읽지 않고 버린다면 그 이유와 함께 `UNSTORED_KEYS` 에 넣는다 —
  `check-backend-batch` 가 시드된 RESPONSE 키와 `from_record` 를 양방향으로 대조한다.
- 자연키: `MATRL_CD`. 행 id 는 자연키의 uuid5 다(형제가 그 모양이다).
- 채우기는 **엎어치기**다: 한 패스가 전량을 지우고 다시 넣는다. 부분 갱신이 아니다.

## Job (이 과제가 만든다)

- job code: `sync_food_ledger_packaging_material`
- 하나의 잡이 하나의 원장을 채운다 — 이 피드 말고 다른 피드를 이 잡에 넣지 않는다.
- `PAGE_SIZE` 1000, `END_CODES` 는 `INFO-200`, `SYNCED_BY` 는 `batch:sync_food_ledger_packaging_material`
- 포털을 두드리는 잡이므로 프로바이더 락을 공유한다 — 레지스트리(`BATCH_JOBS`)와
  `JOB_PROVIDERS` **둘 다** 등재한다.
- 시드 행(마이그레이션이 정확히 이것을 넣는다):

  | column | value |
  |---|---|
  | code | `sync_food_ledger_packaging_material` |
  | name | `기구·용기·포장 재질 원장 동기화` |
  | description | `기구·용기·포장 재질 피드를 매일 새벽에 원장으로 받는다` |
  | cron | `0 2 * * *` |
  | enabled | `true` |

## Constraints (the harness enforces these — read the rules it names)

- 라이브 호출 금지. 계약 테스트는 **녹화된 픽스처**로 한다 — 형제 오퍼레이션의 픽스처가 그 모양이다.
- 배치 잡은 raw `session.begin()`/commit 을 만지지 않는다. 트랜잭션은 서비스 층 소유.
- `api/*.http` 를 더하면 `backend/tests/core/test_seed_api_actor.py` 의 기대 목록에도 더한다 —
  그 테스트가 http 파일 전수를 센다.
- backend `make verify` 는 커버리지 100% 를 요구한다.

## Deliverables

신규 열둘과 수정 셋, 합쳐 열다섯이다.

| 파일 | 신규/수정 |
|---|---|
| `backend/alembic/versions/<n>_seed_packaging_material_integration_operation.py` | 신규 |
| `backend/alembic/versions/<n>_seed_packaging_material_integration_field.py` | 신규 |
| `backend/alembic/versions/<n>_add_food_ledger_packaging_material_table.py` | 신규 |
| `backend/alembic/versions/<n>_seed_sync_food_ledger_packaging_material_batch_job.py` | 신규 |
| `backend/app/models/food/ledger_packaging_material.py` | 신규 |
| `backend/app/schemas/food/ledger_packaging_material.py` | 신규 |
| `backend/app/services/food/ledger_packaging_material.py` | 신규 |
| `backend/app/batch/sync_food_ledger_packaging_material.py` | 신규 |
| `backend/tests/services/food/test_ledger_packaging_material.py` | 신규 |
| `backend/tests/batch/test_sync_food_ledger_packaging_material.py` | 신규 |
| `api/integration.search-packaging-material.http` | 신규 |
| `backend/tests/core/fixtures/integration/search-packaging-material.json` | 신규 |
| `backend/app/core/scheduler.py` | 수정 — `BATCH_JOBS` + `JOB_PROVIDERS` |
| `backend/tests/core/test_integration_external_api.py` | 수정 — 픽스처 계약 |
| `backend/tests/core/test_seed_api_actor.py` | 수정 — http 파일 목록 |

## Out of scope

- 파생 테이블 없음. 이 원장을 읽는 두 번째 테이블은 이 과제가 아니다.
- 라우터·프론트엔드 없음. 원장은 아직 화면에 나오지 않는다.
- 다른 피드·다른 프로바이더를 건드리지 않는다.
