/**
 * Library query hooks — the caching half of the library domain.
 *
 * Queries, the chat's stream, and the chat's own writes: a report's stop, a
 * conversation's delete, a table's export. The title rows change when the
 * nightly derive job runs, not when a user clicks, and a report changes when
 * the runner writes it. That is also why the staleness is `REALTIME`: no write
 * on this side can cut a cache window short, so the query refetches on mount
 * and focus, and the toolbar's refresh covers the reader who knows a rebuild
 * just ran (`check-frontend-api-layer`).
 */

import { useCallback, useEffect, useRef } from 'react'
import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { QUERY_STALE_TIME } from '@/lib/api/queryDefaults'
import {
  libraryChatConversationKeys,
  libraryChatReportKeys,
  libraryTitleKeys,
} from '@/lib/api/queryKeys'
import { NETWORK_ERROR_CODE, toApiError } from '@/lib/api/errors'
import { libraryService } from '@/lib/api/services/library.service'
import type { ServerSentEvent } from '@/lib/api/client'
import type { Page } from '@/types/api'
import type {
  AgentChatConversationListParams,
  AgentChatConversationRow,
  AgentChatEndEvent,
  AgentChatErrorEvent,
  AgentChatExportRequest,
  AgentChatHistory,
  AgentChatPatchEvent,
  AgentChatReport,
  AgentChatRunEvent,
  AgentChatStepEvent,
  AgentChatTurnEvent,
  AgentRunStatus,
} from '@/types/agent'
import type { LibraryTitleListParams } from '@/types/library'

export function useLibraryTitleList(params: LibraryTitleListParams) {
  return useQuery({
    queryKey: libraryTitleKeys.list(params),
    queryFn: () => libraryService.listTitles(params),
    staleTime: QUERY_STALE_TIME.REALTIME,
    placeholderData: (previous) => previous,
  })
}

/** The subject and language selects' options - the table's own values, keyed with a discriminator. */
export function useLibraryTitleFacets() {
  return useQuery({
    queryKey: libraryTitleKeys.list({ facets: true }),
    queryFn: () => libraryService.titleFacets(),
    staleTime: QUERY_STALE_TIME.REALTIME,
  })
}

/** One title with the other editions under its author; `null` fetches nothing. */
export function useLibraryTitle(id: string | null) {
  return useQuery({
    queryKey: libraryTitleKeys.detail(id ?? ''),
    queryFn: () => libraryService.getTitle(id ?? ''),
    enabled: id !== null,
    staleTime: QUERY_STALE_TIME.REALTIME,
  })
}

/**
 * The chat's turns, streamed - the transport, and nothing about the transcript.
 *
 * A hook rather than a query: there is nothing to cache. The answer arrives
 * as server-sent `patch` events that build the screen (`libraryService.chat`),
 * and what a cache would hold is a conversation the server does not keep
 * either.
 *
 * **One subscription per conversation.** The server runs one turn per
 * conversation at a time and any number of conversations at once, so the tab
 * does too: a slot is keyed by the conversation, and the answer it writes to
 * (`target`) is handed back with every piece - the caller decides where it
 * lands, because the transcript belongs to the provider
 * (`ChatConversationsProvider`). Measured with one slot for the whole tab:
 * any other conversation's composer showed the stop and refused to send, and
 * the stop pressed there stopped the turn of the first.
 *
 * Every turn ends on an event: `end` carries the screen's words - the
 * transcript's text - and `error` a code the caller words, the reader's stop
 * included (`agent_turn_stopped`, said to every subscriber). A stream that
 * simply stopped could not be told from a lost network, which is why the
 * server never ends one that way.
 *
 * The turn runs on the server past this stream: `turn` says its id and how
 * long it has run first, `follow` takes one up again after a reload, `stop`
 * asks the server to stop the turn and lets the stream end on the stop, and
 * `detach` drops the subscription alone (the network went away; the turn goes
 * on, and is followed again when it comes back).
 */
