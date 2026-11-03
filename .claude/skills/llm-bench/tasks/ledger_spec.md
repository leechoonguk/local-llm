# Measured provider behaviour + ledger + 새 도메인 — 공영주차장 (city-mobility-portal)

`skill://integration` 의 측정 단계(1~2)는 **끝났다**. 이 파일이 그 결과다.
라이브 API 를 부르지 말 것. 다시 측정하지 말 것.

이 요구는 한 사슬이다: 아직 없는 프로바이더를 시드하고, 그 오퍼레이션을 시드하고, 그 피드를
원장 테이블로 받고, 그 원장을 매일 밤 다시 채우는 잡을 붙이고, 그 원장이 사는 **새 도메인을 연다** —
사람이 고치는 표 하나와 함께. `skill://integration` 이 끝나는
자리에서 `skill://ledger` 가 시작한다 — 둘 다 읽고 그 순서대로 한다.

> **왜 한 과제인가.** 페이징하는 오퍼레이션을 시드해 놓고 원장을 만들지 않으면 게이트가 빨갛다:
> `check-backend-ledger` 가 "시드된 페이징 오퍼레이션은 어느 잡의 Feed 여야 한다"를 강제한다.
> 연동만 하고 멈추는 것은 이 저장소에서 완성이 아니다.

## Portal (이 과제가 시드한다 — 아직 없다)

이 포털은 이 저장소의 도서관 데이터와 아무 관계가 없다. 기존 프로바이더(`library-union-portal`)를 재사용하지 말 것.

- provider code: `city-mobility-portal`
- display name: `도시 모빌리티 포털`
- base_url: `https://api.city-mobility.example` (가공 — RFC 2606, 테스트가 무엇을 돌려도 닿지 않는다)
- secret name: `access-key` — 이 프로바이더의 자격증명. 기존 프로바이더의 시크릿을 쓰지 않는다.

## Operation (이 과제가 시드한다)

- operation code: `search-parking-lot` — 이 오퍼레이션의 정체다. 시드 행, `api/integration.<code>.http`,
  픽스처 파일, 시드 마이그레이션 파일명이 모두 이 이름을 따른다(규약은 `.omp/rules/backend-migrations.md`).
- method: GET
- path template: `/mobility/{access_key}/{service_id}/{data_type}/{page_no}/{num_of_rows}`
- `service_id` 는 리터럴 `M120`, `data_type` 은 리터럴 `json`
- `page_no` / `num_of_rows` 는 호출자가 주는 정수 — 필수, 기본값 없음. **PAGE 계열**이다
  (형제 도서관 포털도 PAGE 계열이지만 경로 모양·봉투·끝 코드·상한이 전부 다르다 — 형제의 상수를
  베끼지 말고 이 표를 읽어라).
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
- **한 호출의 상한은 1000행**이다(`ERROR-336` 을 그 위에서 돌려준다). 이 포털의 값이고,
  도서관 포털의 500 이 아니다.
- 도서관 포털과 달리 마지막 페이지 너머는 빈 `row` 가 아니라 `INFO-200` 이다 — 끝 코드가 있다.

## Response row fields (문서의 항목 설명 + 실측 최대 길이)

전량(4,820행)을 걸어 잰 값이다. 첫 페이지가 아니라 전량이다.

| wire path | 필드 키 = 원장 열 | 항목 | 실측 최대 길이 | SQLAlchemy 타입 | 비고 |
|---|---|---|---|---|---|
| `PKLT_CD` | `parking_lot_code` | 주차장코드 | 14 | `String(CODE_LENGTH)`, NOT NULL (`CODE_LENGTH = 14`) | **자연키**. 전량에서 중복 없음(4,820 고유) |
| `PKLT_NM` | `parking_lot_name` | 주차장명 | 97 | `Text`, nullable | |
| `ADDR` | `address` | 소재지 주소 | 184 | `Text`, nullable | |
| `PKLT_KND` | `parking_kind` | 주차장 종류 | 12 | `String(KIND_LENGTH)`, nullable (`KIND_LENGTH = 12`) | 닫힌 어휘: `공영`, `민영`, `부설` |
| `TOT_PKLT_CNT` | `total_slot_count` | 총 주차면수 | — | `Integer`, nullable — `Mapped[int \| None]` | 정수. 빈 문자열이 오면 미기재다(0 이 아니다) — 열에는 NULL 이 들어간다. `String` 이 아니다: 테스트는 `"120"` 을 넣고 `== 120` 을 읽는다 |
| `CHRGE_INFO` | `charge_info` | 요금 안내 | 1,517 | `Text`, nullable | 포털이 여러 항목을 한 문자열로 이어 붙인다 |
| `OPER_INSTT_NM` | `operator_name` | 운영기관명 | 96 | `Text`, nullable | |
| `LAST_UPDT_DT` | `last_updated_date` | 최종 갱신일 | 8 | `String(DATE_LENGTH)`, nullable (`DATE_LENGTH = 8`) | `YYYYMMDD` 문자열 |

