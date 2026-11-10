# ============================================================
# Imports
# ============================================================

from collections.abc import Mapping
from datetime import datetime
from typing import Any, Literal
from uuid import UUID

from fastapi import FastAPI, Request
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm.exc import StaleDataError
from starlette.responses import JSONResponse


# ============================================================
# Constants
# ============================================================

REQUEST_ID_KEY = "request_id"

# The code a configuration failure carries when no narrower one fits. A cause a
# client must tell apart declares its own - `detail` is a log line, and the UI
# reads a translation keyed by the code.
CONFIGURATION_INVALID_CODE = "integration_configuration_invalid"

# The conflict a service did not name: two writers raced and the database's own
# unique constraint refused the loser. A cause a service *can* name declares its
# own code beside the raise.
CONFLICT_CODE = "conflict"

# A caller sent a value of the wrong shape; the narrower causes name themselves.
INTEGRATION_INPUT_INVALID_CODE = "integration_input_invalid"

# Why the json-render catalog refused a component or its props. Each is a
# different fix for the operator: a template naming a type nothing renders, a
# primitive whose props the frontend registry owns, a template that is no spec,
# props that do not fit the component's own schema.
COMPONENT_UNKNOWN_TYPE_CODE = "component_unknown_type"
COMPONENT_PRIMITIVE_LOCKED_CODE = "component_primitive_locked"
COMPONENT_PROPS_INVALID_CODE = "component_props_invalid"
# A description that names a data tool: it speaks of a kind ("a rank tool's
# rows"); the prompt lists the tools of each kind from their declarations.
COMPONENT_TOOL_NAMED_CODE = "component_tool_named"

# Why a query entity refused a read (rule://backend-query): a `where` naming a
# column that is no number of the entity, or a declaration a repository left
# unbound - the second is raised at import, before any request.
QUERY_WHERE_INVALID_CODE = "query_where_invalid"
QUERY_BINDING_MISSING_CODE = "query_binding_missing"
# Why a table's whole could not be exported: its request names no list tool, or
# arguments that tool refuses - a request edited or stored before a rename.
QUERY_EXPORT_TOOL_UNKNOWN_CODE = "query_export_tool_unknown"
QUERY_EXPORT_ARGUMENTS_INVALID_CODE = "query_export_arguments_invalid"
# Why an agent's written rules were refused: a tool nothing declares, a `$state`
# path a bound result does not hold, a chart key no item model has - three
# different words to fix in the rules.
AGENT_PROMPT_UNKNOWN_TOOL_CODE = "agent_prompt_unknown_tool"
AGENT_PROMPT_STATE_PATH_CODE = "agent_prompt_state_path"
AGENT_PROMPT_CHART_KEY_CODE = "agent_prompt_chart_key"
# Rules that name a declared data tool - a second list of names that goes
# stale on the next tool; the generated "툴 종류" section is the one list.
AGENT_PROMPT_TOOL_NAMED_CODE = "agent_prompt_tool_named"
# Rules that name a catalog component - how a component is used is its own
# row's `description`, the one place an operator edits it; a rule that repeats
# it goes stale when the row changes.
AGENT_PROMPT_COMPONENT_NAMED_CODE = "agent_prompt_component_named"

# What a dependency being down answers - the 503 body, a chat's `error` event
# and a failed report's ending alike, so a client maps one failure to one
# sentence however it arrived.
SERVICE_UNAVAILABLE_CODE = "service_unavailable"

# What a chat turn under another reader's conversation id - or a turn id the
# runner no longer holds - answers in its stream: the 404 body's code, said
# inside the stream because the status line is long gone.
NOT_FOUND_CODE = "not_found"

# A chat turn that ended without its answer tool accepting an answer - the
# model ran out of calls fixing its screen, or never answered at all. Not
# `service_unavailable`: the chat is up, and asking again usually answers.
AGENT_ANSWER_MISSING_CODE = "agent_answer_missing"


# ============================================================
# Classes
# ============================================================


class NotFoundError(Exception):
    """Raised when a resource is not found.

    Handled by setup_exception_handler — no need for HTTPException in routers.
    """

    def __init__(self, resource_id: UUID | str) -> None:
        super().__init__("Resource not found")
        self.resource_id = resource_id


