# ============================================================
# Imports
# ============================================================

from __future__ import annotations

from typing import Annotated

from fastapi import Depends

from app.dependencies.core import SessionDep
from app.services.agent.conversation import AgentConversationService
from app.services.agent.prompt import AgentPromptService
from app.services.agent.run import AgentRunService
from app.services.batch.run import BatchRunService
from app.services.batch.schedule import BatchScheduleService
from app.services.batch.step import BatchStepService
from app.services.component import ComponentService
from app.services.integration.call import IntegrationCallService
from app.services.integration.operation import IntegrationOperationService
from app.services.integration.provider import IntegrationProviderService
from app.services.integration.secret import IntegrationSecretService
from app.services.library.holding import LibraryHoldingService
from app.services.library.relation import LibraryRelationService
from app.services.library.title import LibraryTitleService
from app.services.library.title_shortage import LibraryTitleShortageService
from app.services.llm import LlmService
from app.services.refresh import RefreshService
from app.services.user import UserService


# ============================================================
# Functions
# ============================================================


def get_batch_step_service(session: SessionDep) -> BatchStepService:
    return BatchStepService(session)


def get_batch_run_service(session: SessionDep) -> BatchRunService:
    return BatchRunService(session)


def get_batch_schedule_service(session: SessionDep) -> BatchScheduleService:
    return BatchScheduleService(session)


def get_library_title_service(session: SessionDep) -> LibraryTitleService:
    return LibraryTitleService(session)


def get_library_holding_service(session: SessionDep) -> LibraryHoldingService:
    return LibraryHoldingService(session)


def get_library_title_shortage_service(session: SessionDep) -> LibraryTitleShortageService:
    return LibraryTitleShortageService(session)


def get_library_relation_service(session: SessionDep) -> LibraryRelationService:
    return LibraryRelationService(session)


def get_llm_service(session: SessionDep) -> LlmService:
    return LlmService(session)


def get_component_service(session: SessionDep) -> ComponentService:
    return ComponentService(session)


def get_agent_conversation_service(session: SessionDep) -> AgentConversationService:
    return AgentConversationService(session)


def get_agent_prompt_service(session: SessionDep) -> AgentPromptService:
    return AgentPromptService(session)


def get_agent_run_service(session: SessionDep) -> AgentRunService:
    return AgentRunService(session)


def get_integration_provider_service(session: SessionDep) -> IntegrationProviderService:
    return IntegrationProviderService(session)


def get_integration_call_service(session: SessionDep) -> IntegrationCallService:
    return IntegrationCallService(session)


def get_integration_secret_service(session: SessionDep) -> IntegrationSecretService:
    return IntegrationSecretService(session)


def get_integration_operation_service(session: SessionDep) -> IntegrationOperationService:
    return IntegrationOperationService(session)


def get_refresh_service(session: SessionDep) -> RefreshService:
    return RefreshService(session)


def get_user_service(session: SessionDep) -> UserService:
    return UserService(session)


# ============================================================
# Dependencies
# ============================================================

BatchRunServiceDep = Annotated[BatchRunService, Depends(get_batch_run_service)]
BatchScheduleServiceDep = Annotated[BatchScheduleService, Depends(get_batch_schedule_service)]
BatchStepServiceDep = Annotated[BatchStepService, Depends(get_batch_step_service)]
IntegrationProviderServiceDep = Annotated[
    IntegrationProviderService, Depends(get_integration_provider_service)
]
IntegrationCallServiceDep = Annotated[IntegrationCallService, Depends(get_integration_call_service)]
IntegrationSecretServiceDep = Annotated[
    IntegrationSecretService, Depends(get_integration_secret_service)
]
IntegrationOperationServiceDep = Annotated[
    IntegrationOperationService, Depends(get_integration_operation_service)
]
RefreshServiceDep = Annotated[RefreshService, Depends(get_refresh_service)]
UserServiceDep = Annotated[UserService, Depends(get_user_service)]
LibraryTitleServiceDep = Annotated[LibraryTitleService, Depends(get_library_title_service)]
LibraryHoldingServiceDep = Annotated[LibraryHoldingService, Depends(get_library_holding_service)]
LibraryTitleShortageServiceDep = Annotated[
    LibraryTitleShortageService, Depends(get_library_title_shortage_service)
]
LibraryRelationServiceDep = Annotated[LibraryRelationService, Depends(get_library_relation_service)]
LlmServiceDep = Annotated[LlmService, Depends(get_llm_service)]
ComponentServiceDep = Annotated[ComponentService, Depends(get_component_service)]
AgentConversationServiceDep = Annotated[
    AgentConversationService, Depends(get_agent_conversation_service)
]
AgentPromptServiceDep = Annotated[AgentPromptService, Depends(get_agent_prompt_service)]
AgentRunServiceDep = Annotated[AgentRunService, Depends(get_agent_run_service)]
