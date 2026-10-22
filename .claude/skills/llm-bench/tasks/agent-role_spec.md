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
- 서브에이전트는 **유일한 생성자**로 만든다(`app/agent/harness/build.py` 의 `subagent`) — 수집 담당과
  같은 미들웨어(`ConversationMemory`, 속도 제한 재시도)를 단다. `check-backend-agent` 가 생성자·
  `recursion_limit`·메모리를 본다.
- 실행기(`backend/app/agent/roles/runner.py`)는 보고서를 시작할 때 `SUMMARY` 의 활성 문구를 다른 셋과
  함께 읽어 `report_agent` 에 넘긴다(`summarizer=` 키워드). 활성 문구가 없으면 다른 역할과 같은 방식으로
  실패한다.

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

- `backend/tests/agent/roles/test_runner.py`: 보고서 실행 하나를 `ScriptedModel`(`backend/tests/agent/scripted.py`)
  로 돌려, 작성자가 수집 담당에게 맡긴 뒤 **요약 담당에게 `task`(`subagent_type` = `SUMMARIZER`)로 ref 를
  넘기고** 그 말을 받아 제출하는 흐름을 확인한다. 기존 테스트가 시드하는 문구 행에 `SUMMARY` 를 더한다 —
  안 더하면 실행이 활성 문구를 못 찾는다.
- `backend/tests/agent/roles/test_prompt.py`: 역할 문구 목록에 `SUMMARY` 가 들고, 미리보기가 요약 담당의
  프롬프트(공통 문구 + 역할 문구)를 낸다.
- `backend/tests/agent/roles/test_report.py`: `report_agent` 가 두 서브에이전트를 단다.
- backend 커버리지는 100% 여야 한다.

## Deliverables

신규 둘과 수정 열둘, 합쳐 열넷이다(레퍼런스 풀이로 확정, 2026-10-23).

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
