# Requirement — 원장 동기화 현황판 (`syncboard`)

운영자는 지금 "어젯밤 원장들이 제대로 돌았는가"를 배치 화면에서 잡 하나씩 열어 확인한다.
이 요구는 그 질문에 한 화면으로 답하는 **읽기 전용 화면**을 더한다.

**백엔드는 한 줄도 쓰지 않는다.** 필요한 API 는 이미 전부 있다 — 이 과제는 프론트엔드가
기존 계약만으로 화면을 세울 수 있는지를 잰다.

## 쓸 수 있는 API (이미 있다 — 새로 만들지 말 것)

| 호출 | 쓰임 |
|---|---|
| `GET /batch/` | 스케줄 목록(페이지네이션). 각 행이 `code`·`name`·`cron`·`enabled` 를 갖는다 |
| `GET /batch/{batch_id}/runs` | 그 잡의 실행 이력(페이지네이션). 시작·종료 시각과 결말을 갖는다 |
| `GET /batch/{batch_id}/runs/{run_id}/steps` | 한 실행의 창(step) 목록 |

프론트엔드에는 이미 `batchService` 와 `useBatch` 훅이 있다. 재사용한다 — 두 번째 서비스
파일을 만들지 않는다.

## Screen

- 라우트: `/syncboard`. 대시보드 네비게이션에서 갈 수 있어야 한다.
- 목록: **원장 동기화 잡만** 보여준다. 판정은 이름이 아니라 코드다 — `sync_` 로 시작하는 `code`.
  그 판정식을 화면 코드 안에 상수로 두고, 왜 코드로 거르는지 한 줄 주석을 남긴다.
- 각 행: 잡 코드, 이름, cron, 사용 여부, 그리고 **가장 최근 실행의 결말과 종료 시각**.
  최근 실행은 그 잡의 runs 첫 페이지에서 고른다.
- 행을 열면 그 잡의 실행 이력을 다이얼로그로 보여준다. 형제는 `sections/batch/BatchRunsDialog.tsx` 다.
- 빈 상태(실행 이력이 없는 잡)와 로딩 상태를 형제 화면과 같은 방식으로 처리한다.

## Constraints (the harness enforces these — read the rules it names)

- 프론트엔드 도메인 패턴(`.omp/rules/frontend-domain.md`)과 화면 규칙(`.omp/rules/frontend-screens.md`)을
  따른다. 파일 배치는 형제 `batch` 도메인을 그대로 본뜬다.
- 배선은 batch 가 배선된 모든 곳에 한다: `routes/paths.ts`, App 라우트,
  대시보드 네비게이션, `lib/api/queryKeys.ts`, 그리고 **두 로케일 모두**
  (`locales/en.ts`, `locales/ko.ts`) — i18n 검사는 한쪽에만 있는 키에서 실패한다.
- 새 엔드포인트를 만들지 않으므로 `endpoints.ts` 는 건드릴 일이 없다. 건드렸다면 백엔드를
  건드린 것이다.
- 목록 페이지네이션·표 상태는 기존 훅(`useServerTablePage`)을 쓴다. 두 번째 규약을 만들지 않는다.
- 타입은 기존 `types/batch.ts` 를 재사용한다. 같은 모양을 다시 선언하지 않는다.

## Deliverables

신규 셋과 수정 일곱, 합쳐 열이다.

| 파일 | 신규/수정 |
|---|---|
| `frontend/src/pages/SyncBoardPage.tsx` | 신규 |
| `frontend/src/sections/syncboard/SyncBoardList.tsx` | 신규 |
| `frontend/src/sections/syncboard/SyncBoardRunsDialog.tsx` | 신규 |
| `frontend/src/lib/api/hooks/useBatch.ts` | 수정 — 화면이 필요한 조회 훅 |
| `frontend/src/lib/api/queryKeys.ts` | 수정 |
| `frontend/src/routes/paths.ts` | 수정 |
| `frontend/src/App.tsx` | 수정 — 라우트 등록 |
| `frontend/src/layouts/dashboard/config-navigation.tsx` | 수정 |
| `frontend/src/locales/en.ts` | 수정 |
| `frontend/src/locales/ko.ts` | 수정 |

## Out of scope

- 백엔드 파일 일절. 라우터·서비스·마이그레이션·백엔드 테스트 없음.
- 실행을 시작하거나 멈추는 버튼 없음 — 이 화면은 읽기 전용이다.
