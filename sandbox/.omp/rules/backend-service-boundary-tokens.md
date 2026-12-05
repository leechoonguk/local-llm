---
description: Backend service-boundary tokens — transactions, raw streaming, and bare tasks outside the service layer, injected while the edit is being written
condition: "async with [\\w.]*session\\.begin\\(|media_type\\W{1,6}text/event-stream|asyncio\\.create_task\\(|\\bhttpx2\\b"
scope: "tool:edit(backend/app/routers/*.py), tool:write(backend/app/routers/*.py), tool:edit(backend/app/repositories/*.py), tool:write(backend/app/repositories/*.py), tool:edit(backend/app/batch/*.py), tool:write(backend/app/batch/*.py)"
interruptMode: always
alwaysApply: false
---

<!-- fires-on backend/app/routers/*.py: async with self.session.begin(): -->
<!-- fires-on backend/app/repositories/*.py: return StreamingResponse(stream(), media_type="text/event-stream") -->
<!-- fires-on backend/app/batch/*.py: asyncio.create_task(run_job()) -->

# Backend Service Boundary Tokens

This text arrives because the edit currently being written puts a
service-layer-only construct in a router, repository, or batch job.

The trigger matches each construct, not its name: `batches.py` carries a comment
saying "No session.begin()/commit() here", and an interrupting rule that fires
on the comment explaining the ban is worse than no rule.

## session.begin()

Transaction boundaries live in **services only** — one `async with
self.session.begin():` per write operation. A router or repository that opens a
transaction either nests one inside the service's own or commits work the
service did not decide to commit. Move the call into the service method.
Details: `rule://backend-transaction`.

## StreamingResponse() serving text/event-stream

SSE endpoints return `EventSourceResponse` yielding `ServerSentEvent`, never a
raw `StreamingResponse` with `media_type="text/event-stream"`: the raw form
drops the SSE framing (`event`, `id`, `retry`) that clients reconnect with.
Details: `rule://backend-sse`. The trigger is the SSE media type, not the
class: a file streamed as a download - a table's whole result as an `.xlsx`
workbook - is no event stream, and `StreamingResponse` is its transport.

## asyncio.create_task()

A bare task is unawaited, unlogged, and dies with the request. Use FastAPI's
`BackgroundTasks` (`background_tasks.add_task(...)`) so the work is tied to the
response lifecycle.

## httpx2

`httpx2` lives in `core/integration.py` and its wiring only (`main.py` owns the
shared client, `dependencies/integrations.py` injects it, `services/integration.py`
passes it through). A second HTTP client anywhere else brings its own timeouts,
retries, and error mapping — the drift `IntegrationClient` exists to prevent.
Call the integration service instead. Details: `rule://backend-integration`.

## Enforcement

`check-backend-transaction`, `check-backend-sse`, and
`check-backend-integration` fail on these after the edit lands; this injection
is the same invariant delivered before it does. The bare-task section has no
check behind it: this injection is its only delivery.
