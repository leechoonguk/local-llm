/**
 * The conversations the nav lists and the chat screen shows.
 *
 * Two components need the same facts and neither owns the other: the sidebar
 * lists the conversations and starts a new one, the screen renders the open
 * one's transcript. So they live here, above both, the way the session does
 * (`auth/AuthProvider`).
 *
 * **The conversation is the server's.** Every turn that ends is filed in the
 * reader's conversation (`agent_conversation` / `agent_message`), so the
 * history is the server's list and a saved conversation opens from its
 * transcript - screens with the data they bound, the reports it
 * started - after a reload as before it. What this tab holds is the turns it
 * has shown since, keyed by conversation (`Held`): the ones being streamed,
 * and a new conversation until its first turn is filed. **A held copy never
 * shadows a fresher transcript**: once its stream has ended and the server's
 * transcript, read after that, holds at least as many messages, the
 * transcript is drawn and the copy dropped. Measured before: a copy kept
 * forever drew a question and its answer twice, under the transcript that
 * already held them.
 *
 * An answer is a json-render screen: `patch` events build the open turn's
 * spec - `/state/*` into its state, where a bound tool's result lands,
 * everything else into its elements. A turn that failed, and an answer
 * stored as words before answers were screens, draw as a screen of one
 * sentence too (`sentenceSpec`). A `run` event hands the turn a background
 * report to follow, which outlives the stream.
 *
 * **A turn outlives the tab.** The turn is the server's (`TurnRunner`): the
 * stream's first event, `turn`, is the id a stop names and a reload follows.
 * When the open conversation's list row says a turn is running, this tab is
 * not streaming it, and the transcript holds nothing filed since it began
 * (`started_at` - the row may be older than the transcript), the
 * question and an empty answer are appended to the saved transcript and the
 * turn is `follow`ed from its first event. **Each conversation is busy on its
 * own**: one subscription per conversation (`useLibraryChat`), so a turn running
 * in one never holds another's composer, and the stop stops the open one's. The
 * dots the nav and the history rows draw come from each row's `activity`
 * (a turn or a report at work, when it last settled) against `seen` - the
 * `settled_at` last open on the chat screen, in localStorage - and clear
 * while the screen is attending to that conversation.
 */