- "필드 키 = 원장 열" 은 고정이다: RESPONSE 필드 시드의 키, 레코드(`record.get("<key>")`)의 키, 원장 모델의
  열·스키마 필드 이름이 모두 이 이름이다 — 테스트가 이 키로 레코드를 만들고 이 열을 읽는다. wire 이름을
  줄인 `pklt_*` 같은 다른 이름을 쓰지 않는다.
- "SQLAlchemy 타입" 열도 고정이다 — 모델의 `mapped_column(...)` 이 이 타입이다. 형제 원장 `library_ledger_title`
  은 열이 전부 문자열이라 수치 열의 본보기가 아니다; 수치 열의 형제는 `library_ledger_loan_stat` 의
  `loan_count`(`Integer`) 다. 스키마 쪽은 `CityMobilityPortalCount`(`int | None`) 로 파싱한다 — 모델 열이 `String`
  이면 SQLite 가 정수를 TEXT 로 저장해 `'120' == 120` 에서 깨진다.

- 목록을 이어 붙인 열(`CHRGE_INFO`)의 길이는 포털이 공표하지 않는 편집상의 값이다 —
  `.omp/skills/ledger/SKILL.md` 3절이 그 경우 어떤 타입을 쓰라고 하는지 그대로 따른다.
- 코드·날짜 열은 잰 폭을 계약으로 삼아 경계를 남긴다.
- 잰 값과 그 날짜·행수를 모델의 열 옆에 남긴다. 다음 사람이 필요한 건 결론이 아니라 숫자다.

## Domain (이 과제가 만든다 — 이 저장소에 없는 도메인이다)

- 도메인 이름: `fleet`. 모델·스키마·리포지토리·서비스·테스트가 각각 자기 층의 `fleet/` 패키지에 산다
  (형제는 `library` 다 — 같은 모양, 다른 이름).
- **원장만으로는 도메인이 서지 않는다.** `services/fleet/` 이 생기는 순간 도메인 검사는 그 도메인에
  리포지토리 층과 완전한 스키마 가족 하나를 요구한다 — 원장의 스키마는 가족으로 치지 않는다
  (`library` 가 통과하는 것은 원장 옆에 파생 표 `library_title`·`library_holding` 의 읽기 가족이 있어서다).
  그래서 이 도메인은 사람이 고치는 표 하나와 함께 연다(아래 "Contract").
- 새 모델은 **두 곳에 등록돼야 산다**: `backend/alembic/env.py`(마이그레이션이 보는 메타데이터)와
  `backend/tests/conftest.py`(테스트 DB 의 `create_all`). `app/models/__init__.py` 는 아니다 —
  거기에는 library 모델도 없다.

## Contract (이 과제가 만든다 — 사람이 고치는 표)

fleet 이 주차장마다 맺는 월정기 주차 계약이다. 원장은 포털의 사본이고, 이 표는 사람이 쓴다.

- 테이블명: `fleet_parking_contract`. 5층 CRUD(모델·스키마 가족·리포지토리·서비스)다 — 형제는
  `batch` 의 **schedule** 하위 도메인이다.
