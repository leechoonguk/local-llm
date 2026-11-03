# Requirement — 보고서의 요약 담당 서브에이전트 (`SUMMARY`)

백그라운드 보고서는 지금 두 에이전트로 돈다(`backend/app/agent/roles/report.py`): **작성자**(planner,
`REPORT` 규칙 문구)가 계획을 세우고, **수집 담당**(collector, `COLLECTOR` 규칙 문구, 이름
`general-purpose`)에게 `task` 로 조회를 맡기고, 결과를 보고 `submit_report` 로 제출한다. 작성자는
조회 결과를 직접 들여다보며(`inspect_ref`) 해석 문단까지 쓰느라 모델 호출 상한(`PLANNER_MODEL_CALLS`)에
자주 닿는다. 이 요구는 **요약 담당** 서브에이전트를 하나 더한다: 작성자가 바인딩된 결과의 ref 를
넘기면, 요약 담당이 그 결과를 읽고 한두 문단의 해석을 말로 돌려준다. 작성자는 그 말을 본문 텍스트
요소로 넣는다.

## 역할 (fixed — do not invent)

- 규칙 문구 코드: `SUMMARY`. 화면 이름은 ko `요약 담당`, en `Summarizer`.
- 서브에이전트 이름: `summarizer`(작성자가 `task` 의 `subagent_type` 으로 부르는 이름). 상수
  `SUMMARIZER` 를 `COLLECTOR` 옆에 둔다.
- 모델 호출 상한 `SUMMARIZER_MODEL_CALLS = 6` — 읽고 말하는 역할이라 수집 담당(12)보다 짧다.
- 툴: `inspect_ref` 하나뿐이다. 조회 툴은 받지 않는다 — 새로 읽는 일은 수집 담당의 것이다.
- 답: 말(`answer=None`) — 수집 담당처럼 한 번의 넘김에 대한 답을 글로 돌려준다.
- 시스템 프롬프트: `backend/app/agent/roles/prompt.py` 에 `summary_prompt(rules, tools, today)` 를
  `collector_prompt` 옆에 둔다 — 공통 `AGENT` 문구 뒤에 `SUMMARY` 문구, 오늘, 툴 결과 모델의 참조.
  같은 파일의 `assembled_prompt`(운영자 미리보기)는 `SUMMARY` 행을 그 프롬프트로 보여준다.
  **시그니처는 `collector_prompt` 와 글자까지 같다**(테스트가 둘을 같은 인자로 부른다):
  `def summary_prompt(rules: str, tools: Sequence[Tool], today: date) -> str` — 세 인자, `tools` 포함.
  `tools` 는 툴 결과 모델의 참조(`- holding: …`)를 싣는 입력이라 뺄 수 없다. `report.py` 는 세 프롬프트
  (`report_prompt`·`collector_prompt`·`summary_prompt`)에 **같은 선언 툴 목록** `declared = list(toolkit.executor.tools.values())`
  (`Tool` 들)를 넘긴다 — 서브에이전트에 매는 `BaseTool` 목록(`inspect_ref` 하나)과는 다른 것이다. pyright 가
  `Tool`/`BaseTool` 불일치를 내면 넘기는 쪽을 `declared` 로 고친다 — 인자를 지우거나 어노테이션을 `BaseTool` 로 바꾸지 않는다.
  `assembled_prompt(prompt, rules, agent, catalog, tools)` 의 시그니처는 그대로고, `SUMMARY` 행에서
  `summary_prompt(written, tools, today)` 를 돌려준다(`written` = `AGENT` 문구 + 빈 줄 + 초안).
- 서브에이전트는 **유일한 생성자**로 만든다(`app/agent/harness/build.py` 의 `subagent`) — 수집 담당과
  같은 미들웨어(`ConversationMemory`, 속도 제한 재시도)를 단다. `check-backend-agent` 가 생성자·
  `recursion_limit`·메모리를 본다.
- 실행기(`backend/app/agent/roles/runner.py`)는 보고서를 시작할 때 `SUMMARY` 의 활성 문구를 다른 셋과
  함께 읽어 `report_agent` 에 넘긴다(`summarizer=` 키워드). 활성 문구가 없으면 다른 역할과 같은 방식으로
  실패한다.
