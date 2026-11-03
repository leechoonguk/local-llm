# Requirement — 한 서지의 대출 가능 현황을 챗 툴로 (`library_get_title`)

챗 에이전트는 서지(`title`)와 소장(`holding`)을 **조회 엔티티**로 읽는다. 둘 다 바인딩 읽기라 모델은 행을
보지 못하고 봉투(`ref`·`total`·`summary`)만 받는다. "이 책 지금 어디서 빌릴 수 있어?"에 답하려면 모델은
서지를 찾고, `holdings` 엣지로 지점 페이지를 묶은 뒤, 그 페이지를 `inspect_ref` 로 다시 열어 대출 가능한
지점을 손으로 세야 한다. 그리고 "지금 빌릴 수 없는 사본이 몇 권인가"는 어느 행에도 없다.

이 요구는 에이전트의 툴 계약에 **`detail` 종류의 선언 툴** 하나를 더한다(`.omp/rules/backend-agent.md`
*Tool Kinds*: "one object no entity row is — a row with its edges composed (`<domain>_get_*`; the library
declares none)"). 서지 한 행에 그 판의 소장 지점 전부를 붙이고, 어느 한 행도 갖지 않은 두 수를 계산해
**한 객체로 모델에게 바로** 건넨다.

## 이 상세가 계산하는 것 (fixed)

엔티티 읽기 한 번이나 엣지 읽기 한 번으로는 얻을 수 없는 것만 더한다:

| 필드 | 뜻 | 계산 |
|---|---|---|
| `holdings` | 그 판(ISBN)을 가진 지점의 소장 행 전부 | `library_holding` 에서 같은 ISBN 의 행. 순서는 **대출 가능 사본 수 내림차순, 그다음 지점 코드 오름차순** — 지금 빌릴 수 있는 지점이 먼저 온다 |
| `available_branch_count` | 지금 대출 가능한 사본이 한 권 이상인 지점 수 | `holdings` 중 `available_count > 0` 인 행 수 |
| `unavailable_count` | 지금 대출할 수 없는 사본 수 | 서지 행의 `copy_count − available_count`, **0 아래로 내려가지 않는다**(파생 합계가 어긋나도 음수를 말하지 않는다) |

나머지 필드는 서지 행 그대로다(`LibraryTitleReadResponse` 를 상속한다 — `id`, `version` 과 감사 열 포함).
월별 대출 이력은 이 과제가 아니다 — 그 수치는 원장(`library_ledger_loan_stat`)에만 있고, 원장은 포털의
사본이라 API 가 읽지 않는다(`.omp/rules/backend-ledger.md`, `backend-domain.md` *A derived table is
read-only*). 서지 행의 최근 달(`latest_period`, `latest_loan_count`)은 상속으로 이미 따라온다.

## 이름 (fixed — do not invent)

- 툴: `library_get_title`, `kind="detail"`, `paged=False`, `endpoint="GET /agent/library/title/{library_title_id}"`.
  `purpose` 는 한 문장, 툴 이름도 경로도 쓰지 않는다. 경로의 id 는 **이미 있는** `TITLE_ID`
  (`ValueSource`) 가 채운다 — 새 상수를 만들지 않는다.
- 응답 스키마: `LibraryTitleAvailabilityReadResponse(LibraryTitleReadResponse)` —
  `backend/app/schemas/library/title.py`, 형제 `LibraryTitleDetailReadResponse` 옆. `holdings` 의 원소는 기존
  `LibraryHoldingReadResponse` 다(새 중첩 클래스를 만들지 않는다).
- 서비스: 새 모듈 `backend/app/services/library/availability.py` 의 `LibraryAvailabilityService(session)`, 메서드
  `get_title_availability(library_title_id: UUID) -> LibraryTitleAvailabilityReadResponse`(응답 스키마 인스턴스를 돌려준다 —
  ORM 행이 아니다. 테스트가 `read.holdings[i].branch_code`·`read.available_branch_count` 를 읽는다). 이 서비스는 **리포지토리
  둘**(서지·소장)을 조합한다 — 서비스는 다른 서비스를 조합하지 않는다(`.omp/rules/backend-service-injection.md`).
  없는 id 는 `NotFoundError` 다.
- 리포지토리: `LibraryHoldingRepository.list_by_isbn(isbn: str) -> Sequence[LibraryHolding]` — 위의 순서로 한 판의
  소장 행을 읽는다(`available_count` 내림차순, `branch_code` 오름차순).
- 의존성: `LibraryAvailabilityServiceDep` (`backend/app/dependencies/services.py`).
- 라우트: `routers/agent_library.py` 의 `GET /title/{library_title_id}` 핸들러 `agent_get_title` —
  반환 주석이 `LibraryTitleAvailabilityReadResponse` 다(툴 = 라우트: `check-backend-agent` 가 툴의 입력·응답과
  라우트의 매개변수·반환 주석을 대조한다). 고정 경로 `/title/facets`·`/title/rank` 보다 **뒤에** 등록한다 — 앞에 두면
  그 두 경로가 UUID 매개변수로 읽혀 422 가 된다.
