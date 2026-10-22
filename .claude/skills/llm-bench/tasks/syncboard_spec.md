# Requirement — 원장 동기화 현황판 (`syncboard`)

운영자는 지금 "어젯밤 원장들이 제대로 돌았는가"를 배치 화면에서 잡 하나씩 열어 확인한다.
이 요구는 그 질문에 한 화면으로 답하는 **읽기 전용 화면**을 더한다.

**백엔드는 한 줄도 쓰지 않는다.** 필요한 API 는 이미 전부 있다 — 이 과제는 프론트엔드가
기존 계약만으로 화면을 세울 수 있는지를 잰다.

## 쓸 수 있는 API (이미 있다 — 새로 만들지 말 것)

| 호출 | 쓰임 |
|---|---|
| `GET /batch/` | 스케줄 목록(페이지네이션). 각 행이 `code`·`cron`·`enabled`·`running` 을 갖는다 |
| `GET /batch/{batch_id}/runs` | 그 잡의 실행 이력(페이지네이션). 시작·종료 시각과 결말을 갖는다 |
| `GET /batch/{batch_id}/runs/{run_id}/steps` | 한 실행의 창(step) 목록 |

프론트엔드에는 이미 `batchService` 와 `useBatch` 훅이 있다. 재사용한다 — 두 번째 서비스
파일을 만들지 않는다.

## Screen

- 라우트: `/syncboard`. 대시보드 네비게이션에서 갈 수 있어야 한다.
- 섹션 파일은 **`sections/batch/` 안에** 둔다. `sections/<이름>/` 디렉터리는 같은 이름의 서비스를
  갖거나 `auth`/`dashboard` 여야 한다(`check-frontend-domain` 의 고아 섹션 검사) — 이 화면은
  자기 서비스를 갖지 않으므로 배치 도메인의 화면이다.
- 목록: **원장 동기화 잡만** 보여준다. 판정은 이름이 아니라 코드다 — `sync_` 로 시작하는 `code`.
  시드된 스케줄 중 그런 잡은 셋이다(`sync_library_ledger_title`·`sync_library_ledger_holding`·
  `sync_library_ledger_loan_stat`, `backend/alembic/versions/3_seed_batch_schedules.py`) — 파생·정리 잡
  (`derive_library_tables`, `purge_*`)은 이 화면에 나오지 않는다. 화면은 잡 이름을 하드코딩하지 않는다:
  내일 네 번째 원장이 생기면 코드만 보고 저절로 나와야 한다.
  그 판정식을 화면 코드 안에 상수로 두고, 왜 코드로 거르는지 한 줄 주석을 남긴다.
- 각 행: 잡 코드, cron, 사용 여부, 그리고 **가장 최근 실행의 결말과 종료 시각**.
  최근 실행은 그 잡의 runs 첫 페이지에서 고른다. (읽기 모델 `Batch` 에는 이름이 없다 —
  `code`·`cron`·`enabled`·`running` 뿐이다.)
- 실행 이력 자체는 이 화면이 다시 그리지 않는다 — 배치 화면의 `BatchRunsDialog` 가 이미 그 일을 한다.
  이 화면은 **한 잡당 한 줄**이다.
- 빈 상태(실행 이력이 없는 잡)와 로딩 상태를 형제 화면과 같은 방식으로 처리한다.

## Constraints (the harness enforces these — read the rules it names)

- 프론트엔드 도메인 패턴(`.omp/rules/frontend-domain.md`)과 화면 규칙(`.omp/rules/frontend-screens.md`)을
  따른다. 파일 배치는 형제 `batch` 도메인을 그대로 본뜬다.
- 배선 셋은 함께 움직인다: `routes/paths.ts` 의 항목, App 라우트, 대시보드 네비게이션 —
  하나라도 빠지면 라우팅 검사가 "경로가 아무것도 닿지 않는다" 또는 "사이드바에서 갈 수 없다"로 잡는다.
  **두 로케일 모두**(`locales/en.ts`, `locales/ko.ts`) 채운다 — i18n 검사는 한쪽에만 있는 키에서 실패한다.
- 쿼리 키는 기존 `batchRunKeys` 를 그대로 쓴다. 같은 키를 쓰면 행을 열어 이력을 볼 때 재요청이 없다.
- 새 엔드포인트를 만들지 않으므로 `endpoints.ts` 는 건드릴 일이 없다. 건드렸다면 백엔드를
  건드린 것이다.
- 타입은 기존 `types/batch.ts` 를 재사용한다. 같은 모양을 다시 선언하지 않는다.
- **셀의 글자는 `ClippedText` 로 감싼다** — 그리드가 아닌 표도 마찬가지다(네이티브 title 은 측정할 수 없다).
- **로케일 키의 꼬리를 기존 화면과 겹치지 않게 둔다.** 열 폭 검사는 `t('...table.enabled')` 같은 키를
  꼬리로 찾아 로케일에서 가장 긴 읽기를 고른다 — 같은 꼬리를 더하면 **다른 화면의 열 폭 판정이 바뀐다**
  (실측: 기존 두 목록 화면이 빨개졌다).
- 로케일의 중첩 객체는 **여러 줄로** 쓴다. 한 줄짜리 객체는 로케일 리더가 못 읽고, 그 여파로 무관한
  네임스페이스의 키까지 "선언되지 않았다"고 보고된다(실측).
- 네비 항목은 **고유한 아이콘**을 가져야 한다. 기존 아이콘 아홉은 모두 쓰이고 있으므로 SVG 자산 하나와
  `NAV_ICONS` 항목을 더한다.
- 네비 항목이 어느 그룹에 서는지는 `.omp/rules/product-areas.md` 가 정한다 — 그룹마다 화면 패턴이 있고
  그 그룹의 도메인은 그 패턴의 다리를 갖춰야 한다. 이 화면은 읽기 전용이라는 점을 놓치지 말 것.

## Deliverables

신규 셋과 수정 일곱, 합쳐 열이다(2026-10-23 레퍼런스 풀이로 확정).

| 파일 | 신규/수정 |
|---|---|
| `frontend/src/pages/SyncBoardPage.tsx` | 신규 — 얇은 페이지(PageHeader + 섹션) |
| `frontend/src/sections/batch/BatchSyncBoard.tsx` | 신규 — 화면 |
| `frontend/public/assets/icons/navbar/ic_<이름>.svg` | 신규 — 네비 아이콘 자산 |
| `frontend/src/lib/api/hooks/useBatch.ts` | 수정 — 잡별 최근 실행을 모으는 훅 |
| `frontend/src/components/iconify/icons.ts` | 수정 — `NAV_ICONS` 항목 |
| `frontend/src/routes/paths.ts` | 수정 |
| `frontend/src/App.tsx` | 수정 — lazy import + 라우트 |
| `frontend/src/layouts/dashboard/config-navigation.tsx` | 수정 |
| `frontend/src/locales/en.ts` | 수정 |
| `frontend/src/locales/ko.ts` | 수정 |

## Out of scope

- 백엔드 파일 일절. 라우터·서비스·마이그레이션·백엔드 테스트 없음.
- 실행을 시작하거나 멈추는 버튼 없음 — 이 화면은 읽기 전용이다.