class ConflictError(Exception):
    """Raised when a resource conflicts with existing data.

    `code` is the contract, not `detail`: a taken username and a taken email are
    different failures to someone filling a form, and the form puts each on the
    field that owns it. `detail` is a log line no screen may render, so a cause
    that lives only there reaches the user as the generic sentence.

    The default is for the race the service cannot see coming — the database's
    unique constraint refusing a writer that passed the check a moment earlier.

    Handled by setup_exception_handler — no need for HTTPException in routers.
    """

    def __init__(self, detail: str, code: str = CONFLICT_CODE) -> None:
        super().__init__(detail)
        self.detail = detail
        self.code = code


class IntegrationConfigurationError(Exception):
    """Raised when database-managed integration configuration is invalid.

    `code` is the contract: a taken provider code and a non-HTTPS base URL are
    different failures to a user filling a form, so they carry different codes
    and the client translates each one. `detail` stays English for the log.
    """

    def __init__(self, detail: str, code: str = CONFIGURATION_INVALID_CODE) -> None:
        super().__init__(detail)
        self.detail = detail
        self.code = code


class IntegrationInputError(Exception):
    """Raised when a caller omits an input a request field declares required.

    Separate from IntegrationConfigurationError (the configuration is fine) and
    from IntegrationError (nothing upstream was called): the caller has to send
    the field. Maps to HTTP 422.
    """

    def __init__(self, detail: str, code: str = INTEGRATION_INPUT_INVALID_CODE) -> None:
        super().__init__(detail)
        self.detail = detail
        self.code = code


class LlmConfigurationError(Exception):
    """Raised when an `llm` row would break the registration standard.

    422, like `IntegrationConfigurationError`: nothing is down - the row as
    written is not one the chat may use (a code not derived from its model, a
    hosted model switched on without its key). `code` is the contract the form
    puts on the field that owns it; `detail` stays English for the log.
    """

    def __init__(self, detail: str, code: str) -> None:
        super().__init__(detail)
        self.detail = detail
        self.code = code


class ComponentError(Exception):
    """Raised when a json-render catalog entry, or the props given to one, does not hold.

    422, like `IntegrationInputError`: nothing conflicts and nothing is down -
    the request described a component the renderer could not draw. `code` names
    which of the causes it was (`COMPONENT_*_CODE`).
    """

    def __init__(self, detail: str, code: str) -> None:
        super().__init__(detail)
        self.detail = detail
        self.code = code


class QueryError(Exception):
    """Raised when a query entity cannot answer as asked, or was declared without a binding.

    422, like `IntegrationInputError`: a `where` naming no number column is the
    caller's to fix. A missing binding is raised when the repository is
    imported, so it never reaches a request; it carries the same shape so one
    handler serves the class.
    """

    def __init__(self, detail: str, code: str) -> None:
        super().__init__(detail)
        self.detail = detail
        self.code = code


class AgentPromptError(Exception):
    """Raised when an agent prompt's written rules name what nothing declares.

    422, like `ComponentError`: the request described instructions the agent
    could not follow - a tool nothing answers, a binding that reads nothing, a
    chart key no row carries. `code` names which (`agent/roles/prompt.py`).
    """

    def __init__(self, detail: str, code: str) -> None:
        super().__init__(detail)
        self.detail = detail
        self.code = code


class AuthenticationError(Exception):
    """Raised when credentials are invalid (bad username or password).

    Handled by setup_exception_handler — no need for HTTPException in routers.
    """


class ServiceUnavailableError(Exception):
    """Raised when a dependency the app cannot serve without is unreachable.

    The readiness probe raises it so an orchestrator stops routing traffic; the
    handler answers 503 with the same body shape as every other failure.
    """

    def __init__(self, detail: str) -> None:
        super().__init__(detail)
        self.detail = detail


