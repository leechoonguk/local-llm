# ============================================================
# Imports
# ============================================================

from __future__ import annotations

from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import LlmConfigurationError, LlmUnavailableError, NotFoundError
from app.models.llm import Llm
from app.repositories.llm import LlmRepository
from app.schemas.llm import (
    HOSTED_WIRE_FORMATS,
    LlmBase,
    LlmCreateInternal,
    LlmCreateRequest,
    LlmUpdateInternal,
    LlmUpdateRequest,
)


# ============================================================
# Constants
# ============================================================

#: A code the registration standard does not derive from the row's model.
LLM_CODE_NOT_DERIVED_CODE = "llm_code_not_derived"
#: A hosted model switched on, or left on, without the key its vendor requires.
LLM_KEY_REQUIRED_CODE = "llm_token_required"


# ============================================================
# Classes
# ============================================================


class LlmService:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.llm_repository = LlmRepository(session)

    async def get_llm(self, llm_id: UUID) -> Llm:
        llm = await self.llm_repository.get(llm_id)
        if llm is None:
            raise NotFoundError(llm_id)
        return llm

    async def get_active_llm(self) -> Llm:
        """The model the chat speaks to; no active row is a chat that cannot answer."""
        llm = await self.llm_repository.get_active()
        if llm is None:
            raise LlmUnavailableError("unconfigured", "No LLM is marked active")
        return llm

    async def count_llms(self, code: str | None = None) -> int:
        return await self.llm_repository.count(code)

    async def list_llms(
        self,
        offset: int = 0,
        limit: int = 100,
        code: str | None = None,
        sort: str | None = None,
        order: str = "asc",
    ) -> list[Llm]:
        return await self.llm_repository.list(offset, limit, code, sort, order)

    async def create_llm(self, data: LlmCreateRequest, created_by: str) -> Llm:
        if not LlmBase.code_follows_model(data.code, data.provider, data.model):
            slug = LlmBase.model_slug(data.model)
            expected = slug if data.provider in HOSTED_WIRE_FORMATS else f"<server>-{slug}"
            raise LlmConfigurationError(
                f"code {data.code!r} is not derived from model {data.model!r}: "
                f"expected {expected!r}",
                LLM_CODE_NOT_DERIVED_CODE,
            )
        internal = LlmCreateInternal(**data.model_dump(), created_by=created_by)
        async with self.session.begin():
            llm = await self.llm_repository.create(internal)
            _require_token_when_active(llm)
            if llm.active:
                await self.llm_repository.update_inactive_except(llm.id, created_by)
            return llm

    async def update_llm(self, llm_id: UUID, data: LlmUpdateRequest, updated_by: str) -> Llm:
        """Apply the edit; marking this row active clears every other in the same transaction."""
        internal = LlmUpdateInternal(**data.model_dump(exclude_unset=True), updated_by=updated_by)
        async with self.session.begin():
            llm = await self.llm_repository.update(llm_id, internal)
            if llm is None:
                raise NotFoundError(llm_id)
            _require_token_when_active(llm)
            if llm.active:
                await self.llm_repository.update_inactive_except(llm.id, updated_by)
            return llm

    async def delete_llm(self, llm_id: UUID) -> None:
        async with self.session.begin():
            if not await self.llm_repository.delete(llm_id):
                raise NotFoundError(llm_id)


# ============================================================
# Functions
# ============================================================


def _require_token_when_active(llm: Llm) -> None:
    """Refuse an active hosted row with no key - inside the write's transaction, so it rolls back.

    Measured: a Sonnet 4.6 row was switched on with no token while the key sat
    on the Sonnet 5.5 row beside it, and every chat turn then failed.
    """
    if llm.active and llm.provider in HOSTED_WIRE_FORMATS and llm.api_token is None:
        raise LlmConfigurationError(
            f"{llm.code} is a {llm.provider} model and cannot be active without an API token",
            LLM_KEY_REQUIRED_CODE,
        )