- 글로서리(`backend/app/engine/glossary.py` 의 `LABELS`): 새 필드 이름 둘
  (`available_branch_count`, `unavailable_count`)에 라벨을 더한다. `holdings` 는 이미 있다.

## 지키는 계약 (the harness enforces these — read the rules it names)

- `.omp/rules/backend-agent.md` 의 *Tool Contract*, *Tool Kinds*, *Tools Are The Agent API*, *Adding A New Tool*.
  상세 툴은 엔티티의 툴이 아니라서 `query_entity` 가 대신하지 않는다 — 챗은 이 툴을 **이름으로** 받는다
  (`Toolkit` 이 엔티티가 서지 않는 선언 툴을 그대로 내놓는다). 하네스(`backend/app/agent/harness/`,
  `backend/app/agent/reads/`)는 고치지 않는다: 상세는 선언이고, 404 를 `tool_id_unknown` 으로 바꾸는 일은
  이미 에이전트 API 호출기가 한다.
- 새 `*_TOOL_NAME` 상수(제어 툴)를 만들지 않는다 — 이 툴은 데이터를 읽는 선언 툴이다.
- `app/agent/<dir>/` 에 새 모듈을 만들지 않는다.
- 프론트 타입 미러: 새 응답 스키마는 `frontend/src/types/library.ts` 에 `LibraryTitleAvailability`
  (`LibraryTitle` 확장, `holdings: LibraryHolding[]`)로 비춘다 — `check-frontend-types` 가 요구한다.
  화면은 없다.
- 도메인 선언(`backend/app/agent/domains/library.py`)의 주석은 툴 수를 말한다 — 상세가 하나 늘었음을 적는다.

## 테스트

- `backend/tests/services/library/test_availability.py`(신규): 대출 가능 지점이 먼저 오고, 다른 판의 지점은
  섞이지 않고, 두 수가 위의 계산과 같고(음수로 내려가지 않음 포함), 소장이 없는 서지는 빈 `holdings` 와 0 둘,
  없는 id 는 `NotFoundError`.
- `backend/tests/api/test_agent_library.py`: 상세 200(한 객체, 지점 순서, 두 수), 없는 id 404, 토큰 없음 401.
- `backend/tests/agent/roles/test_chat.py`: `ScriptedModel` 턴 하나 — 모델이 `library_get_title` 을 **이름으로
  제안받고**(`model.offers`), 있는 id 로 부르면 답의 `result.items` 에 지점과 두 수가 그대로 오며(바인딩 없음),
  없는 id 는 `error.code == "tool_id_unknown"` 으로 거부된다. 두 id 는 **실제 UUID** 여야 한다 — 있는 id 는 시드한
  서지의 `title.id`, 없는 id 는 `uuid4()`. `SAID_TITLE`·`"0"*36` 같은 비-UUID 는 호출기가 인자 단계에서
  `tool_arguments_invalid` 로 먼저 거절해 라우트에 닿지 않는다. 상세 결과는 state 에 묶이지 않으므로 화면은
  `said("…")` 로 말하고 Table 을 `/state/…` 에 바인딩하지 않는다(그러면 턴이 답 없이 끝난다).
  `backend/tests/agent/tools/test_library.py` 는 이미 모든 툴을 돈다 — 사본을 만들지 않는다.
- 요청 파일 `api/agent_library.http` 에 상세 블록 둘(200, 404)을 더한다. `.omp/rules/backend-api-http.md` 가
  블록 제목의 `(...)` 근거를 요구한다.
- backend 커버리지는 100% 여야 한다.

## Deliverables

신규 둘과 수정 열하나, 합쳐 열셋이다.

| 파일 | 신규/수정 |
|---|---|
| `backend/app/services/library/availability.py` | 신규 — 리포지토리 둘을 조합하는 상세 서비스 |
| `backend/tests/services/library/test_availability.py` | 신규 |
| `backend/app/repositories/library/holding.py` | 수정 — `list_by_isbn` |
| `backend/app/schemas/library/title.py` | 수정 — 응답 스키마 |
| `backend/app/engine/glossary.py` | 수정 — 라벨 둘 |
| `backend/app/dependencies/services.py` | 수정 — 서비스 의존성 |
| `backend/app/routers/agent_library.py` | 수정 — 상세 라우트 |
| `backend/app/agent/tools/library.py` | 수정 — 상세 툴 |
| `backend/app/agent/domains/library.py` | 수정 — 툴 수 주석 |
| `api/agent_library.http` | 수정 — 블록 둘 |
| `backend/tests/api/test_agent_library.py` | 수정 |
| `backend/tests/agent/roles/test_chat.py` | 수정 — ScriptedModel 턴 |
| `frontend/src/types/library.ts` | 수정 — 타입 미러 |

## Out of scope

- 새 화면·새 `/library/*` 라우트 없음. 에이전트 API 의 라우트는 챗이 호출자다.
- 원장·피드·잡·파생 테이블·마이그레이션의 변경 없음.
- 제어 툴(`*_TOOL_NAME`)·역할·프롬프트 문구(`agent_prompt` 행)의 변경 없음.
