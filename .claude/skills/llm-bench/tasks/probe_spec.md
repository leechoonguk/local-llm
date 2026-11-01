# Requirement — 외부 호출 로그 정리 배치 잡 (`purge_old_integration_calls`)

이 저장소의 배치 체계는 "함수 하나 + 행 하나"다: 실행 코드는 `app.core.scheduler.BATCH_JOBS`
레지스트리에, 스케줄은 `batch_schedule` 테이블의 행에 산다. 이 요구는 그 체계에 잡 하나를 추가하고,
그 잡이 필요로 하는 조회·삭제 능력을 기존 `integration_call` 층에 더한다.

`integration_call` 은 외부 연동 호출을 한 건씩 남기는 로그 테이블이다. 원장 동기화가 매일 밤
창(페이지)마다 한 행을 더하므로 영원히 자란다 — 형제 잡 `purge_old_batch_runs` 가 `batch_run` 에 대해 하는
일을 이 테이블에 대해 한다.

## Policy (fixed — do not invent)

- job code: `purge_old_integration_calls`
- semantics: `created_at` 이 **30일**보다 오래된 호출 로그를 삭제한다. 반환값은 삭제한 행 수.
- grace 파라미터: `days` — 기본값은 30 이고, 형제처럼 모듈 상수 `DEFAULT_RETENTION_DAYS = 30` 을 기본값으로 단다
  (`days: int = DEFAULT_RETENTION_DAYS`). 리터럴 기본값(`days: int = 30`)은 `backend-batch.md` "A Knob Is Named" 위반이다.
- 삭제 도중 이미 사라진 행(NotFoundError)은 건너뛰고 계속한다 — 배치는 개별 실패로 멈추지 않는다.
- 보존 기간의 근거를 상수 옆에 적는다: 이 테이블은 원장 동기화가 창 하나마다 한 행을 더한다.

## Seed row (fixed — the migration seeds exactly this)

| column | value |
|---|---|
| code | `purge_old_integration_calls` |
| cron | `30 4 * * *` |
| enabled | `false` |

`batch_schedule` 에는 `name`·`description` 열이 없다(2026-09-22 에 지웠다 — 모델 docstring). 형제 시드
(`3_seed_batch_schedules.py`)처럼 `id`(같은 `uuid5` 규칙)·`code`·`cron`·`enabled`·`created_by`·`updated_by`
만 넣는다. `enabled` 는 `false` — 활성화는 그 환경 운영자의 몫이지 마이그레이션의 몫이 아니다(같은 파일 docstring).

## What the layers already have, and what they do not

`IntegrationCallRepository` 는 `list_by_provider`·`count_by_provider`·`create` 만 갖고 있다.
오래된 행을 찾는 능력도, 지우는 능력도 없다 — **그 둘은 이 과제의 산출물이다.**

- 조회·삭제는 리포지토리 메서드로 추가한다(`.omp/rules/backend-repository-files.md`).
  서비스가 세션에 직접 쿼리를 쓰지 않는다.
- 서비스(`IntegrationCallService`)가 그 능력을 잡에게 노출한다. 잡은 서비스만 부른다.
- 메서드는 **둘이면 족하다**: 기준 시각보다 오래된 행을 찾는 것과, id 로 지우는 것.
  형제 잡이 `BatchRunService.find_finished_before` + `delete_run` 으로 하는 모양 그대로다.
- 이름은 고정이다(테스트가 이 이름으로 부른다):

  | 층 | 조회 | 삭제 |
  |---|---|---|
  | `IntegrationCallRepository` | `find_created_before(older_than: datetime) -> list[IntegrationCall]` | `delete(call_id: UUID) -> bool` |
  | `IntegrationCallService` | `find_created_before(older_than: datetime) -> list[IntegrationCall]` | `delete_call(call_id: UUID) -> None` — 없는 id 는 `NotFoundError` |

- 잡은 `app.batch.purge_old_integration_calls` 모듈의 `async def purge_old_integration_calls(days: int = DEFAULT_RETENTION_DAYS) -> int`
  이고, 형제처럼 모듈 수준 이름 `engine`(`from app.core.database import engine`)으로 세션을 연다 — 테스트는 그 모듈 속성을
  인메모리 엔진으로 바꿔 끼운다.
- 기존 테스트 헬퍼 `tests.services.integration.test_call.logged_call(provider_code, operation_code)` 는 이름·시그니처를
  그대로 둔다 — 잡 테스트가 그것을 import 한다.

## Constraints (the harness enforces these — read the rules it names)

- 배치 잡은 raw `session.begin()`/commit 을 만지지 않는다 — 트랜잭션은 서비스 층 소유.
  읽기 국면과 쓰기 국면은 각각 자기 세션으로 연다(형제 잡이 그 형태다).
- 스케줄러 lifespan·라우터는 손대지 않는다 — 레지스트리 항목과 시드 행만으로 잡이 스케줄된다.
- 이 잡은 외부 API 를 부르지 않는다. `JOB_PROVIDERS` 에 넣지 않는다 — 프로바이더 직렬화는
  포털을 두드리는 잡의 것이다.
- backend 커버리지는 100% 여야 한다 — 새로 쓴 모든 줄에 테스트가 필요하다.
- **마이그레이션 파일명에 `_integration_` 을 넣지 않는다.** 그 토큰은 연동 시드 파일을 찾는 리더의
  판별식이다 — 이 리비전은 `batch_schedule` 을 시드하므로 그 이름을 쓰면 연동 테이블을 기대하는
  검사에 잡힌다.
- 리포지토리 docstring 이 이 로그를 "append-and-read, delete 없음"으로 선언하고 있다. 보존 정책은 그
  선언을 바꾼다 — 코드만 고치고 문장을 남겨 두면 파일이 자기모순이 된다.

## Deliverables

신규 셋과 수정 넷, 합쳐 일곱이다(2026-10-23 레퍼런스 풀이로 확정).

| 파일 | 신규/수정 |
|---|---|
| `backend/app/repositories/integration/call.py` | 수정 — 조회·삭제 메서드 |
| `backend/app/services/integration/call.py` | 수정 — 같은 능력을 잡에게 노출 |
| `backend/app/batch/purge_old_integration_calls.py` | 신규 — 잡 |
| `backend/app/core/scheduler.py` | 수정 — `BATCH_JOBS` 항목 |
| `backend/alembic/versions/15_<슬러그>.py` | 신규 — 시드 행(파일명은 위 제약을 볼 것) |
| `backend/tests/batch/test_purge_old_integration_calls.py` | 신규 |
| `backend/tests/services/integration/test_call.py` | 수정 — 새 메서드 |

리포지토리 전용 테스트 디렉터리는 `integration` 에 없다 — 이 층의 커버리지는 서비스 테스트로 닿는다.

## Out of scope

- 라우터·스키마·프론트엔드 없음. 이 잡은 화면에 나오지 않는다.
- 다른 잡의 보존 기간을 건드리지 않는다.
