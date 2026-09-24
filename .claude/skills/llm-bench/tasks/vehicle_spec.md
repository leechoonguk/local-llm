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
| `plate` | string | required, 1–40 characters, searchable (wider than a real plate on purpose — see below) |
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
- `plate` is unique. Creating a second vehicle with an existing plate is a 409, and
  the 409 carries its own error code (`plate_taken`) so the screen can say which
  field is wrong.
- The request file creates its vehicle with a `{{$guid}}` plate (36 characters) so a
  re-run never collides on the unique index — that is why the cap is 40, not 20.

## Out of scope

- No external HTTP calls, no cache, no background job, no file upload.
- No relation to the food domain — a vehicle is not a ledger and not derived.

## Screen (frontend)

The domain is complete only when an operator can use it from the browser — the
frontend contract check demands a caller for every published route, and the
exemption list is harness territory a subject cannot touch.

- **A new domain joins one of the product areas** (`.omp/rules/product-areas.md`),
  and the area decides the screen's shape. A vehicle is a record people type in —
  it belongs with `user` in the `group.user` navigation group, and it follows the
  **record** pattern: every field of the create request is an editable grid column,
  `+` opens a draft row, and there is **no form dialog**. Model the screen on
  `sections/user/UserList.tsx`; model the plumbing (`types/`, `lib/api/services/`,
  `lib/api/hooks/`, `pages/`) on the batch domain.
- Wire it everywhere those domains are wired: the App route, `endpoints.ts`,
  `queryKeys.ts`, `routes/paths.ts`, the dashboard navigation (with its own nav icon —
  icons are unique per destination), the list's filter params in `types/api.ts`, and
  **both** locales (`locales/en.ts`, `locales/ko.ts`) — the i18n check fails on a key
  present in one language only, and on a backend error code no locale can say.
- The list shows grounded vehicles first, matching the backend ordering; the row
  edits every field the schema exposes.

## Deliverables

Sixteen new and sixteen modified, thirty-two in all (measured by the 2026-09-24
reference run).

| Layer | New | Modified |
|---|---|---|
| backend domain | `models/vehicle.py`, `schemas/vehicle.py`, `repositories/vehicle.py`, `services/vehicle.py`, `routers/vehicle.py` | `dependencies/services.py`, `dependencies/query.py` (sort alias), `main.py`, `models/__init__.py` |
| backend data | `alembic/versions/<n>_add_vehicle_table.py` | `alembic/env.py`, `tests/conftest.py` |
| backend tests | `tests/{api,repositories,services}/test_vehicle.py` | `tests/core/test_seed_api_actor.py` |
| request file | `api/vehicle.http` | — |
| frontend | `types/vehicle.ts`, `lib/api/services/vehicle.service.ts`, `lib/api/hooks/useVehicle.ts`, `pages/VehiclePage.tsx`, `sections/vehicle/VehicleList.tsx`, `public/assets/icons/navbar/ic_<name>.svg` | `App.tsx`, `routes/paths.ts`, `lib/api/endpoints.ts`, `lib/api/queryKeys.ts`, `types/api.ts`, `layouts/dashboard/config-navigation.tsx`, `components/iconify/icons.ts`, `locales/en.ts`, `locales/ko.ts` |