export function useLibraryChat(handlers: {
  /** The server's id of the turn and how long it has run - what a stop names and the seconds count from. */
  onTurn: (target: string, turn: AgentChatTurnEvent) => void
  onPatch: (target: string, patch: AgentChatPatchEvent) => void
  /** A long analysis went to a background report; the id is what to follow. */
  onRun: (target: string, agentRunId: string) => void
  /** What the turn turned to between patches - its progress line. */
  onStep: (target: string, step: AgentChatStepEvent) => void
  onEnd: (target: string, text: string) => void
  onFailure: (target: string, code: string) => void
}) {
  const queryClient = useQueryClient()
  /** The subscriptions in flight, by conversation - an abort is not a render. */
  const slots = useRef(new Map<string, ChatSlot>())
  /**
   * The caller's handlers as of the last render. A ref because a stream runs
   * across many renders: closing over the handlers would write a turn's
   * patches through the callbacks of the render that started it.
   */
  const latest = useRef(handlers)
  useEffect(() => {
    latest.current = handlers
  })

  // A subscription in flight outlives the screen otherwise: the socket stays open.
  useEffect(() => {
    const open = slots.current
    return () => {
      for (const slot of open.values()) slot.controller.abort()
    }
  }, [])

  const consume = useCallback(
    async (
      conversationId: string,
      target: string,
      open: (signal: AbortSignal) => AsyncGenerator<ServerSentEvent>,
    ) => {
      if (slots.current.has(conversationId)) return
      const slot: ChatSlot = { controller: new AbortController(), turnKey: null, stopping: false }
      slots.current.set(conversationId, slot)
      const { signal } = slot.controller
      try {
        // A stream that closes with neither `end` nor `error` was cut - a
        // server restart loses the turn and writes nothing more. It is a
        // transport failure, worded as one.
        let settled = false
        for await (const event of open(signal)) {
          if (event.event === 'turn') {
            const turn = event.data as AgentChatTurnEvent
            slot.turnKey = turn.turn_key
            latest.current.onTurn(target, turn)
            // A stop asked before the turn had an id is sent now.
            if (slot.stopping) stopTurn(slot, turn.turn_key)
            // The server opened the conversation as the turn started: read the
            // list now, so the row - and its running turn - is there while the
            // turn runs, not only once it ends. Polling keeps it until then.
            void queryClient.invalidateQueries({ queryKey: libraryChatConversationKeys.lists() })
          }
          if (event.event === 'patch') latest.current.onPatch(target, event.data as AgentChatPatchEvent)
          if (event.event === 'run') latest.current.onRun(target, (event.data as AgentChatRunEvent).agent_run_id)
          if (event.event === 'step') latest.current.onStep(target, event.data as AgentChatStepEvent)
          if (event.event === 'end') latest.current.onEnd(target, (event.data as AgentChatEndEvent).text)
          if (event.event === 'error') {
            latest.current.onFailure(target, (event.data as AgentChatErrorEvent).code)
          }
          if (event.event === 'end' || event.event === 'error') settled = true
        }
        if (!settled && !signal.aborted) latest.current.onFailure(target, NETWORK_ERROR_CODE)
      } catch (error) {
        // An abort is the caller's own: a stop that outlived its grace, or a detach.
        if (!signal.aborted) latest.current.onFailure(target, toApiError(error).code)
      } finally {
        window.clearTimeout(slot.grace)
        slots.current.delete(conversationId)
        // The server filed the turn in the conversation - a new one is now a row
        // of the history, an old one moved to its top, and its transcript holds
        // it. That conversation's transcript alone is read again: measured with
        // every key invalidated, another conversation's answer ending blanked
        // the open one and threw its reader 250-300px.
        void queryClient.invalidateQueries({ queryKey: libraryChatConversationKeys.lists() })
        void queryClient.invalidateQueries({
          queryKey: libraryChatConversationKeys.details(),
          predicate: (query) => (query.state.data as AgentChatHistory | undefined)?.conversation.conversation_id === conversationId,
        })
      }
    },
    [queryClient],
  )

  const ask = useCallback(
    (conversationId: string, target: string, message: string) =>
      consume(conversationId, target, (signal) =>
        libraryService.chat({ conversation_id: conversationId, message }, signal),
      ),
    [consume],
  )

  const follow = useCallback(
    (conversationId: string, target: string, turnKey: string) =>
      consume(conversationId, target, (signal) => libraryService.followChatTurn(turnKey, signal)),
    [consume],
  )

  /**
   * Stops the conversation's turn: the server is asked, and the stream ends
   * on the stop it says to every subscriber. A turn with no id yet is stopped
   * as its id arrives; a turn this tab does not stream is stopped by the key
   * the history names. The subscription is dropped only if the stop is not
   * heard within `STOP_GRACE_MS`, or the server no longer holds the turn.
   */
  const stop = useCallback((conversationId: string, turnKey: string | null) => {
    const slot = slots.current.get(conversationId)
    if (slot === undefined) {
      if (turnKey !== null) void libraryService.stopChatTurn(turnKey).catch(() => undefined)
      return
    }
    if (slot.stopping) return
    slot.stopping = true
    slot.grace = window.setTimeout(() => slot.controller.abort(), STOP_GRACE_MS)
    if (slot.turnKey !== null) stopTurn(slot, slot.turnKey)
  }, [])

  /** Drops the conversation's subscription and leaves its turn running; answers the turn's id. */
  const detach = useCallback((conversationId: string): string | null => {
    const slot = slots.current.get(conversationId)
    if (slot === undefined) return null
    slot.controller.abort()
    return slot.turnKey
  }, [])

  return { ask, follow, stop, detach }
}