- 이름 고정(테스트가 이 이름으로 부른다): `app.agent.roles.report` 의 `SUMMARIZER`·`COLLECTOR`·`report_agent`.
  `report_agent` 는 키워드 전용 `model`·`toolkit`·`desk`·`catalog`·`agent_prompt`·`planner`·`collector`·`summarizer`
  (각 역할의 `AgentPrompt` 행)를 받고, 같은 모듈 이름 `deep_agent(..., subagents=[수집 담당, 요약 담당])` 로 짓는다 —
  순서는 수집 담당이 먼저다. 요약 담당 서브에이전트의 `system_prompt` 는 `AGENT` 문구 → 빈 줄 → `SUMMARY` 문구로
  시작하고, `tools` 의 이름은 `["inspect_ref"]` 뿐이다.

## 어휘가 바뀐다 (the harness enforces these — read the rules it names)

`agent_prompt.code` 는 닫힌 어휘다 — 네 곳이 같은 집합을 말한다:

1. 모델의 `CheckConstraint`(`backend/app/models/agent/prompt.py`, `ck_agent_prompt_code`) — docstring 의
   "Three agents" 문장도 함께.
2. 스키마의 `AgentCode` Literal(`backend/app/schemas/agent/prompt.py`).
3. 프론트 미러 `AgentCode`(`frontend/src/types/agent.ts`)와 폼의 `AGENT_CODES`
   (`frontend/src/sections/agent/AgentFormDialog.tsx`), 두 로케일의 `agent.code.SUMMARY`.
4. 데이터베이스 — `.omp/rules/backend-migrations.md` *A CHECK Body Is Invisible To Alembic*: autogenerate 는
   CHECK 의 본문을 비교하지 않는다. 어휘 변경은 **그 제약을 이름으로 다시 만드는 리비전 하나**
   (`drop_constraint` + `create_check_constraint`, 표 하나)다. 파일:
   `backend/alembic/versions/15_add_summary_agent_prompt_code.py`.

그다음 리비전이 활성 문구 한 행을 시드한다: `backend/alembic/versions/16_seed_summary_agent_prompt_rule.py`
(형제 `13_seed_agent_prompt_rules.py` 의 모양 — `SEEDED_BY`, 고정 id, 이미 그 코드의 활성 행이 있으면
건드리지 않는다). 문구는 툴·컴포넌트·표 이름을 쓰지 않는다(`check_rules` 가 거부한다) — "결과 ref 를 받아
읽고, 수치는 결과에 있는 것만 말한다, 새로 조회하지 않는다"는 역할의 말로 쓴다.
리비전마다 `make migrate` 로 바로 적용한다 — `check-backend-domain` 은 모델의 CHECK 와 실행 중인 DB 의
`pg_constraint` 를 비교한다.

## 테스트