- 열: `parking_lot_code`(원장의 주차장코드), `holder_name`(계약 명의, 80자), `monthly_fee`(월 요금, 정수,
  음수 불가), `active`(사용 여부, 기본 true).

  | 열 | SQLAlchemy 타입 | 비고 |
  |---|---|---|
  | `parking_lot_code` | `String(CODE_LENGTH)`, NOT NULL, index | 원장 모델의 `CODE_LENGTH` 를 import 한다; 요청 스키마도 `max_length=CODE_LENGTH` |
  | `holder_name` | `String(HOLDER_LENGTH)`, NOT NULL (`HOLDER_LENGTH = 80`) | 요청 스키마도 `max_length=HOLDER_LENGTH` |
  | `monthly_fee` | `Integer`, NOT NULL | `CheckConstraint("monthly_fee >= 0")`; 요청 스키마도 `ge=0` |
  | `active` | `Boolean`, NOT NULL, `default=True`, `server_default=true()` | 스키마 Base 도 `active: bool = True` — `CreateInternal(parking_lot_code=…, holder_name=…, monthly_fee=…, created_by=…)` 가 완전한 행이다 |

  요청 스키마(`CreateRequest`·`UpdateRequest`)는 열이 담지 못하는 값을 `ValidationError` 로 먼저 거절한다 —
  열 폭을 넘는 `parking_lot_code`·`holder_name`, 음수 `monthly_fee`. DB 의 `IntegrityError` 까지 가지 않는다.

- `parking_lot_code` 는 원장을 **외래키로 잡지 않는다** — 원장은 매일 밤 통째로 갈리고, 포털이 뺀
  주차장이 서명된 계약을 지우면 안 된다. 그 이유를 모델 docstring 에 남긴다. 폭은 원장의 같은 열을
  그대로 따른다(상수를 import 한다 — 두 번 적으면 언젠가 어긋난다).
- 라우터·http 파일 없음. 이 표는 아직 API 로 나가지 않는다.

## Ledger (이 과제가 만든다)

- 테이블명: `fleet_ledger_parking_lot`
- 열: 위 여덟 wire 키 전부. 하나라도 읽지 않고 버린다면 그 이유와 함께 `UNSTORED_KEYS` 에 넣는다 —
  `check-backend-batch` 가 시드된 RESPONSE 키와 `from_record` 를 양방향으로 대조한다.
- 자연키: `PKLT_CD`. 행 id 는 자연키의 uuid5 다(형제가 그 모양이다).
- 채우기는 **엎어치기**다: 한 패스가 전량을 지우고 다시 넣는다. 부분 갱신이 아니다.

## Job (이 과제가 만든다)

- job code: `sync_fleet_ledger_parking_lot`
- 하나의 잡이 하나의 원장을 채운다. `PAGE_SIZE` 는 이 포털의 1000, `END_CODES` 는 `INFO-200`,
  `SYNCED_BY` 는 `batch:sync_fleet_ledger_parking_lot`
- 포털을 두드리는 잡이므로 프로바이더 락을 공유한다 — `BATCH_JOBS` 와 `JOB_PROVIDERS` **둘 다** 등재한다.
- 시드 행(마이그레이션이 정확히 이것을 넣는다):

  | column | value |
  |---|---|
  | code | `sync_fleet_ledger_parking_lot` |
  | cron | `0 3 * * *` |
  | enabled | `false` — 형제 시드(리비전 3)처럼 꺼서 넣는다. 켜는 것은 운영자의 몫이다(`PATCH /batch/{id}`) |

  `batch_schedule` 에는 이 세 열(+감사 열)뿐이다 — 이름·설명 열은 없다. 잡의 뜻
  (`공영주차장 원장 동기화` — 도시 모빌리티 포털의 주차장 피드를 매일 새벽에 원장으로 받는다)은
  마이그레이션 docstring 에 남긴다.

## Names (고정 — 테스트가 이 이름으로 import 하고 부른다)

