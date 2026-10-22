/**
 * Library service — one function per backend endpoint, no more.
 *
 * The title reads, and the chat: its turns, their stop, the reports a turn
 * hands off and the conversations it files. Nothing writes a title - the
 * derived table is written by the derive job, not by a request.
 */

import { api } from '@/lib/api/client'
import { LIBRARY_ENDPOINTS } from '@/lib/api/endpoints'
import type { OkResponse, Page } from '@/types/api'
import type {
  AgentChatAskRequest,
  AgentChatConversationListParams,
  AgentChatConversationRow,
  AgentChatExportRequest,
  AgentChatHistory,
  AgentChatReport,
  AgentRunUpdateRequest,
} from '@/types/agent'
import type {
  LibraryTitle,
  LibraryTitleDetail,
  LibraryTitleFacets,
  LibraryTitleListParams,
} from '@/types/library'

export const libraryService = {
  listTitles: (params: LibraryTitleListParams) =>
    api.get<Page<LibraryTitle>>(LIBRARY_ENDPOINTS.TITLE_LIST, { params }),

  titleFacets: () => api.get<LibraryTitleFacets>(LIBRARY_ENDPOINTS.TITLE_FACETS),

  getTitle: (id: string) => api.get<LibraryTitleDetail>(LIBRARY_ENDPOINTS.TITLE_DETAIL(id)),

  /** One turn of chat, as the events arrive; the signal is what stops it early. */
  chat: (data: AgentChatAskRequest, signal?: AbortSignal) =>
    api.stream(LIBRARY_ENDPOINTS.CHAT, data, signal),

  /** A running turn taken up again by its id: every event so far, then each as it lands. */
  followChatTurn: (id: string, signal?: AbortSignal) =>
    api.stream(LIBRARY_ENDPOINTS.CHAT_TURN(id), undefined, signal, 'GET'),

  /** Stop a running turn on the server; it files the question with a stopped answer. */
  stopChatTurn: (id: string) => api.delete<OkResponse>(LIBRARY_ENDPOINTS.CHAT_TURN(id)),

  /** A report a turn handed off: the run and the steps it took. */
  getChatReport: (id: string) => api.get<AgentChatReport>(LIBRARY_ENDPOINTS.CHAT_REPORT(id)),

  /** The reader's own conversations, the one that moved last first. */
  listChatConversations: (params: AgentChatConversationListParams, signal?: AbortSignal) =>
    api.get<Page<AgentChatConversationRow>>(LIBRARY_ENDPOINTS.CHAT_CONVERSATIONS, { params, signal }),

  /** One conversation's history row by the client's key (`?c=`) - one past the pages read. */
  getChatConversationByKey: (key: string, signal?: AbortSignal) =>
    api.get<AgentChatConversationRow>(LIBRARY_ENDPOINTS.CHAT_CONVERSATION_BY_KEY(key), { signal }),

  /** One conversation's transcript: prose, screens with their data, reports started. */
  getChatConversation: (id: string) =>
    api.get<AgentChatHistory>(LIBRARY_ENDPOINTS.CHAT_CONVERSATION(id)),

  /** Forget a conversation - the agent's rows, never a derived library row. */
  removeChatConversation: (id: string) =>
    api.delete<OkResponse>(LIBRARY_ENDPOINTS.CHAT_CONVERSATION(id)),

  /**
   * Stop a report still waiting or working. A write, but to the report's
   * `agent_run` row - never to a derived library row.
   */
  stopChatReport: (id: string, data: AgentRunUpdateRequest) =>
    api.patch<AgentChatReport>(LIBRARY_ENDPOINTS.CHAT_REPORT(id), data),

  /**
   * A table's whole result as an Excel workbook, named by the server for its
   * rows (`서지_20261005.xlsx`). The server reads every row before it answers.
   */
  exportChatResult: (data: AgentChatExportRequest) => api.download(LIBRARY_ENDPOINTS.CHAT_EXPORTS, data),
}