/** One conversation's subscription: its abort, the turn's id once said, and a stop asked of it. */
interface ChatSlot {
  controller: AbortController
  turnKey: string | null
  stopping: boolean
  grace?: number
}

/**
 * How long a stop waits for the server to say it before the subscription is
 * dropped: the stop files the question first, which takes milliseconds.
 */
const STOP_GRACE_MS = 5000

/** Asks the server to stop the turn; one it no longer holds ended on its own - the stream says how. */
function stopTurn(slot: ChatSlot, turnKey: string): void {
  void libraryService.stopChatTurn(turnKey).catch(() => slot.controller.abort())
}

/** WATCH: how often the history is read while a row moves outside this tab's own stream. */
export const ACTIVITY_POLL_MS = 5000

/** IDLE: how often it is read when nothing is known to move - to hear of a turn begun elsewhere. */
export const ACTIVITY_IDLE_POLL_MS = 30_000

/**
 * How long the same moving rows hold the list in WATCH. A turn ends in well
 * under this; one still "running" past it is orphaned or slow, and a 5s poll
 * on every screen for as long as it stays so was measured as the app's
 * loudest request.
 */
export const ACTIVITY_WATCH_WINDOW_MS = 120_000

/** How often a working report is asked again: a step lands every few seconds. */
export const REPORT_POLL_MS = 2000

/** The statuses a report is still moving in. */
const ACTIVE: readonly AgentRunStatus[] = ['QUEUED', 'RUNNING']

export function isActiveReport(report: AgentChatReport | undefined): boolean {
  return report !== undefined && ACTIVE.includes(report.run.status)
}

/**
 * A report a turn handed off, polled while it waits or works: the runner
 * writes it on the server, outside any request of this client. The history
 * is read again when it ends, so a row's dot moves with the report.
 */
export function useLibraryChatReport(id: string) {
  const queryClient = useQueryClient()
  const wasActive = useRef(false)
  return useQuery({
    queryKey: libraryChatReportKeys.detail(id),
    queryFn: () => libraryService.getChatReport(id),
    staleTime: QUERY_STALE_TIME.REALTIME,
    enabled: id !== '',
    refetchInterval: (query) => {
      const active = isActiveReport(query.state.data)
      // The report's ending moves its conversation's dots - the list, not any transcript.
      if (wasActive.current && !active) {
        void queryClient.invalidateQueries({ queryKey: libraryChatConversationKeys.lists() })
      }
      wasActive.current = active
      return active ? REPORT_POLL_MS : false
    },
  })
}

/** Stop a report; the answer is the report as the stop left it. */
export function useStopLibraryChatReport() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => libraryService.stopChatReport(id, { status: 'STOPPED' }),
    onSuccess: (report) =>
      queryClient.setQueryData(libraryChatReportKeys.detail(report.run.id), report),
  })
}

/**
 * A table's whole result as an Excel workbook, handed to the browser as a download.
 * An action verb: the file is the reader's, and no cached read changes.
 */
export function useExportLibraryChatResult() {
  return useMutation({
    mutationFn: (data: AgentChatExportRequest) => libraryService.exportChatResult(data),
  })
}

/**
 * The reader's conversations, the one that moved last first, each beside what
 * moves in it. REALTIME: every turn files a message, and the stream's end
 * invalidates the list.
 *
 * Polled from sign-in (the provider mounts) to sign-out, in two states:
 *
 * - **WATCH** (`ACTIVITY_POLL_MS`) while a row has a turn this tab does not
 *   stream, or a report at work - its ending must reach the dots in seconds;
 * - **IDLE** (`ACTIVITY_IDLE_POLL_MS`) otherwise - only to hear of a turn begun
 *   outside this tab, which nothing else would tell it of. Measured with no idle
 *   poll: a turn started and ended over the API while the dashboard was open was
 *   read once in 25s and drew neither dot.
 *
 * WATCH lasts `ACTIVITY_WATCH_WINDOW_MS` for one set of moving rows, then falls
 * back to IDLE until the set changes: a turn whose row never clears would
 * otherwise hold every screen at 5s.
 *
 * The turns this tab streams (`streamedTurnKeys`) do not hold the list in WATCH:
 * each stream's `turn` and `end` read the list themselves. A hidden tab pauses
 * the interval (React Query's default) and reads at once when shown again -
 * `refetchOnWindowFocus` is on here against the app default, because the dots
 * are what a reader looks for on coming back.
 */