import { createContext, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { applySpecStreamPatch } from '@json-render/core'
import {
  useDeleteLibraryChatConversation,
  useLibraryChat,
  useLibraryChatConversationByKey,
  useLibraryChatConversationList,
  useLibraryChatHistory,
  useLibraryChatOlderConversations,
} from '@/lib/api/hooks/useLibrary'
import { NETWORK_ERROR_CODE, toApiError } from '@/lib/api/errors'
import { sentenceSpec, storedSpec } from '@/components/agent-ui/stored'
import { readSeen, writeSeen } from '@/components/chat/seen'
import { isMinted, writeMinted } from '@/components/chat/minted'
import type { Seen } from '@/components/chat/seen'
import { randomId } from '@/utils/randomId'
import type { AgentSpec } from '@/types/component'
import type {
  AgentChatConversation,
  AgentChatConversationRow,
  AgentChatHistory,
  AgentChatPatchEvent,
  AgentChatTurn,
} from '@/types/agent'

/** Where a patch's path puts it: a turn's state holds what `/state/*` names. */
const STATE_PREFIX = '/state'

/** How many conversations a page of the history lists — the first is polled, older ones read as the list scrolls near its end. */
const HISTORY_SIZE = 50

/**
 * The code a stopped answer is filed under and a stop is said with (the
 * server's `TURN_STOPPED_CODE`): drawn as the stop it was, not as a failure.
 */
const TURN_STOPPED_CODE = 'agent_turn_stopped'

/** A followed turn the server no longer holds: it ended and was filed while this tab was away. */
const NOT_FOUND_CODE = 'not_found'

/** A key no conversation of the reader's has - deleted, mistyped, or another reader's. */
const NOT_FOUND_STATUS = 404

/** A 401 the refresh could not avert - the session is over, not the question wrong. */
const AUTHENTICATION_FAILED_CODE = 'authentication_failed'

/** A send that never became a turn: the words it asked and why, for the composer to give back. */
export interface Refusal {
  message: string
  sentence: string
}

export interface ChatConversationsValue {
  /** The saved conversations, the one that moved last first, and one being started. */
  conversations: AgentChatConversation[]
  activeId: string
  /** The open conversation's transcript, which is what the screen renders. */
  turns: AgentChatTurn[]
  /** Whether the open conversation's transcript is not known yet - never read, or its row not listed yet. */
  loading: boolean
  /** Whether the history list has not been read yet. */
  historyLoading: boolean
  /** The open key names no conversation of the reader's: nothing to show, nothing to send under it. */
  missing: boolean
  /** Whether the open conversation has a turn running - here or anywhere - so it takes no question. */
  streaming: boolean
  /** A stop of the open conversation's turn was asked and not yet said by the server. */
  stopping: boolean
  /** What the nav's one dot says: a turn or a report at work anywhere. */
  activity: { running: boolean }
  /** The open conversation's last send the server never took, until the next send. */
  refusal: Refusal | null
  /**
   * Asks, unless the question is empty or the open conversation's turn is
   * running - false when it was refused, so the composer keeps the words.
   */
  send: (message: string) => boolean
  /** Stops the open conversation's turn - never another's. */
  stop: () => void
  /**
   * Opens the conversation an id names - a saved one, or a new empty one for
   * an id nobody has used. The chat screen calls it from its URL (`?c=`),
   * which is the one place the open conversation is decided.
   */
  select: (id: string) => void
  /**
   * A new conversation's id - one this tab made, so it is never looked up as
   * a link: it is empty until its first question, not missing.
   */
  start: () => string
  /** Forgets a saved conversation; which one opens next is the caller's to say. */
  remove: (conversation: AgentChatConversation) => void
  /**
   * Whether the chat screen is on and showing the open conversation - the only
   * time an ending counts as seen.
   */
  attend: (watching: boolean) => void
  /** The history's older pages: whether there are more, one being read, one that failed, and the ask (a retry when one failed). */
  older: { more: boolean; loading: boolean; failed: boolean; total: number; load: () => void }
}

/**
 * A conversation's turns as this tab holds them, and when its last stream
 * ended (`Date.now()`), null while one streams - a transcript read after it
 * may replace the copy.
 */
interface Held {
  turns: AgentChatTurn[]
  settledAt: number | null
}

/** A subscription the network took away, to follow again when it comes back. */
interface Detached {
  answerId: string
  turnKey: string | null
}

export const ChatConversationsContext = createContext<ChatConversationsValue | null>(null)

export default function ChatConversationsProvider({
  children,
  /** How a server's failure code reads — the screen's locale, not this layer's. */
  failureSentence,
}: {
  children: ReactNode
  failureSentence: (code: string) => string
}) {
  const { t } = useTranslation('chat')
  const [held, setHeld] = useState<Record<string, Held>>({})
  // The ids this tab made for new conversations (`minted.ts`): an empty one is
  // new, not a link to look up - after a reload too.
  const [activeId, setActiveId] = useState<string>(() => {
    const id = randomId()
    writeMinted(id)
    return id
  })
  const [seen, setSeen] = useState<Seen>(readSeen)
  const [attending, setAttending] = useState(false)
  // The turns whose stream this tab saw end - the list goes on naming a turn
  // that just ended as running until it is read again, and the composer would
  // stay held until then (measured: 5.5s of a stop button after the stop).
  const [ended, setEnded] = useState<ReadonlySet<string>>(() => new Set())
  const [refusals, setRefusals] = useState<Record<string, Refusal>>({})
  const [olderPages, setOlderPages] = useState(0)
  const detached = useRef(new Map<string, Detached>())

  // The conversations with a turn streaming here, and those turns' server keys:
  // each stream says when it ends, so the list poll does not watch them as well.
  const streamingIds = useMemo(
    () => new Set(Object.entries(held).filter(([, own]) => own.turns.some((turn) => turn.streaming)).map(([id]) => id)),
    [held],
  )
  const streamedTurnKeys = useMemo(
    () =>
      new Set(
        Object.values(held)
          .flatMap((own) => own.turns)
          .filter((turn) => turn.streaming && turn.turnId !== null)
          .map((turn) => turn.turnId ?? ''),
      ),
    [held],
  )
  const listQuery = useLibraryChatConversationList({ offset: 0, limit: HISTORY_SIZE }, streamedTurnKeys)
  const olderQueries = useLibraryChatOlderConversations(olderPages, HISTORY_SIZE)
  const paged = useMemo(() => {
    // A row that moved between two pages' reads is listed once, where it is newest.
    const rows = [...(listQuery.data?.items ?? []), ...olderQueries.flatMap((query) => query.data?.items ?? [])]
    const listed = new Set<string>()
    return rows.filter((row) => !listed.has(row.conversation.id) && listed.add(row.conversation.id) !== undefined)
  }, [listQuery.data, olderQueries])
  // A key the pages read do not list - a link past the first page, a reload
  // there - is asked for by itself, once the first page is in; a key this tab
  // made is a new conversation and asks nothing.
  const lookupKey =
    listQuery.data !== undefined &&
    !isMinted(activeId) &&
    !paged.some((row) => row.conversation.conversation_id === activeId)
      ? activeId
      : null
  const byKey = useLibraryChatConversationByKey(lookupKey)
  const found = lookupKey === null ? undefined : byKey.data
  const missing = lookupKey !== null && byKey.isError && toApiError(byKey.error).status === NOT_FOUND_STATUS
  // Listed after the pages, so the page that holds it, once read, places it.
  const saved = useMemo(() => (found === undefined ? paged : [...paged, found]), [paged, found])
  const activeSaved = saved.find((row) => row.conversation.conversation_id === activeId)
  // Read whenever the open conversation is saved, held copy or not: the copy
  // gives way to it once it holds what the copy shows.
  const historyQuery = useLibraryChatHistory(activeSaved?.conversation.id ?? null)
  // confirm-ok: the provider hands `remove` to the chat screen, which asks with a ConfirmDialog.
  const deleteMutation = useDeleteLibraryChatConversation()

  const savedTurns = useMemo(
    () => (historyQuery.data === undefined ? [] : turnsOf(historyQuery.data, failureSentence)),
    [historyQuery.data, failureSentence],
  )
  const own = held[activeId]
  const covered =
    own !== undefined &&
    own.settledAt !== null &&
    historyQuery.data !== undefined &&
    historyQuery.dataUpdatedAt > own.settledAt &&
    historyQuery.data.messages.length >= own.turns.length
  // The transcript drawn under the copy's ids: the same turns, so nothing on
  // screen is mounted again when one gives way to the other.
  const baseTurns = useMemo(
    () => (own === undefined ? savedTurns : covered ? aliased(savedTurns, own.turns) : own.turns),
    [own, covered, savedTurns],
  )
  const openAnswer = own?.turns.find((turn) => turn.streaming)
  // A turn the server is running is not to be sent over, even before this tab
  // has taken it up - unless this tab saw it end, or the transcript already
  // holds it (the list was read a moment before it ended: measured, 2.6s of a
  // stop button on a conversation whose answer was on screen). Another
  // conversation's turn holds nothing here.
  const listedKey = activeSaved?.activity.running_turn_key ?? null
  const runningKey =
    listedKey !== null &&
    !ended.has(listedKey) &&
    !(historyQuery.data !== undefined && filedSince(historyQuery.data, activeSaved?.activity.started_at ?? null))
      ? listedKey
      : null
  const busy = openAnswer !== undefined || runningKey !== null
  // A turn running elsewhere is drawn in the same render that reads the
  // transcript - its question and a working answer, under the ids the
  // subscription will write to - not one commit later: measured, an empty
  // screen and a blank frame came before it.
  const takingUp = runningKey !== null && openAnswer === undefined && historyQuery.data !== undefined
  const runningQuestion = activeSaved?.activity.running_question ?? ''
  const runningSince = activeSaved?.activity.started_at ?? null
  const turns = useMemo(
    () =>
      !takingUp || runningKey === null
        ? baseTurns
        : [
            ...baseTurns,
            askedTurn(runningKey, runningQuestion),
            answerTurn(runningKey, runningSince === null ? undefined : Date.parse(runningSince)),
          ],
    [takingUp, runningKey, baseTurns, runningQuestion, runningSince],
  )

  /** How a failure reads: the transport's own codes in the chat's words, a server's through the locale. */
  const word = useCallback(
    (code: string) => {
      if (code === NETWORK_ERROR_CODE) return t(navigator.onLine ? 'failure.network' : 'failure.offline')
      if (code === AUTHENTICATION_FAILED_CODE) return t('failure.session')
      return failureSentence(code)
    },
    [t, failureSentence],
  )

  const writeTurn = useCallback((turnId: string, change: (turn: AgentChatTurn) => AgentChatTurn) => {
    setHeld((previous) =>
      Object.fromEntries(
        Object.entries(previous).map(([id, holding]) => [
          id,
          holding.turns.some((turn) => turn.id === turnId)
            ? { ...holding, turns: holding.turns.map((turn) => (turn.id === turnId ? change(turn) : turn)) }
            : holding,
        ]),
      ),
    )
  }, [])

  /** The held turn an answer id names, and its conversation - read off the latest holdings. */
  const latestHeld = useRef(held)
  useEffect(() => {
    latestHeld.current = held
  })
  const locate = useCallback((answerId: string): { conversationId: string; turn: AgentChatTurn } | null => {
    for (const [conversationId, holding] of Object.entries(latestHeld.current)) {
      const turn = holding.turns.find((candidate) => candidate.id === answerId)
      if (turn !== undefined) return { conversationId, turn }
    }
    return null
  }, [])

  const markEnded = useCallback((turnKey: string | null) => {
    if (turnKey !== null) setEnded((previous) => new Set(previous).add(turnKey))
  }, [])

  const markSeen = useCallback((id: string, settledAt: string) => {
    setSeen((previous) => {
      // Stored first: a baseline written while the screen sat on a
      // conversation is in storage before it is in this state.
      const next = { ...readSeen(), ...previous, [id]: settledAt }
      writeSeen(next)
      return next
    })
  }, [])

  // The turns being taken up, by the answer id they will draw as: the
  // question the history named and the transcript they go after.
  const taking = useRef(
    new Map<string, { conversationId: string; turnKey: string; question: string; before: AgentChatTurn[] }>(),
  )

  const chat = useLibraryChat({
    onTurn: (answerId, { turn_key: turnKey, duration_ms: elapsedMs }) => {
      const startedAt = Date.now() - elapsedMs
      const taken = taking.current.get(answerId)
      if (taken !== undefined) {
        taking.current.delete(answerId)
        const resumed: AgentChatTurn[] = [...taken.before, askedTurn(turnKey, taken.question), answerTurn(turnKey, startedAt)]
        setHeld((previous) => ({ ...previous, [taken.conversationId]: { turns: resumed, settledAt: null } }))
        return
      }
      writeTurn(answerId, (turn) => ({ ...turn, turnId: turnKey, startedAt }))
    },
    onPatch: (answerId, patch) => {
      writeTurn(answerId, (turn) => ({ ...turn, spec: patched(turn.spec, patch) }))
    },
    onRun: (answerId, agentRunId) => {
      writeTurn(answerId, (turn) => ({ ...turn, agentRunId }))
    },
    onStep: (answerId, { phase }) => {
      writeTurn(answerId, (turn) => ({ ...turn, phase }))
    },
    onEnd: (answerId, text) => {
      markEnded(locate(answerId)?.turn.turnId ?? null)
      writeTurn(answerId, (turn) => ({ ...turn, text, streaming: false, stopped: false }))
    },
    onFailure: (answerId, code) => {
      const found = locate(answerId)
      if (found === null) {
        // A turn taken up that never said it was there: it ended and was filed
        // (`not_found`) - the transcript holds it, and it is running no more.
        markEnded(taking.current.get(answerId)?.turnKey ?? null)
        return
      }
      const { conversationId, turn: answer } = found
      markEnded(answer.turnId)
      if (code === TURN_STOPPED_CODE) {
        // The stop, said by the server to every tab following the turn - this
        // one's or another's: what arrived stays, under the stop's mark.
        writeTurn(answerId, (turn) => ({ ...turn, streaming: false, stopped: true }))
        return
      }
      if (answer.turnId === null) {
        // Never a turn: the server refused the question (or never heard it).
        // The pair leaves the transcript, the words go back to the composer.
        setHeld((previous) => {
          const holding = previous[conversationId]
          if (holding === undefined) return previous
          const at = holding.turns.findIndex((turn) => turn.id === answerId)
          const kept = holding.turns.filter((_, index) => index !== at && index !== at - 1)
          return { ...previous, [conversationId]: { ...holding, turns: kept } }
        })
        const question = latestHeld.current[conversationId]?.turns.find(
          (_, index, all) => all[index + 1]?.id === answerId,
        )
        setRefusals((previous) => ({
          ...previous,
          [conversationId]: { message: question?.text ?? '', sentence: word(code) },
        }))
        return
      }
      if (code === NOT_FOUND_CODE) {
        // A followed turn that already ended and was filed: the transcript is
        // the record, read again as the stream ends and drawn once it holds it.
        writeTurn(answerId, (turn) => ({ ...turn, streaming: false }))
        return
      }
      const sentence = word(code)
      writeTurn(answerId, (turn) => ({
        ...turn,
        text: sentence,
        spec: sentenceSpec(sentence, 'error'),
        streaming: false,
        failed: true,
      }))
    },
  })

  const settle = useCallback((conversationId: string) => {
    // Whatever ended it — the end event, a failure, a stop — nothing of the
    // conversation is being written to, and a transcript read from now on may
    // replace the copy.
    setHeld((previous) => {
      const holding = previous[conversationId]
      if (holding === undefined) return previous
      return {
        ...previous,
        [conversationId]: {
          turns: holding.turns.map((turn) => (turn.streaming ? { ...turn, streaming: false } : turn)),
          settledAt: Date.now(),
        },
      }
    })
  }, [])


  const send = useCallback(
    (message: string) => {
      const asked = message.trim()
      if (asked === '' || busy || missing) return false
      if (!navigator.onLine) {
        // Nothing would reach the server: said at once, the words kept.
        setRefusals((previous) => ({ ...previous, [activeId]: { message: asked, sentence: t('failure.offline') } }))
        return false
      }
      setRefusals((previous) => Object.fromEntries(Object.entries(previous).filter(([id]) => id !== activeId)))
      const answerId = randomId()
      const asking: AgentChatTurn[] = [
        { id: randomId(), author: 'user', text: asked, streaming: false, spec: null, agentRunId: null, turnId: null, failed: false },
        { id: answerId, author: 'assistant', text: '', streaming: true, spec: null, agentRunId: null, turnId: null, failed: false, startedAt: Date.now() },
      ]
      // The conversation continues from what is on screen: the copy starts there.
      setHeld((previous) => ({ ...previous, [activeId]: { turns: [...turns, ...asking], settledAt: null } }))
      // The baseline the answer's ending will be compared with: what the
      // conversation settled at before this question, or nothing yet for a
      // new one - either way its ending moves past it and shows while the
      // reader is elsewhere.
      markSeen(activeId, activeSaved?.activity.settled_at ?? '')
      const conversationId = activeId
      // Asked in: the server's now, looked up like any link after a reload.
      writeMinted(conversationId, false)
      void chat.ask(conversationId, answerId, asked).finally(() => settle(conversationId))
      return true
    },
    [activeId, activeSaved, busy, missing, chat, settle, turns, markSeen, t],
  )

  // A turn running on the server for the open conversation that this tab is
  // not streaming: once the saved transcript is read, the question and an
  // empty answer go after it and the turn is followed from its first event -
  // once per id, and never a turn this tab saw end or whose exchange the
  // transcript already holds (filed after the turn began: the list was read
  // a moment before it ended).
  const runningActivity = historyQuery.data === undefined ? null : (activeSaved?.activity ?? null)
  const followed = useRef(new Set<string>())
  useEffect(() => {
    const key = runningActivity?.running_turn_key ?? null
    if (runningActivity === null || key === null || historyQuery.data === undefined) return
    if (ended.has(key) || followed.current.has(key) || streamingIds.has(activeId)) return
    if (filedSince(historyQuery.data, runningActivity.started_at)) return
    followed.current.add(key)
    const answerId = answerTurn(key, 0).id
    const conversationId = activeId
    // Held as the server says the turn is there (`turn`) - drawn already, from
    // the list's row; a turn that ended meanwhile answers `not_found` instead,
    // and nothing is drawn twice.
    taking.current.set(answerId, { conversationId, turnKey: key, question: runningActivity.running_question ?? '', before: baseTurns })
    void chat.follow(conversationId, answerId, key).finally(() => {
      taking.current.delete(answerId)
      settle(conversationId)
    })
  }, [runningActivity, historyQuery.data, activeId, ended, streamingIds, baseTurns, chat, settle])

  // The network going away leaves a stream that never ends: measured, a card
  // counting "35s" long after the tab went offline. Each subscription is
  // dropped and says so; back online, each turn is followed again from its
  // first event - or, ended meanwhile, read from the transcript.
  useEffect(() => {
    const offline = () => {
      for (const [conversationId, holding] of Object.entries(latestHeld.current)) {
        const answer = holding.turns.find((turn) => turn.streaming)
        if (answer === undefined) continue
        const turnKey = chat.detach(conversationId) ?? answer.turnId
        detached.current.set(conversationId, { answerId: answer.id, turnKey })
        const sentence = t('failure.disconnected')
        writeTurn(answer.id, (turn) => ({ ...turn, text: sentence, spec: sentenceSpec(sentence, 'error'), streaming: false, failed: true }))
      }
    }
    const online = () => {
      for (const [conversationId, { answerId, turnKey }] of detached.current) {
        detached.current.delete(conversationId)
        if (turnKey === null) continue
        writeTurn(answerId, (turn) => ({ ...turn, text: '', spec: null, streaming: true, failed: false }))
        setHeld((previous) =>
          previous[conversationId] === undefined
            ? previous
            : { ...previous, [conversationId]: { ...previous[conversationId], settledAt: null } },
        )
        void chat.follow(conversationId, answerId, turnKey).finally(() => settle(conversationId))
      }
    }
    window.addEventListener('offline', offline)
    window.addEventListener('online', online)
    return () => {
      window.removeEventListener('offline', offline)
      window.removeEventListener('online', online)
    }
  }, [chat, settle, t, writeTurn])

  // What the reader has read of the open conversation: while the screen is on
  // it and nothing of it is at work, its `settled_at` is written to storage
  // at once - a reload or a closed tab fires no leave event, and the next
  // load starts from storage. The state catches up when the reader leaves
  // (the screen going off, another conversation opening), read off a ref
  // because the leave is an event and the row it reads is the latest one.
  const latestActive = useRef(activeSaved)
  useEffect(() => {
    latestActive.current = activeSaved
  })
  // A conversation this tab has watched take shape gets an empty baseline, so
  // its ending draws the dot: one seen running with no baseline, or one that
  // appears in a list read after the first - begun in another tab or on another
  // device while this one was open. Rows of the first read are old and keep no
  // baseline, or every old conversation would carry a dot. Without the second
  // half a turn that started and ended between two idle polls (measured: 7s
  // against a 30s poll) was never seen at all. Adjusted while rendering, as React
  // derives state from a changed input - an effect would draw one frame without
  // it; storage follows in the effect below.
  const listData = listQuery.data
  const [baselinedFrom, setBaselinedFrom] = useState(listData)
  if (baselinedFrom !== listData) {
    setBaselinedFrom(listData)
    const before = new Set(baselinedFrom?.items.map((row) => row.conversation.conversation_id) ?? [])
    const watched = (listData?.items ?? [])
      .filter(
        (row) =>
          row.activity.running_turn_key !== null ||
          row.activity.report_running ||
          (baselinedFrom !== undefined && !before.has(row.conversation.conversation_id)),
      )
      .map((row) => row.conversation.conversation_id)
      .filter((id) => seen[id] === undefined)
    if (watched.length > 0) {
      setSeen((previous) => ({ ...previous, ...Object.fromEntries(watched.map((id) => [id, ''])) }))
    }
  }
  useEffect(() => {
    writeSeen({ ...readSeen(), ...seen })
  }, [seen])
  const attendedSettle =
    attending && activeSaved !== undefined && !streamingIds.has(activeId) ? settledOf(activeSaved) : null
  useEffect(() => {
    if (attendedSettle !== null && seen[activeId] !== attendedSettle) {
      writeSeen({ ...readSeen(), [activeId]: attendedSettle })
    }
  }, [attendedSettle, activeId, seen])
  const persistSeen = useCallback(() => {
    const row = latestActive.current
    if (row === undefined) return
    const settledAt = settledOf(row)
    if (settledAt !== null) markSeen(row.conversation.conversation_id, settledAt)
  }, [markSeen])
  const attend = useCallback(
    (watching: boolean) => {
      persistSeen()
      setAttending(watching)
    },
    [persistSeen],
  )
  const select = useCallback(
    (id: string) => {
      persistSeen()
      setActiveId(id)
    },
    [persistSeen],
  )
  const start = useCallback(() => {
    const id = randomId()
    writeMinted(id)
    return id
  }, [])

  const remove = useCallback(
    (conversation: AgentChatConversation) => {
      if (conversation.savedId === null) return
      deleteMutation.mutate(conversation.savedId)
      setHeld((previous) => Object.fromEntries(Object.entries(previous).filter(([id]) => id !== conversation.id)))
    },
    [deleteMutation],
  )

  // The stop names the open conversation's turn - the one this tab streams in
  // it, or the one the history says runs there - and nothing else.
  const stop = useCallback(() => {
    if (openAnswer !== undefined) {
      writeTurn(openAnswer.id, (turn) => ({ ...turn, stopped: true }))
      chat.stop(activeId, openAnswer.turnId)
      return
    }
    if (runningKey !== null) {
      markEnded(runningKey)
      chat.stop(activeId, runningKey)
    }
  }, [openAnswer, runningKey, activeId, chat, writeTurn, markEnded])

  const total = listQuery.data?.total ?? 0
  const olderLoading = olderQueries.some((query) => query.isFetching && query.data === undefined)
  const olderFailed = olderQueries.some((query) => query.isError)
  // One page at a time: an ask while a page is in flight is the same page, and
  // after a failure the ask is the retry of that page, not the next one.
  const loadOlder = useCallback(() => {
    if (olderLoading) return
    if (olderFailed) olderQueries.forEach((query) => query.isError && void query.refetch())
    else setOlderPages((pages) => pages + 1)
  }, [olderLoading, olderFailed, olderQueries])

  const value = useMemo<ChatConversationsValue>(() => {
    const listed = saved.map((row) => listedOf(row, activeId, streamingIds, seen, attending))
    // A conversation being started is listed from its first question until
    // the server's list, read again as its `turn` event arrives, carries it.
    const pending: AgentChatConversation[] = Object.entries(held)
      .filter(([id, holding]) => holding.turns.length > 0 && !saved.some((row) => row.conversation.conversation_id === id))
      .map(([id, holding]) => ({ id, title: holding.turns[0].text, savedId: null, updatedAt: null, running: streamingIds.has(id), runningTurnId: null, unseen: false }))
    const conversations = [...pending, ...listed]
    return {
      conversations,
      activeId,
      turns,
      // Only a transcript never read is loading: a refetch keeps what is on
      // screen (measured: every switch, even to a cached one, went content ->
      // blank -> content), and a conversation the list has not placed yet is
      // not empty - it is not known (measured: 0.6-0.8s of the empty state
      // and its chips before a linked conversation's transcript).
      loading:
        own === undefined &&
        (listQuery.isPending ||
          (lookupKey !== null && byKey.isPending) ||
          (activeSaved !== undefined && historyQuery.isPending)),
      historyLoading: listQuery.isPending,
      missing,
      streaming: busy,
      stopping: openAnswer?.stopped === true,
      refusal: refusals[activeId] ?? null,
      activity: {
        running: conversations.some((conversation) => conversation.running),
      },
      send,
      stop,
      select,
      start,
      remove,
      attend,
      older: { more: paged.length < total, loading: olderLoading, failed: olderFailed, total, load: loadOlder },
    }
  }, [saved, paged, held, activeId, streamingIds, seen, attending, turns, listQuery.isPending, historyQuery.isPending, lookupKey, byKey.isPending, missing, activeSaved, own, busy, openAnswer, refusals, send, stop, select, start, remove, attend, total, olderLoading, olderFailed, loadOlder])

  return (
    <ChatConversationsContext.Provider value={value}>{children}</ChatConversationsContext.Provider>
  )
}

/** The question of a turn taken up from the list, under an id the subscription keeps. */
function askedTurn(turnKey: string, question: string): AgentChatTurn {
  return { id: `${turnKey}:asked`, author: 'user', text: question, streaming: false, spec: null, agentRunId: null, turnId: null, failed: false }
}

/** The working answer of a turn taken up from the list, under the id its subscription writes to. */
function answerTurn(turnKey: string, startedAt: number | undefined): AgentChatTurn {
  return { id: `${turnKey}:answer`, author: 'assistant', text: '', streaming: true, spec: null, agentRunId: null, turnId: turnKey, failed: false, startedAt }
}

/** The saved turns under the held copy's ids, position by position - both start from one transcript. */
function aliased(saved: AgentChatTurn[], held: AgentChatTurn[]): AgentChatTurn[] {
  return saved.map((turn, index) => (index < held.length ? { ...turn, id: held[index].id } : turn))
}

/**
 * Whether the transcript already holds a turn that began at `startedAt`: a
 * question filed after the turn began is that turn's own - the list that named
 * it running was read before it ended.
 */
function filedSince(history: AgentChatHistory, startedAt: string | null): boolean {
  if (startedAt === null) return false
  const began = Date.parse(startedAt)
  return history.messages.some((message) => message.role === 'user' && Date.parse(message.created_at) >= began)
}

/** When a row last settled, or null while a turn or a report of it is at work. */
function settledOf(row: AgentChatConversationRow): string | null {
  const { activity } = row
  if (activity.running_turn_key !== null || activity.report_running) return null
  return activity.settled_at
}

/**
 * A history row as the screen lists it, its dots decided: running while the
 * server has a turn or a report of it at work (or this tab is streaming it);
 * unseen once it settled past what this browser last saw of it - never for a
 * conversation this browser never asked in, opened or saw running (no
 * baseline: an old conversation carries no dot), and never while it is the one
 * open on the screen.
 */
function listedOf(
  row: AgentChatConversationRow,
  activeId: string,
  streamingIds: ReadonlySet<string>,
  seen: Seen,
  attending: boolean,
): AgentChatConversation {
  const id = row.conversation.conversation_id
  const running =
    row.activity.running_turn_key !== null || row.activity.report_running || streamingIds.has(id)
  const settledAt = row.activity.settled_at
  const baseline = seen[id]
  return {
    id,
    title: row.conversation.title,
    savedId: row.conversation.id,
    updatedAt: row.conversation.updated_at,
    running,
    runningTurnId: row.activity.running_turn_key,
    unseen:
      !running &&
      settledAt !== null &&
      baseline !== undefined &&
      baseline !== settledAt &&
      !(attending && id === activeId),
  }
}

/**
 * A saved transcript as the turns the screen draws: a failed answer reads as
 * an Alert of the failure's sentence, a stored screen as a spec the renderer
 * takes, and an answer stored as words alone as a Text of them. A stopped
 * answer draws nothing of its own - the screen says it stopped.
 */
function turnsOf(history: AgentChatHistory, failureSentence: (code: string) => string): AgentChatTurn[] {
  return history.messages.map((message) => {
    const failed =
      message.error_code === null || message.error_code === TURN_STOPPED_CODE
        ? null
        : failureSentence(message.error_code)
    const text = failed ?? message.text
    const spec =
      message.role === 'user'
        ? null
        : failed !== null
          ? sentenceSpec(failed, 'error')
          : (storedSpec(message.spec) ?? (text !== '' ? sentenceSpec(text, 'text') : null))
    return {
      id: message.id,
      author: message.role,
      text,
      streaming: false,
      spec,
      agentRunId: message.agent_run_id,
      turnId: null,
      failed: failed !== null,
      stopped: message.error_code === TURN_STOPPED_CODE,
    }
  })
}

/**
 * The spec with one patch applied, as a new object so React sees the change.
 *
 * A `/state/<ref>` patch lands in the spec's state, where `$state` bindings
 * read it; every other path is the spec's own (`/root`, `/elements/<id>`).
 */
function patched(spec: AgentSpec | null, patch: AgentChatPatchEvent): AgentSpec {
  const next: AgentSpec = structuredClone(spec ?? { root: '', elements: {}, state: {} })
  if (patch.path.startsWith(`${STATE_PREFIX}/`)) {
    applySpecStreamPatch(next.state, { ...patch, path: patch.path.slice(STATE_PREFIX.length) })
  } else {
    applySpecStreamPatch(next as unknown as Record<string, unknown>, patch)
  }
  return next
}
