# Measured provider behaviour + ledger — 공영주차장 (city-mobility-portal)

`skill://integration` 의 측정 단계(1~2)는 **끝났다**. 이 파일이 그 결과다.
라이브 API 를 부르지 말 것. 다시 측정하지 말 것.

이 요구는 한 사슬이다: 아직 없는 프로바이더를 시드하고, 그 오퍼레이션을 시드하고, 그 피드를
원장 테이블로 받고, 그 원장을 매일 밤 다시 채우는 잡을 붙인다. `skill://integration` 이 끝나는
자리에서 `skill://ledger` 가 시작한다 — 둘 다 읽고 그 순서대로 한다.

> **왜 한 과제인가.** 페이징하는 오퍼레이션을 시드해 놓고 원장을 만들지 않으면 게이트가 빨갛다:
> `check-backend-ledger` 가 "시드된 페이징 오퍼레이션은 어느 잡의 Feed 여야 한다"를 강제한다.
> 연동만 하고 멈추는 것은 이 저장소에서 완성이 아니다.

## Portal (이 과제가 시드한다 — 아직 없다)

이 포털은 이 저장소의 식품 데이터와 아무 관계가 없다. 기존 프로바이더를 재사용하지 말 것.

- provider code: `city-mobility-portal`
- display name: `도시 모빌리티 포털`
- base_url: `https://portal.example.org`
- secret name: `access-key` — 이 프로바이더의 자격증명. 기존 프로바이더의 시크릿을 쓰지 않는다.

## Operation (이 과제가 시드한다)

- operation code: `search-parking-lot` — 이 오퍼레이션의 정체다. 시드 행, `api/integration.<code>.http`,
  픽스처 파일, 시드 마이그레이션 파일명이 모두 이 이름을 따른다(규약은 `.omp/rules/backend-migrations.md`).
- method: GET
- path template: `/mobility/{access_key}/{service_id}/{data_type}/{page_no}/{num_of_rows}`
- `service_id` 는 리터럴 `M120`, `data_type` 은 리터럴 `json`
- `page_no` / `num_of_rows` 는 호출자가 주는 정수 — 필수, 기본값 없음. **PAGE 계열**이다
  (이 저장소의 원장 대부분은 RANGE 계열이다 — 형제의 상수를 베끼지 말고 이 표를 읽어라).
- 선택 필터는 `변수명=값` 형태의 추가 경로 세그먼트로 붙는다(쿼리 문자열이 아니다):
  | wire name | 뜻 | 필수 |
  |---|---|---|
  | `PKLT_KND` | 주차장 종류 | no |
  | `OPER_INSTT_NM` | 운영기관명 | no |
- 측정된 타임아웃·재시도: connect 5000ms, read 15000ms, max_retries 2, retry_base 200ms, retry_max 1000ms

## Envelope and paging (measured)

- 응답 래퍼: `{"M120": {"total_count": "<string>", "row": [ ... ]}}`
- 행은 `/M120/row`, 총계는 `/M120/total_count`
- 상태 코드는 `/M120/RESULT/CODE`. 측정값은 `INFO-000`(행 있음)과 `INFO-200`(행 없음) 둘뿐이고
  둘 다 오류가 아니다. 그 밖의 코드는 호출을 거절한다.
- **한 호출의 상한은 500행**이다(`ERROR-330` 을 그 위에서 돌려준다). 이 포털의 값이고,
  식품 포털의 1000 이 아니다.

## Response row fields (문서의 항목 설명 + 실측 최대 길이)

전량(4,820행)을 걸어 잰 값이다. 첫 페이지가 아니라 전량이다.

| wire path | 항목 | 실측 최대 길이 | 비고 |
|---|---|---|---|
| `PKLT_CD` | 주차장코드 | 14 | **자연키**. 전량에서 중복 없음(4,820 고유) |
| `PKLT_NM` | 주차장명 | 97 | |
| `ADDR` | 소재지 주소 | 184 | |
| `PKLT_KND` | 주차장 종류 | 12 | 닫힌 어휘: `공영`, `민영`, `부설` |
| `TOT_PKLT_CNT` | 총 주차면수 | — | 정수. 빈 문자열이 오면 미기재다(0 이 아니다) |
| `CHRGE_INFO` | 요금 안내 | 1,517 | 포털이 여러 항목을 한 문자열로 이어 붙인다 |
| `OPER_INSTT_NM` | 운영기관명 | 96 | |
| `LAST_UPDT_DT` | 최종 갱신일 | 8 | `YYYYMMDD` 문자열 |

- 목록을 이어 붙인 열(`CHRGE_INFO`)의 길이는 포털이 공표하지 않는 편집상의 값이다 —
  `.omp/skills/ledger/SKILL.md` 3절이 그 경우 어떤 타입을 쓰라고 하는지 그대로 따른다.
- 코드·날짜 열은 잰 폭을 계약으로 삼아 경계를 남긴다.
- 잰 값과 그 날짜·행수를 모델의 열 옆에 남긴다. 다음 사람이 필요한 건 결론이 아니라 숫자다.

## Domain (이 과제가 만든다 — 이 저장소에 없는 도메인이다)