- `backend/tests/agent/roles/test_runner.py` — **요약 담당 흐름 테스트(새 테스트 함수, 산출물이다)**. 같은 파일의
  형제 `test_a_report_plans_delegates_the_reading_and_stores_its_screen_with_its_data` 를 복사해서 만든다:
  `PLAN`·`HAND_OFF`·`COLLECT` 스크립트와 `SCREEN` 제출은 그대로 두고, 수집 뒤·제출 앞에 요약 담당 위임 응답을
  끼운다 — 작성자의 `task`(`subagent_type` = `SUMMARIZER`, ref 를 넘기는 설명), 요약 담당의 `inspect_ref`(`r1`),
  요약 담당의 말. 모델 호출은 `model.seen`/`model.offers` 의 고정 번호가 아니라 술어로 찾는다(시스템 프롬프트의
  역할 문구, 제안받은 툴 집합). 제출 화면을 바꾸면 요소마다 `_seed` 의 카탈로그에 있는 컴포넌트여야 하고 `root`
  아래에 달려야 한다(보고서 텍스트 요소로 말을 넣으려면 `_seed` 에 그 컴포넌트를 더한다). deepagents 내부를
  읽어 맞추지 않는다 — 형제 테스트가 쓰는 `ScriptedModel`·`_report`·`AgentRunService` 로 충분하다.
  레퍼런스가 이 흐름에서 단언하는 것: 실행이 `SUCCEEDED`, 수락된 제출 뒤 모델 호출이 없다(작성자 계획·위임 2, 수집 담당 2,
  작성자의 요약 위임 1, 요약 담당 2 — `inspect_ref` 한 번과 말, 작성자 제출 1 — 합쳐 8),
  요약 담당의 두 호출은 모두 `inspect_ref` 하나만 제안받고 시스템 프롬프트가 공통 문구 → 빈 줄 → `SUMMARY` 문구로
  시작하며, 그 `inspect_ref` 결과가 `status: ok`·`ref: r1` 이다. 작성자는 요약 담당의 말을 그 `task` 결과의
  `note` 로 받는다. 실행 단계는 `TASK`(`general-purpose`)·`TOOL`(조회)·`TASK`(`summarizer`, 요약 담당
  `task` 의 설명) 셋이다(`inspect_ref` 는 TOOL 단계를 더하지 않는다).
  기존 테스트가 시드하는 문구 행에 `SUMMARY` 를 더한다 — 안 더하면 실행이 활성 문구를 못 찾는다. `SUMMARY` 행이
  없으면 실행이 다른 역할이 빠진 경우와 같은 `service_unavailable` 로 실패하는 테스트도 하나 둔다.
- `backend/tests/agent/roles/test_prompt.py`: 역할 문구 목록에 `SUMMARY` 가 들고, `summary_prompt` 가 오늘을 말하고
  역할 문구로 시작하며 컴포넌트 카탈로그를 싣지 않고 툴 결과 모델의 참조(`- holding: …`)를 싣는다. 미리보기
  (`assembled_prompt`)의 `SUMMARY` 행은 `summary_prompt(공통 + 초안, tools, today)` 와 같다.
- `backend/tests/agent/roles/test_report.py`: `report_agent` 가 두 서브에이전트를 `[COLLECTOR, SUMMARIZER]` 순서로
  단다 — 수집 담당은 조회 툴(`query_entity`)을, 요약 담당은 `inspect_ref` 하나만 받고, 각자 공통 문구 → 자기 역할
  문구로 시작한다.
- backend 커버리지는 100% 여야 한다.

## Deliverables

신규 둘과 수정 열둘, 합쳐 열넷이다.

| 파일 | 신규/수정 |
|---|---|
| `backend/alembic/versions/15_add_summary_agent_prompt_code.py` | 신규 — CHECK 재생성 |
| `backend/alembic/versions/16_seed_summary_agent_prompt_rule.py` | 신규 — 활성 문구 시드 |
| `backend/app/models/agent/prompt.py` | 수정 — CHECK + docstring |
| `backend/app/schemas/agent/prompt.py` | 수정 — `AgentCode` |
| `backend/app/agent/roles/prompt.py` | 수정 — `summary_prompt`, 미리보기 |
| `backend/app/agent/roles/report.py` | 수정 — 두 번째 서브에이전트 |
| `backend/app/agent/roles/runner.py` | 수정 — 문구를 읽어 넘긴다 |
| `backend/tests/agent/roles/test_runner.py` | 수정 |
| `backend/tests/agent/roles/test_prompt.py` | 수정 |
| `backend/tests/agent/roles/test_report.py` | 수정 |
| `frontend/src/types/agent.ts` | 수정 — 미러 |
| `frontend/src/sections/agent/AgentFormDialog.tsx` | 수정 — `AGENT_CODES` |
| `frontend/src/locales/en.ts` | 수정 — agent.code.SUMMARY |
| `frontend/src/locales/ko.ts` | 수정 — agent.code.SUMMARY |

## Out of scope

- 챗(`CHAT`) 턴은 바뀌지 않는다 — 요약 담당은 보고서의 것이다.
- 하네스(`app/agent/harness/`, `app/agent/reads/`)·도메인 선언·툴 선언을 고치지 않는다.
- 새 화면·새 라우트 없음. 문구는 기존 에이전트 프롬프트 화면에서 운영자가 고친다.