class LlmUnavailableError(ServiceUnavailableError):
    """Raised when the chat agent's model cannot answer: unset, unreachable, or refusing.

    A subclass rather than a second reason for its parent: the readiness probe
    and the model fail for different causes, and one class raised for both
    would reach the user as one sentence. It inherits the parent's 503 handler
    and its `service_unavailable` code - to a reader the chat is down either
    way - while a log line and a span still say which dependency it was.

    `reason` is the structured half: `unconfigured` (no base URL or model in
    the settings) is fixed by an operator, `unreachable` (the call failed or
    was refused) by waiting or by the provider - two causes a log reader must
    tell apart without parsing `detail`.
    """

    def __init__(self, reason: Literal["unconfigured", "unreachable"], detail: str) -> None:
        super().__init__(detail)
        self.reason = reason


class AgentPromptMissingError(ServiceUnavailableError):
    """Raised when an agent is asked for and none of its `agent_prompt` rows is active.

    A subclass for the reason `LlmUnavailableError` is one: to a reader the
    chat is down (`service_unavailable`), while a log line says it was the
    prompt an operator deleted, not the model.
    """

    def __init__(self, code: str) -> None:
        super().__init__(f"No active agent_prompt row {code} - the agent has no instructions")
        self.code = code


class AgentAnswerMissingError(ServiceUnavailableError):
    """Raised when a chat turn ended and its answer (`show_screen`) had accepted nothing.

    A subclass so the stream's `error` event and the transcript carry its own
    code (`agent_answer_missing`): measured, a turn whose last `show_screen` was
    refused at the call limit was filed as an answer with no words and no
    screen, and the reader saw an empty bubble under a finished turn.
    """

    def __init__(self, detail: str) -> None:
        super().__init__(detail)
        self.code = AGENT_ANSWER_MISSING_CODE


class AgentCheckpointerUnavailableError(ServiceUnavailableError):
    """Raised at startup when the app's database can hold no checkpointer thread.

    A subclass for the reason `LlmUnavailableError` is one: the chat's memory
    is a PostgreSQL checkpointer, and a database that is none fails the start
    with that cause named - never a process-memory saver that loses every
    conversation on restart.
    """

    def __init__(self, backend: str) -> None:
        super().__init__(f"the agent checkpointer needs PostgreSQL, not {backend}")
        self.backend = backend


class TracingUnavailableError(ServiceUnavailableError):
    """Raised when a log screen asks Phoenix for spans and cannot get them.

    A subclass for the same reason as `LlmUnavailableError`: the readiness
    probe, the model and the tracer fail for different causes, and one class
    raised for all three would reach the user as one sentence.

    `reason` tells `unconfigured` (no `PHOENIX_BASE_URL`) from `unreachable`
    (Phoenix down, or refusing the bearer).
    """

    def __init__(self, reason: Literal["unconfigured", "unreachable"], detail: str) -> None:
        super().__init__(detail)
        self.reason = reason


class AgentApiError(ServiceUnavailableError):
    """Raised when the agent API refused a tool's request: the status it answered and its body.

    A subclass of `ServiceUnavailableError` for the reason `LlmUnavailableError`
    is one: raised inside a chat turn and caught by the tool executor, which
    names it to the model - a 404 as the id's refusal, a 422 as the arguments',
    anything else as the tool failing. Never meant to reach the wire: a tool
    call is one in-process GET (`app/agent/reads/api.py`), and this is what it
    answered instead of 200.
    """

    def __init__(self, status_code: int, body: Any) -> None:
        super().__init__(f"agent api answered {status_code}")
        self.status_code = status_code
        self.body = body

    def problems(self) -> list[str]:
        """What the body says was wrong, one line each - FastAPI's `detail` list or sentence."""
        detail = self.body.get("detail") if isinstance(self.body, Mapping) else None
        if isinstance(detail, list):
            return [
                f"{'.'.join(str(part) for part in item.get('loc', [])[1:])}: {item.get('msg')}"
                for item in detail
                if isinstance(item, Mapping)
            ]
        return [str(detail)] if detail else [str(self.body)]


class BatchSkippedError(Exception):
    """Raised by a job that stood down for this fire, with the reason it did.

    Not a failure: the derive job runs every day and the ledgers it reads are
    walked over several nights, so a fire that lands mid-walk has nothing to
    rebuild against yet. The scheduler closes such a run `SKIPPED` and keeps
    the reason, which is the difference between "nothing to do" and "it broke".
    """

    def __init__(self, reason: str) -> None:
        super().__init__(reason)
        self.reason = reason