| 모듈 | 이름 |
|---|---|
| `app.schemas.city_mobility_portal` | `CityMobilityPortalRecord`(정적 메서드 `key_text(value) -> str \| None` — 자연키 조각, 앞뒤 공백을 걷고 빈 값은 None), 필드 타입 `CityMobilityPortalText`(앞뒤 공백을 걷고 빈·비문자열은 None)·`CityMobilityPortalCount`(`"1,024"` → 1024, 빈 문자열·글은 None, 정수는 그대로) |
| `app.models.fleet.ledger_parking_lot` | `FleetLedgerParkingLot` |
| `app.services.fleet.ledger_parking_lot` | `FleetLedgerParkingLotService(session).replace_parking_lot_ledger(pages: AsyncIterable[Sequence[object]], synced_by: str, *, floor: float = DEFAULT_FLOOR) -> tuple[int, int]`(읽은 레코드 수, 쓴 행 수 — 테스트는 `floor=0` 도 넘긴다) |
| `app.batch.sync_fleet_ledger_parking_lot` | `async def sync_fleet_ledger_parking_lot() -> int`, 모듈 상수 `FEED`(`Feed("search-parking-lot", …)` — 헬퍼는 `FEED.operation_code` 를 읽는다)·`PAGE_SIZE`·`SYNCED_BY` — 형제 잡의 모양이고 공용 테스트 헬퍼 `tests.batch.ledger_job.assert_job_fills_its_ledger` 가 이 셋을 읽는다 |
| `app.models.fleet.parking_contract` | `FleetParkingContract` |
| `app.schemas.fleet.parking_contract` | `FleetParkingContractCreateRequest`, `FleetParkingContractUpdateRequest`(전 필드 선택), `FleetParkingContractCreateInternal`(`+ created_by`), `FleetParkingContractUpdateInternal`(`+ updated_by`), `FleetParkingContractReadResponse`, 함수 `to_read`·`to_read_list` |
| `app.repositories.fleet.parking_contract` | `FleetParkingContractRepository(session)` — `get(id) -> FleetParkingContract \| None`·`list(offset=0, limit=100) -> list[FleetParkingContract]`·`create(internal: FleetParkingContractCreateInternal) -> FleetParkingContract`·`update(id, internal: FleetParkingContractUpdateInternal) -> FleetParkingContract \| None`(없으면 None)·`delete(id) -> bool`(없으면 False). **인자는 Internal 스키마 인스턴스다, dict 가 아니다** — 테스트가 `repo.create(FleetParkingContractCreateInternal(...))` 로 부른다(규칙서 `backend-domain.md` 의 `create(data: <Name>CreateInternal)`, 형제 `repositories/batch/schedule.py` 와 같은 모양). 모델은 `FleetParkingContract(**internal.model_dump())` 로 만든다 |
| `app.services.fleet.parking_contract` | `FleetParkingContractService(session)` — `get_contract(id)`·`list_contracts(offset=0, limit=100)`·`create_contract(request: FleetParkingContractCreateRequest, created_by: str)`·`update_contract(id, request: FleetParkingContractUpdateRequest, updated_by: str)`·`delete_contract(id) -> None`, 없는 id 는 `NotFoundError`. 서비스가 Request 를 Internal 로 바꿔(`+ created_by`/`+ updated_by`) 리포지토리에 넘긴다 |

기존 테스트 헬퍼(`tests.services.ledger_helpers` 의 `pages`·`ledger_rows`, `tests/services/conftest.py` 의 `pinned`,
`tests.batch.ledger_job`)는 이름·시그니처를 그대로 쓴다.

## Constraints (the harness enforces these — read the rules it names)

- 라이브 호출 금지. 계약 테스트는 **녹화된 픽스처**로 한다 — 형제 오퍼레이션의 픽스처가 그 모양이다.
- 도서관 도메인의 파일을 고치지 않는다. 이 사슬은 자기 도메인 안에서 자족한다.
- 이 포털의 레코드는 자기 **와이어 방언**(`schemas/city_mobility_portal.py`, 기록 기반 클래스
  `CityMobilityPortalRecord`)으로 읽는다 — 도서관 방언 `LibraryPortalRecord`(`schemas/library_portal.py`)는
  그 포털 전용이라고 docstring 이 말한다. 방언 모듈은 발행처 이름을 따른다(`.omp/skills/ledger/SKILL.md`).