export function useLibraryChatConversationList(
  params: AgentChatConversationListParams,
  streamedTurnKeys: ReadonlySet<string>,
) {
  // The moving rows WATCH began on, and when; read in the interval callback, never in render.
  const watched = useRef<{ rows: string; since: number } | null>(null)
  return useQuery({
    queryKey: libraryChatConversationKeys.list(params),
    queryFn: ({ signal }) => libraryService.listChatConversations(params, signal),
    staleTime: QUERY_STALE_TIME.REALTIME,
    placeholderData: (previous) => previous,
    refetchOnWindowFocus: true,
    refetchInterval: (query) => {
      const rows = movingRows(query.state.data, streamedTurnKeys)
      if (rows === '') {
        watched.current = null
        return ACTIVITY_IDLE_POLL_MS
      }
      if (watched.current?.rows !== rows) watched.current = { rows, since: Date.now() }
      return Date.now() - watched.current.since < ACTIVITY_WATCH_WINDOW_MS
        ? ACTIVITY_POLL_MS
        : ACTIVITY_IDLE_POLL_MS
    },
  })
}

/**
 * The rows that move - a report of it works or a turn runs that this tab does
 * not stream - as one comparable string, `''` when none does.
 */
function movingRows(page: Page<AgentChatConversationRow> | undefined, streamedTurnKeys: ReadonlySet<string>): string {
  if (page === undefined) return ''
  return page.items
    .filter(
      (row) =>
        row.activity.report_running ||
        (row.activity.running_turn_key !== null && !streamedTurnKeys.has(row.activity.running_turn_key)),
    )
    .map((row) => `${row.conversation.id}:${row.activity.running_turn_key ?? ''}:${String(row.activity.report_running)}`)
    .join(',')
}

/**
 * The history's older pages, read when the reader asks for them - `count`
 * pages of `size` after the first. Not polled: a conversation that moves goes
 * to the top, which is the first page's, and the stream's end reads every page
 * again. Measured before: the history stopped at fifty with nothing to say
 * that more were there.
 */
export function useLibraryChatOlderConversations(count: number, size: number) {
  // fan-out-ok: one request per page the reader asked for, not per row - the list endpoint pages at most 100.
  return useQueries({
    queries: Array.from({ length: count }, (_, index) => {
      const params = { offset: (index + 1) * size, limit: size }
      return {
        queryKey: libraryChatConversationKeys.list(params),
        queryFn: ({ signal }: { signal: AbortSignal }) => libraryService.listChatConversations(params, signal),
        staleTime: QUERY_STALE_TIME.REALTIME,
      }
    }),
  })
}

/**
 * The history row a key names when no page read lists it - a link to a
 * conversation past the first page, or reloaded there. Keyed among the lists,
 * so every read of the history (a turn's end) reads its activity again; a key
 * nobody started is a 404, not retried. Measured before: such a link opened a
 * writable empty conversation, and what was typed went into a new one.
 */
export function useLibraryChatConversationByKey(key: string | null) {
  return useQuery({
    queryKey: libraryChatConversationKeys.list({ conversation_key: key }),
    queryFn: ({ signal }) => libraryService.getChatConversationByKey(key ?? '', signal),
    staleTime: QUERY_STALE_TIME.REALTIME,
    enabled: key !== null,
  })
}

/** One saved conversation's transcript, read when the history opens it. */
export function useLibraryChatHistory(id: string | null) {
  return useQuery({
    queryKey: libraryChatConversationKeys.detail(id ?? ''),
    queryFn: () => libraryService.getChatConversation(id ?? ''),
    staleTime: QUERY_STALE_TIME.REALTIME,
    enabled: id !== null,
  })
}

/**
 * Forget a conversation; the history is read again without it, and its
 * transcript is dropped rather than read - the id is gone, and every other
 * transcript is as it was.
 */
export function useDeleteLibraryChatConversation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => libraryService.removeChatConversation(id),
    onMutate: (id: string) => queryClient.cancelQueries({ queryKey: libraryChatConversationKeys.detail(id) }),
    onSuccess: (_, id) => {
      queryClient.removeQueries({ queryKey: libraryChatConversationKeys.detail(id) })
      return queryClient.invalidateQueries({ queryKey: libraryChatConversationKeys.lists() })
    },
  })
}