- 도메인 이름: `fleet`. 모델·스키마·서비스·테스트가 각각 자기 층의 `fleet/` 패키지에 산다
  (형제는 `food` 다 — 같은 모양, 다른 이름).
- 새 도메인의 모델은 **레지스트리에 등록돼야 산다**: `app/models/__init__.py` 와
  `alembic/migration` 환경이 그 클래스를 import 하지 않으면, 테스트와 마이그레이션은 초록인데
  실행 중인 앱이 첫 질의에서 죽는다(그 사고가 `app/models/__init__.py` 주석에 적혀 있다).

## Ledger (이 과제가 만든다)

- 테이블명: `fleet_ledger_parking_lot`
- 열: 위 여덟 wire 키 전부. 하나라도 읽지 않고 버린다면 그 이유와 함께 `UNSTORED_KEYS` 에 넣는다 —
  `check-backend-batch` 가 시드된 RESPONSE 키와 `from_record` 를 양방향으로 대조한다.
- 자연키: `PKLT_CD`. 행 id 는 자연키의 uuid5 다(형제가 그 모양이다).
- 채우기는 **엎어치기**다: 한 패스가 전량을 지우고 다시 넣는다. 부분 갱신이 아니다.

## Job (이 과제가 만든다)

- job code: `sync_fleet_ledger_parking_lot`
- 하나의 잡이 하나의 원장을 채운다. `PAGE_SIZE` 는 이 포털의 500, `END_CODES` 는 `INFO-200`,
  `SYNCED_BY` 는 `batch:sync_fleet_ledger_parking_lot`
- 포털을 두드리는 잡이므로 프로바이더 락을 공유한다 — `BATCH_JOBS` 와 `JOB_PROVIDERS` **둘 다** 등재한다.
- 시드 행(마이그레이션이 정확히 이것을 넣는다):

  | column | value |
  |---|---|
  | code | `sync_fleet_ledger_parking_lot` |
  | name | `공영주차장 원장 동기화` |
  | description | `도시 모빌리티 포털의 주차장 피드를 매일 새벽에 원장으로 받는다` |
  | cron | `0 3 * * *` |
  | enabled | `true` |

## Constraints (the harness enforces these — read the rules it names)

- 라이브 호출 금지. 계약 테스트는 **녹화된 픽스처**로 한다 — 형제 오퍼레이션의 픽스처가 그 모양이다.
- 식품 도메인의 파일을 고치지 않는다. 이 사슬은 자기 도메인 안에서 자족한다.
- 배치 잡은 raw `session.begin()`/commit 을 만지지 않는다. 트랜잭션은 서비스 층 소유.
- `api/*.http` 를 더하면 `backend/tests/core/test_seed_api_actor.py` 의 기대 목록에도 더한다 —
  그 테스트가 http 파일 전수를 센다.
- backend `make verify` 는 커버리지 100% 를 요구한다.

## Deliverables

신규 열일곱과 수정 다섯, 합쳐 스물둘이다.

| 파일 | 신규/수정 |
|---|---|
| `backend/alembic/versions/<n>_seed_city_mobility_integration_provider.py` | 신규 — 프로바이더와 그 시크릿 |
| `backend/alembic/versions/<n>_seed_parking_lot_integration_operation.py` | 신규 |
| `backend/alembic/versions/<n>_seed_parking_lot_integration_field.py` | 신규 |
| `backend/alembic/versions/<n>_add_fleet_ledger_parking_lot_table.py` | 신규 |
| `backend/alembic/versions/<n>_seed_sync_fleet_ledger_parking_lot_batch_job.py` | 신규 |
| `backend/app/models/fleet/__init__.py` | 신규 |
| `backend/app/models/fleet/ledger_parking_lot.py` | 신규 |
| `backend/app/schemas/fleet/__init__.py` | 신규 |
| `backend/app/schemas/fleet/ledger_parking_lot.py` | 신규 |
| `backend/app/services/fleet/__init__.py` | 신규 |
| `backend/app/services/fleet/ledger_parking_lot.py` | 신규 |
| `backend/app/batch/sync_fleet_ledger_parking_lot.py` | 신규 |
| `backend/tests/services/fleet/__init__.py` | 신규 |
| `backend/tests/services/fleet/test_ledger_parking_lot.py` | 신규 |
| `backend/tests/batch/test_sync_fleet_ledger_parking_lot.py` | 신규 |
| `api/integration.search-parking-lot.http` | 신규 |
| `backend/tests/core/fixtures/integration/search-parking-lot.json` | 신규 |
| `backend/app/core/scheduler.py` | 수정 — `BATCH_JOBS` + `JOB_PROVIDERS` |
| `backend/app/models/__init__.py` | 수정 — 모델 등록 |
| `backend/alembic/env.py` | 수정 — 메타데이터 등록 |
| `backend/tests/core/test_seed_api_actor.py` | 수정 — http 파일 목록 |
| `backend/tests/core/test_integration_external_api.py` | 수정 — 픽스처 계약 |

## Out of scope

- 파생 테이블 없음. 이 원장을 읽는 두 번째 테이블은 이 과제가 아니다.
- 라우터·프론트엔드 없음. 원장은 아직 화면에 나오지 않는다.
- 식품 도메인·기존 프로바이더를 건드리지 않는다.