class IntegrationError(Exception):
    """Raised when an external API call fails (network error, non-2xx after retries).

    Handled by setup_exception_handler — no need for HTTPException in routers.

    `status_code` and `body` carry the provider's own answer when there was one.
    Without them the API could only say "the call failed", and the one fact an
    operator needs to debug a provider — what the provider replied — was thrown
    away by our own error handler. A timeout and an unreachable host leave both
    None: there is no response to show.

    `envelope_key`/`envelope_value` carry the *reason* in the provider's own
    vocabulary when the refusal came from an envelope field: which declared
    field disagreed, and what it said. A caller that must tell one refusal from
    another — a paging job asking whether "no more data" is a failure or the end
    of the feed — otherwise has to parse `detail`, and a sentence is not an
    interface. Both are None when the call never reached an envelope check.
    """

    def __init__(
        self,
        provider: str,
        operation: str,
        detail: str,
        *,
        status_code: int | None = None,
        body: str | None = None,
        envelope_key: str | None = None,
        envelope_value: str | None = None,
    ) -> None:
        super().__init__(detail)
        self.provider = provider
        self.operation = operation
        self.detail = detail
        self.status_code = status_code
        self.body = body
        self.envelope_key = envelope_key
        self.envelope_value = envelope_value


class IntegrationTimeoutError(IntegrationError):
    """Raised when an external API call exceeds the configured timeout.

    Maps to HTTP 504 Gateway Timeout.
    """


class IntegrationRateLimitError(IntegrationError):
    """Raised when an external API responds 429 Too Many Requests.

    Maps to HTTP 429 with a Retry-After header when the provider supplies one.
    """

    def __init__(
        self,
        provider: str,
        operation: str,
        detail: str,
        retry_after: float | None = None,
        *,
        status_code: int | None = None,
        body: str | None = None,
    ) -> None:
        super().__init__(provider, operation, detail, status_code=status_code, body=body)
        self.retry_after = retry_after


class IntegrationQuotaError(IntegrationError):
    """Raised when every key of a provider's pool has answered a quota code.

    A subclass and not a flag, because the caller that must act on it is not
    the one that must explain it: the API maps it like any refusal (the
    provider said no), while a feed walk reads `retry_at` — the moment the
    first spent key comes back — and sleeps until then instead of failing a
    pass that only needed to wait. Without the moment on the error, the walk
    would have to know how the pool is stored.
    """

    def __init__(
        self,
        provider: str,
        operation: str,
        detail: str,
        *,
        retry_at: datetime,
        status_code: int | None = None,
        body: str | None = None,
        envelope_key: str | None = None,
        envelope_value: str | None = None,
    ) -> None:
        super().__init__(
            provider,
            operation,
            detail,
            status_code=status_code,
            body=body,
            envelope_key=envelope_key,
            envelope_value=envelope_value,
        )
        self.retry_at = retry_at


class LedgerFloorError(ConflictError):
    """Raised when a feed pass came back too small to replace its ledger with.

    A ledger is a full copy of a feed, so a pass replaces the whole table — and
    a pass that lost most of the feed (a provider that silently answered empty
    pages, a filter it decided to apply) would replace 300k rows with a few
    hundred and call it a night. The floor is the ratio of staged to live rows
    below which the overwrite refuses: the live rows stay as they were, and the
    run fails with both counts in the message.

    A conflict, because that is what it is: the pass disagrees with the state
    of the resource it would replace, and the resource wins. Only a batch job
    raises it today and the scheduler records the failure without letting it
    out, so the parent's 409 handler is the mapping it would get, not one it
    needs a screen for.
    """

    def __init__(self, table: str, staged: int, live: int, floor: float) -> None:
        # An empty pass is refused at any floor, so naming the floor would send
        # the reader to the wrong number: what an empty stage means is that no
        # record reached it.
        reason = (
            f"under the floor of {floor:.0%}"
            if staged
            else "an empty pass is refused at any floor: the feed answered no rows, "
            "or every record was dropped before the stage (`from_record` returned None)"
        )
        super().__init__(
            f"{table}: the pass staged {staged} rows against {live} live, "
            f"{reason} — ledger left untouched"
        )
        self.table = table
        self.staged = staged
        self.live = live
        self.floor = floor