- REQUEST 필드의 `wire_path` 는 평문(`PKLT_KND`), RESPONSE 필드는 JSON 포인터(`/PKLT_CD`)다.
- RESPONSE 필드 시드의 `value_type` 은 전부 `STRING` 이다 — 와이어가 문자열을 싣고(빈 문자열 포함), 정수 해석은 방언 필드
  타입(`CityMobilityPortalCount`)이 맡는다. `INTEGER` 로 시드하면 빈 문자열 행이 502 가 된다.
- 오퍼레이션 시드는 `page_size` 를 명시한다(열의 기본값은 100 이다).
- 녹화 픽스처에는 재생할 `expect` 블록이 있어야 한다. 시드된 오퍼레이션 목록을 하드코딩한
  `backend/tests/core/test_integration_external_api.py` 에 새 코드를 더한다.
- 배치 잡은 raw `session.begin()`/commit 을 만지지 않는다. 트랜잭션은 서비스 층 소유.
- `api/*.http` 를 더하면 `backend/tests/core/test_seed_api_actor.py` 가 그 파일을 스스로 찾아 시드 계정의
  로그인을 검사한다 — 형제 `api/integration.search-library-title.http` 의 로그인 블록을 따른다.
- backend 커버리지는 100% 여야 한다.

## Deliverables

신규 스물아홉과 수정 넷, 합쳐 서른셋이다. 마이그레이션 리비전은 15 부터
차례로 붙는다.

| 파일 | 신규/수정 |
|---|---|
| `backend/alembic/versions/<n>_seed_city_mobility_portal_integration_provider.py` | 신규 — 프로바이더 |
| `backend/alembic/versions/<n>_seed_city_mobility_portal_integration_secret.py` | 신규 — 그 시크릿 |
| `backend/alembic/versions/<n>_seed_parking_lot_integration_operation.py` | 신규 |
| `backend/alembic/versions/<n>_seed_parking_lot_integration_field.py` | 신규 |
| `backend/alembic/versions/<n>_add_fleet_ledger_parking_lot_table.py` | 신규 |
| `backend/alembic/versions/<n>_seed_fleet_parking_lot_sync_batch_job.py` | 신규 — 잡 시드(`_integration_` 토큰을 쓰지 않는다) |
| `backend/alembic/versions/<n>_add_fleet_parking_contract_table.py` | 신규 |
| `backend/app/schemas/city_mobility_portal.py` | 신규 — 이 포털의 와이어 방언 |
| `backend/app/models/fleet/{__init__,ledger_parking_lot,parking_contract}.py` | 신규 3 |
| `backend/app/schemas/fleet/{__init__,ledger_parking_lot,parking_contract}.py` | 신규 3 |
| `backend/app/repositories/fleet/{__init__,parking_contract}.py` | 신규 2 |
| `backend/app/services/fleet/{__init__,ledger_parking_lot,parking_contract}.py` | 신규 3 |
| `backend/app/batch/sync_fleet_ledger_parking_lot.py` | 신규 |
| `backend/tests/services/fleet/{__init__,test_ledger_parking_lot,test_parking_contract}.py` | 신규 3 |
| `backend/tests/schemas/test_city_mobility_portal.py` | 신규 — 방언 테스트(형제는 도서관 포털의 방언 테스트) |
| `backend/tests/repositories/fleet/{__init__,test_parking_contract}.py` | 신규 2 |
| `backend/tests/batch/test_sync_fleet_ledger_parking_lot.py` | 신규 |
| `api/integration.search-parking-lot.http` | 신규 |
| `backend/tests/core/fixtures/integration/search-parking-lot.json` | 신규 |
| `backend/app/core/scheduler.py` | 수정 — `BATCH_JOBS` + `JOB_PROVIDERS` |
| `backend/alembic/env.py` | 수정 — 모델 등록(마이그레이션) |
| `backend/tests/conftest.py` | 수정 — 모델 등록(테스트 DB) |
| `backend/tests/core/test_integration_external_api.py` | 수정 — 시드된 오퍼레이션 목록 |

## Out of scope

- 파생 테이블 없음. 이 원장을 읽는 두 번째 테이블은 이 과제가 아니다.
- 라우터·프론트엔드 없음. 원장도 계약 표도 아직 화면·API 에 나오지 않는다.
- 도서관 도메인·기존 프로바이더를 건드리지 않는다.
