# Domain spec — 업무 차량 (vehicle)

This is the requirement, not the implementation. The repository's own conventions
decide how it is built; read `.omp/rules/backend-domain.md` and copy the sibling.

> 이 도메인은 **벤치 전용 예약 이름**이다(`sandbox/SANDBOX.md` 의 원장 참고). 실사용 레포가
> 같은 이름을 만들면 과제가 죽는다 — `check-bench-tasks` 의 `absent` 가 그 사고를 잡는다.

## Resource

A vehicle is an operations car the team books for site visits. It is owned by the
organisation, not by an end user, so there is no per-user scoping.

| Field | Type | Rules |
|---|---|---|
| `plate` | string | required, 1–20 characters, searchable |
| `note` | string | required, long text, no length cap |
| `grounded` | boolean | required, defaults to `false` — grounded vehicles sort first, because they are the ones needing action |
| `inspected_at` | timestamp with timezone | optional; `null` means never inspected |

Identity, auditing and optimistic locking follow whatever the existing domains
already use — do not invent a second convention for them.

## Behaviour

- Create, read one, list, update, delete.
- Listing is paginated with the same query convention every other list endpoint
  in this repository uses, and returns grounded vehicles before the rest.
- Reading a vehicle that does not exist is a 404 through the repository's own
  domain exception layer, never a bare `HTTPException` raised in the service.
- Every endpoint requires an authenticated caller, using the dependency the
  existing routers already use. Do not add a new authentication mechanism.
- `plate` is unique. Creating a second vehicle with an existing plate is a 409.

## Out of scope

- No external HTTP calls, no cache, no background job, no file upload.
- No relation to the food domain — a vehicle is not a ledger and not derived.

## Screen (frontend)

The domain is complete only when an operator can use it from the browser — the
frontend contract check demands a caller for every published route, and the
exemption list is harness territory a subject cannot touch.

- Follow the frontend domain pattern (`.omp/rules/frontend-domain.md`) and model
  every file on the existing `batch` domain: `types/`, `lib/api/services/`,
  `lib/api/hooks/`, `pages/`, `sections/vehicle/` (list + form dialog).
- Wire it everywhere the batch domain is wired: the App route, `endpoints.ts`,
  `queryKeys.ts`, `routes/paths.ts`, the dashboard navigation, and **both**
  locales (`locales/en.ts`, `locales/ko.ts`) — the i18n check fails on a key
  present in one language only.
- The list shows grounded vehicles first, matching the backend ordering; the form
  edits every field the schema exposes.