# ============================================================
# Functions
# ============================================================


def _request_id(request: Request) -> str:
    return getattr(request.state, REQUEST_ID_KEY, request.headers.get("X-Request-ID", "unknown"))


def setup_exception_handler(app: FastAPI) -> None:  # noqa: C901
    """Register domain exception handlers to return uniform JSON responses.

    Complexity here is the *number of handlers*, not tangled logic: eleven flat
    six-line registrations with no branching between them. The obvious collapse —
    one table of `(exception, status, detail, code)` — was tried and rejected,
    and the reason is two files down: `check-backend-exceptions` reads the body
    of the handler it governs and `check-frontend-i18n` discovers the server's
    error codes from these literals, so a shared builder made both blind.
    """

    @app.exception_handler(NotFoundError)
    async def _not_found_handler(request: Request, exc: NotFoundError) -> JSONResponse:
        return JSONResponse(
            status_code=404,
            content={
                "detail": "Resource not found",
                "code": "not_found",
                REQUEST_ID_KEY: _request_id(request),
            },
        )

    @app.exception_handler(BatchSkippedError)
    async def _batch_skipped_handler(request: Request, exc: BatchSkippedError) -> JSONResponse:
        """A job that stood down, answered to whoever asked for it by hand.

        The scheduler catches this before it reaches HTTP - a skipped run is an
        ending, not a response - so this handler is for the one caller that can
        still meet it: an operator's `POST /batch/{id}/run` of a job whose
        dependencies are walking. 409, because the request is fine and the
        moment is not.
        """
        return JSONResponse(
            status_code=409,
            content={
                "detail": exc.reason,
                "code": "batch_skipped",
                REQUEST_ID_KEY: _request_id(request),
            },
        )

    @app.exception_handler(ConflictError)
    async def _conflict_handler(request: Request, exc: ConflictError) -> JSONResponse:
        return JSONResponse(
            status_code=409,
            content={
                "detail": exc.detail,
                "code": exc.code,
                REQUEST_ID_KEY: _request_id(request),
            },
        )

    @app.exception_handler(IntegrityError)
    async def _integrity_handler(request: Request, exc: IntegrityError) -> JSONResponse:
        """A constraint the request violated: a duplicate key, a missing parent.

        Measured: re-sending an operation code answered 500 with a traceback, so
        the client could not tell a conflict from a broken server. The detail
        stays generic on purpose - a database message names columns and
        constraints the caller has no business reading.
        """
        return JSONResponse(
            status_code=409,
            content={
                "detail": "Request conflicts with existing data",
                "code": "conflict",
                REQUEST_ID_KEY: _request_id(request),
            },
        )

    @app.exception_handler(StaleDataError)
    async def _stale_data_handler(request: Request, exc: StaleDataError) -> JSONResponse:
        """Optimistic lock miss: another transaction updated the row first."""
        return JSONResponse(
            status_code=409,
            content={
                "detail": "Resource was modified by another request — reload and retry",
                "code": "stale_version",
                REQUEST_ID_KEY: _request_id(request),
            },
        )

    @app.exception_handler(IntegrationConfigurationError)
    async def _integration_configuration_handler(
        request: Request, exc: IntegrationConfigurationError
    ) -> JSONResponse:
        return JSONResponse(
            status_code=422,
            content={
                "detail": exc.detail,
                "code": exc.code,
                REQUEST_ID_KEY: _request_id(request),
            },
        )

    @app.exception_handler(IntegrationInputError)
    async def _integration_input_handler(
        request: Request, exc: IntegrationInputError
    ) -> JSONResponse:
        return JSONResponse(
            status_code=422,
            content={
                "detail": exc.detail,
                "code": exc.code,
                REQUEST_ID_KEY: _request_id(request),
            },
        )

    @app.exception_handler(LlmConfigurationError)
    async def _llm_configuration_handler(
        request: Request, exc: LlmConfigurationError
    ) -> JSONResponse:
        return JSONResponse(
            status_code=422,
            content={
                "detail": exc.detail,
                "code": exc.code,
                REQUEST_ID_KEY: _request_id(request),
            },
        )

    @app.exception_handler(ComponentError)
    async def _component_handler(request: Request, exc: ComponentError) -> JSONResponse:
        return JSONResponse(
            status_code=422,
            content={
                "detail": exc.detail,
                "code": exc.code,
                REQUEST_ID_KEY: _request_id(request),
            },
        )

    @app.exception_handler(QueryError)
    async def _query_handler(request: Request, exc: QueryError) -> JSONResponse:
        return JSONResponse(
            status_code=422,
            content={
                "detail": exc.detail,
                "code": exc.code,
                REQUEST_ID_KEY: _request_id(request),
            },
        )

    @app.exception_handler(AgentPromptError)
    async def _agent_prompt_handler(request: Request, exc: AgentPromptError) -> JSONResponse:
        return JSONResponse(
            status_code=422,
            content={
                "detail": exc.detail,
                "code": exc.code,
                REQUEST_ID_KEY: _request_id(request),
            },
        )

    @app.exception_handler(AuthenticationError)
    async def _auth_handler(request: Request, exc: AuthenticationError) -> JSONResponse:
        return JSONResponse(
            status_code=401,
            content={
                "detail": "Incorrect username or password",
                "code": "authentication_failed",
                REQUEST_ID_KEY: _request_id(request),
            },
            headers={"WWW-Authenticate": "Bearer"},
        )

    @app.exception_handler(ServiceUnavailableError)
    async def _service_unavailable_handler(
        request: Request, exc: ServiceUnavailableError
    ) -> JSONResponse:
        """Readiness failure: the dependency is down, the app is not serving."""
        return JSONResponse(
            status_code=503,
            content={
                "detail": exc.detail,
                "code": SERVICE_UNAVAILABLE_CODE,
                REQUEST_ID_KEY: _request_id(request),
            },
        )

    def _upstream(exc: IntegrationError) -> dict[str, object] | None:
        """The provider's own answer, when the provider gave one.

        Omitted rather than sent as null: a timeout has no response, and a key
        that is present but empty reads like a provider that answered nothing.
        It carries no request URL, no headers and no rendered path - every seeded
        provider carries its credential as a path segment, so echoing the request
        would publish the key through our own error.

        Only the shape is shared. Each handler keeps its own `detail`, `code` and
        request id literals, because `check-backend-exceptions` reads the body of
        the handler it governs and `check-frontend-i18n` discovers the server's
        error codes from those literals - a shared builder made both blind.
        """
        if exc.status_code is None:
            return None
        return {"status_code": exc.status_code, "body": exc.body}

    @app.exception_handler(IntegrationError)
    async def _integration_handler(request: Request, exc: IntegrationError) -> JSONResponse:
        content: dict[str, object] = {
            "detail": exc.detail,
            "code": "integration_error",
            "provider": exc.provider,
            "operation": exc.operation,
            REQUEST_ID_KEY: _request_id(request),
        }
        upstream = _upstream(exc)
        if upstream is not None:
            content["upstream"] = upstream
        return JSONResponse(status_code=502, content=content)

    @app.exception_handler(IntegrationTimeoutError)
    async def _integration_timeout_handler(
        request: Request, exc: IntegrationTimeoutError
    ) -> JSONResponse:
        # No `upstream` here, and not by omission: a timeout is the case where
        # nothing answered. The client never sets one on this class, so a branch
        # for it would be a line no request can reach.
        return JSONResponse(
            status_code=504,
            content={
                "detail": exc.detail,
                "code": "integration_timeout",
                "provider": exc.provider,
                "operation": exc.operation,
                REQUEST_ID_KEY: _request_id(request),
            },
        )

    @app.exception_handler(IntegrationRateLimitError)
    async def _integration_rate_limit_handler(
        request: Request, exc: IntegrationRateLimitError
    ) -> JSONResponse:
        headers = {}
        if exc.retry_after is not None:
            headers["Retry-After"] = str(exc.retry_after)
        content: dict[str, object] = {
            "detail": exc.detail,
            "code": "integration_rate_limited",
            "provider": exc.provider,
            "operation": exc.operation,
            REQUEST_ID_KEY: _request_id(request),
        }
        upstream = _upstream(exc)
        if upstream is not None:
            content["upstream"] = upstream
        return JSONResponse(status_code=429, content=content, headers=headers)
