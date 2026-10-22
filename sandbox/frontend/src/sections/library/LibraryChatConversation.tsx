/**
 * The library chat screen — the conversations beside the one being read.
 *
 * Ported from the reference application's chat: **one card, two columns**. The
 * left column is the history and the right is the open conversation, with the
 * composer pinned under it. The reference's left column lists *people*; there
 * are none here — nobody is on the other end but the model — so it lists the
 * conversations themselves, titled by the first thing the reader said in each.
 *
 * The history moved out of the sidebar in the same edit. It was a list of one
 * screen's destinations sitting among the app's destinations, which is why it
 * had to fold itself away whenever the reader was somewhere else; inside the
 * screen it is simply always there, and the sidebar is back to being a list of
 * screens.
 *
 * Not a list screen: there is no collection, no page and no filter, so none of
 * the list template's five pieces apply. What it owns is a transcript, an input,
 * and the one request in flight.
 *
 * **The answer is a screen, streamed.** The service yields server-sent `patch`
 * events that build the turn's json-render spec; the one `end` closes it with
 * the screen's words - the transcript's text - and an `error` turns the open
 * turn into an Alert with the failure's sentence. A turn that simply stopped
 * would be indistinguishable from a lost network, which is why the server
 * ends every turn with an event.
 *
 * The right column has **no title bar**: the conversation's name is the history
 * row that opened it, a hand's width to the left, and repeating it above the
 * transcript spent a line on something already on screen. That the model is
 * answering is said where it is happening — a spinner on the turn being written,
 * and the composer's send turning into a stop.
 *
 * **The card has a height of its own** (`CHAT_HEIGHT`), and the two columns
 * scroll inside it while the composer stays pinned at the bottom: a composer
 * that moves down as the answer grows makes the reader chase the box they are
 * typing into.
 *
 * **One card per answer**, the report card's own surface: an assistant turn is
 * one full-width outlined card holding the screen (`LibraryChatAnswerCard`) - its title
 * heading the server writes first, the footnote under a rule last - and, under
 * the card, the report card when the turn handed a report off. Measured before:
 * the answer sat on a grey fill with no title, its tables framed again inside
 * it, and beside a report in the same conversation the reader could not tell
 * where one answer ended and what it was about without reading it; a report
 * card nested in that fill was a card in a box.
 *
 * The conversation is the server's (the agent keeps its history under the
 * conversation id), and **the URL names the one open**: `?c=<conversation_id>`.
 * A history row is a link to it - opened in a new tab, copied, bookmarked or
 * sent to someone who can read it - and back and forward walk the
 * conversations the reader opened. The URL is the one source: a row, the new
 * button and a removal change only the parameter, and the open conversation
 * follows it - measured: changing both at once let the effect that follows the
 * URL see the new id before the URL and open the old one again. A screen
 * entered with none writes the one already open, so the address bar always
 * says what is on screen.
 */

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent, MouseEvent } from 'react'
import { Link as RouterLink, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import {
  Alert,
  Box,
  Button,
  Card,
  CircularProgress,
  Divider,
  Drawer,
  IconButton,
  InputAdornment,
  ListItemButton,
  Skeleton,
  Stack,
  TextField,
  Tooltip,
  Typography,
  useMediaQuery,
} from '@mui/material'
import { alpha } from '@mui/material/styles'
import type { Theme } from '@mui/material/styles'
import ConfirmDialog from '@/components/confirm-dialog/ConfirmDialog'
import Iconify from '@/components/iconify/Iconify'
import { RecordScreensContext, ResultExportContext } from '@/components/agent-ui/records'
import type { RecordAt, ResultExport } from '@/components/agent-ui/records'
import LibraryChatAnswerCard from '@/sections/library/LibraryChatAnswerCard'
import LibraryChatReportCard from '@/sections/library/LibraryChatReportCard'
import LibraryTitleDetailDialog from '@/sections/library/LibraryTitleDetailDialog'
import { formatDateTime } from '@/utils/formatTime'
import { useChatConversations } from '@/components/chat/useChatConversations'
import { readDraft, writeDraft } from '@/components/chat/drafts'
import { useExportLibraryChatResult } from '@/lib/api/hooks/useLibrary'
import { useLlmList } from '@/lib/api/hooks/useLlm'
import { PATHS } from '@/routes/paths'
import type { AgentChatConversation as Conversation } from '@/types/agent'

/**
 * The history column.
 *
 * Narrower than the reference's 320: its rows carry an avatar, a name, a last
 * message and a time, and these carry two lines of text. 260 fits a question of
 * roughly twenty Hangul syllables before the ellipsis, and gives the width back
 * to the transcript, which is what the reader is actually reading.
 */
const HISTORY_WIDTH = 260

/**
 * The card's own height: the two columns scroll inside it, the page does not.
 * Tall enough for an answer's table and the composer under it on a laptop.
 */
const CHAT_HEIGHT = 640

/** The reader's bubble never runs the full width — a wall of text has no speaker. */
const BUBBLE_MAX_WIDTH = '76%'

/** The query parameter that names the open conversation — the deep link. */
const CONVERSATION_PARAM = 'c'

/** The row's dot - a turn or a report at work, or an answer not yet read. */
const DOT_SIZE = 8

/**
 * How close to the bottom still counts as reading the newest turn - a reader
 * this near is following it, one further up is reading something older and is
 * left where they are.
 */
const FOLLOW_SLACK = 48

/** The gap kept above an answer scrolled to its top - its caption stays in view. */
const ANSWER_TOP_GAP = 8

/**
 * The history entry the phone's drawer opens on: back closes the drawer and
 * stays on the conversation, as an Android reader expects of a sheet.
 */
const DRAWER_STATE = { chatHistory: true } as const

/** A finger's target - the example questions grow to it under a coarse pointer. */
const TOUCH_TARGET = 44

/**
 * The `keyCode` a keydown carries while an input method is composing - Safari
 * sends it with `isComposing` false for the Enter that ends a composition.
 */
const IME_PROCESS_KEY = 229

/**
 * The trash's box under a finger: with the theme's 7px reach a side it is a
 * 46px target. At 26px it was 40 - and the list's 8px edge clipped the reach.
 */
const DELETE_TOUCH_BOX = 32

/**
 * How long after the window resizes the composer is brought back into view:
 * the resize re-lays the screen (a landscape phone's header grows back) after
 * the event, and revealing at once left it 38px under the window.
 */
const REVEAL_DELAY_MS = 150

/**
 * The longest question the server takes (`MESSAGE_LENGTH`): the box stops
 * there and counts down from `LENGTH_WARNING` of it. Measured before: a
 * 3,000-character paste was sent, refused as 422 and lost with the cleared box.
 */
const MESSAGE_MAX_LENGTH = 2000

/** The share of the limit past which the box shows its count. */
const LENGTH_WARNING = 0.9

/**
 * A pointer that types where it points: the composer takes focus on its own
 * only there - on a phone it would raise the keyboard over the answer.
 */
const FINE_POINTER = '(pointer: fine)'

/** The day, for the history's date groups. */
const DAY_MS = 86_400_000

/** How far back each date group of the history reaches, in days before today. */
const GROUP_DAYS = { yesterday: 1, week: 7, month: 30 } as const

/** How long after the reader's own wheel, touch, pointer or key a scroll is theirs. */
const USER_SCROLL_MS = 1000

/**
 * How far before its end the history's scroller reads the next page: one
 * scroller's height, so the page is in before the reader reaches the last row.
 */
const HISTORY_READ_AHEAD = '0px 0px 100% 0px'

/** The rows the history draws while its list is read - the shape of a list, not a sentence that it is empty. */
const HISTORY_SKELETON_ROWS = [0, 1, 2, 3] as const

/** Text a screen reader reads and the page does not show. */
const VISUALLY_HIDDEN = {
  position: 'absolute',
  width: '1px',
  height: '1px',
  overflow: 'hidden',
  clip: 'rect(0 0 0 0)',
  whiteSpace: 'nowrap',
} as const

/** The questions an empty conversation offers, one tap each - the locale's `example_N`. */
const EXAMPLES = ['example_1', 'example_2', 'example_3', 'example_4'] as const

/**
 * The model the chat answers with: the first by `active`, newest-first. A
 * screen that sent without one answered every question with a failure card
 * (measured on QA, where the LLM table was empty).
 */
const ACTIVE_MODEL = { offset: 0, limit: 1, sort: 'active', order: 'desc' } as const

/** The entity whose rows open the title dialog, and the ranking key that names a title. */
const TITLE_RECORD = 'title'

export default function LibraryChatConversation() {
  const { t } = useTranslation('chat')
  const { t: tCommon } = useTranslation('common')

  const transcript = useRef<HTMLDivElement | null>(null)
  const lastTurn = useRef<HTMLDivElement | null>(null)
  const composer = useRef<HTMLTextAreaElement | null>(null)
  // Whether the reader is at the newest turn - set by their own scrolling, and
  // by sending, which is asking to read what comes next.
  const following = useRef(true)
  // The transcript belongs to the conversation the history has open, so it
  // lives above both (`ChatConversationsProvider`) and this renders what it holds.
  const chat = useChatConversations()
  const { turns, streaming, activeId, select, refusal } = chat
  // The draft is the open conversation's (`drafts.ts`): another one opened
  // brings its own words back, or an empty box. Adjusted while rendering, so
  // no frame shows one conversation's words under another.
  const [draft, setDraft] = useState(() => readDraft(activeId))
  const [draftOf, setDraftOf] = useState(activeId)
  if (draftOf !== activeId) {
    setDraftOf(activeId)
    setDraft(readDraft(activeId))
  }
  // A send the server never took gives its words back to the box they left -
  // a lost session, the network - and the box says why under them.
  const [refusalSeen, setRefusalSeen] = useState(refusal)
  if (refusalSeen !== refusal) {
    setRefusalSeen(refusal)
    if (refusal !== null && draft === '') setDraft(refusal.message)
  }
  useEffect(() => {
    writeDraft(draftOf, draft)
  }, [draftOf, draft])
  const [searchParams, setSearchParams] = useSearchParams()
  const linked = searchParams.get(CONVERSATION_PARAM)
  // Below md the history is a drawer behind one button, not a column.
  const wide = useMediaQuery((theme: Theme) => theme.breakpoints.up('md'))
  // The drawer is a history entry of its own, so back closes it rather than
  // leaving the conversation (measured before: back with it open opened the
  // conversation before). Opening pushes the entry; every close goes back
  // over it, and a row picked in it replaces it.
  const location = useLocation()
  const navigate = useNavigate()
  const historyOpen =
    !wide && (location.state as typeof DRAWER_STATE | null)?.chatHistory === DRAWER_STATE.chatHistory
  const openHistory = () => {
    void navigate({ search: location.search }, { state: DRAWER_STATE })
  }
  const closeHistory = () => {
    if (historyOpen) void navigate(-1)
  }
  // Deleting a conversation asks first: the trash sat beside the row it
  // erased, and one stray tap lost a transcript with no way back.
  const [forgetting, setForgetting] = useState<Conversation | null>(null)
  const models = useLlmList(ACTIVE_MODEL)
  // A title row of an answer's table opens the title's record over the chat;
  // its close returns to the conversation, which never left.
  const [openTitleId, setOpenTitleId] = useState<string | null>(null)
  const closeTitle = useCallback(() => setOpenTitleId(null), [])
  /**
   * Where a row of an answer's table opens: a title by its id. A ranking's
   * group names its title by a key (`record_key`), not an id, and opens
   * nothing - the dialog reads a title by its id alone.
   */
  const recordAt = useCallback<RecordAt>((query, row) => {
    if (query.record !== TITLE_RECORD || query.record_key !== undefined) return null
    const id = row.id
    return typeof id === 'string' && id !== '' ? () => setOpenTitleId(id) : null
  }, [])
  const exporting = useExportLibraryChatResult()
  const resultExport = useMemo<ResultExport>(
    () => ({ run: exporting.mutateAsync, pending: exporting.isPending }),
    [exporting.mutateAsync, exporting.isPending],
  )
  const modelMissing = models.data !== undefined && models.data.items[0]?.active !== true

  // The URL leads: a link, a row, back or forward opens what it names - before
  // the paint, or one frame shows the conversation left under the new address.
  useLayoutEffect(() => {
    if (linked !== null && linked !== activeId) select(linked)
  }, [linked, activeId, select])

  // Entered with no conversation named: say which one is open, in place.
  useEffect(() => {
    if (linked === null) setSearchParams({ [CONVERSATION_PARAM]: activeId }, { replace: true })
  }, [linked, activeId, setSearchParams])

  // Only while this screen is on is an ending seen: the provider clears the
  // conversation's dot for as long as it is open here.
  const { attend } = chat
  useEffect(() => {
    attend(true)
    return () => attend(false)
  }, [attend])

  // A conversation opened is typed into at once where typing is a keyboard's:
  // measured before, a desktop reader tabbed past every history row (55-59
  // stops with fifteen conversations) to reach the box.
  useEffect(() => {
    if (window.matchMedia(FINE_POINTER).matches) composer.current?.focus({ preventScroll: true })
  }, [activeId])

  /**
   * A new conversation is a fresh id in the URL - a history entry, so back
   * returns to the one left. An empty conversation is already a new one:
   * starting another would leave nothing to show for it.
   */
  const startNew = () => {
    if (turns.length > 0 || chat.missing) setSearchParams({ [CONVERSATION_PARAM]: chat.start() }, { replace: historyOpen })
    else closeHistory()
  }

  /**
   * Forgets a conversation; the open one gives way to a new one, in place of
   * its entry - the URL first, so the screen is already on the new one when the
   * copy goes (measured the other way round: a blank frame, and a read of the
   * id being deleted beside its DELETE).
   */
  const remove = (conversation: Conversation) => {
    if (conversation.id === activeId) {
      setSearchParams({ [CONVERSATION_PARAM]: chat.start() }, { replace: true })
    }
    chat.remove(conversation)
  }

  // A conversation opened is read from its newest answer again - before the
  // effect below reads it, in the same commit as the turns it brings.
  useLayoutEffect(() => {
    following.current = true
  }, [activeId])

  /**
   * The newest answer is followed while the reader is at it, and shown from
   * its top: an answer lands in one piece when its screen is placed, and
   * pinning the transcript's bottom put a phone's answer title and table
   * header 309px above the view. A reader who scrolled up is left there -
   * pinning it yanked them back to the bottom on every patch. With no turn
   * there is nothing to follow: the empty state is read from its top (measured
   * before: scrolled to its bottom at 320, its title 49px above the view).
   */
  useLayoutEffect(() => {
    const node = transcript.current
    const answer = lastTurn.current
    if (node === null || answer === null || !following.current) return
    const bottom = node.scrollHeight - node.clientHeight
    const answerTop =
      answer.getBoundingClientRect().top - node.getBoundingClientRect().top + node.scrollTop - ANSWER_TOP_GAP
    node.scrollTop = Math.min(bottom, Math.max(0, answerTop))
  }, [turns, chat.loading])

  // The answers that ended while this screen watched them: each says so once,
  // in the transcript's log, by its title. A transcript opened is not news.
  const [arrived, setArrived] = useState<ReadonlySet<string>>(() => new Set())
  const writing = useRef(new Set<string>())
  useEffect(() => {
    const done = turns.filter((turn) => writing.current.has(turn.id) && !turn.streaming && !turn.failed)
    writing.current = new Set(turns.filter((turn) => turn.streaming).map((turn) => turn.id))
    if (done.length > 0) setArrived((previous) => new Set([...previous, ...done.map((turn) => turn.id)]))
  }, [turns])

  // Only the reader's own scrolling says whether they follow: a scroll the
  // screen made, or one the browser clamped as the content shrank, is not
  // theirs (measured: a clamp to 0 read as "at the bottom", and the next
  // render threw a reader scrolled up 250-300px down to the newest answer).
  const touched = useRef(0)
  const markTouched = () => {
    touched.current = performance.now()
  }
  const readScroll = () => {
    const node = transcript.current
    if (node === null || performance.now() - touched.current > USER_SCROLL_MS) return
    following.current = node.scrollHeight - node.scrollTop - node.clientHeight <= FOLLOW_SLACK
  }

  /**
   * Where focus goes once the control that asked is gone (an example chip, a
   * retry): the box on a keyboard's screen, the transcript on a phone's -
   * measured before, it fell to the page's body.
   */
  const keepFocus = () => {
    if (window.matchMedia(FINE_POINTER).matches) composer.current?.focus({ preventScroll: true })
    else transcript.current?.focus({ preventScroll: true })
  }

  const ask = (message: string) => {
    following.current = true
    return chat.send(message)
  }

  // A refused send - a turn still running - keeps the words: clearing them
  // lost what the reader typed while the answer was being written.
  const send = () => {
    if (ask(draft)) setDraft('')
  }

  // An example asked while it cannot be sent lands in the box, where the
  // composer says why - measured before, the tap did nothing at all.
  const askExample = (question: string) => {
    if (!ask(question)) setDraft(question)
    keepFocus()
  }

  const onComposerKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Enter' || event.shiftKey) return
    // The Enter that commits a Hangul syllable is not a send: sending on it
    // asked the half-typed question and left the last syllable in the box.
    if (event.nativeEvent.isComposing || event.keyCode === IME_PROCESS_KEY) return
    event.preventDefault()
    if (!modelMissing) send()
  }

  // A phone's keyboard shrinks the window under a focused composer; the shell
  // scrolls it back into view (measured before: the box sat 241px below a
  // 374px window).
  useEffect(() => {
    const viewport = window.visualViewport
    if (viewport === null) return
    let timer: number | undefined
    const reveal = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        const box = composer.current
        if (box !== null && document.activeElement === box) box.scrollIntoView({ block: 'nearest' })
      }, REVEAL_DELAY_MS)
    }
    viewport.addEventListener('resize', reveal)
    return () => {
      window.clearTimeout(timer)
      viewport.removeEventListener('resize', reveal)
    }
  }, [])

  // A failed last answer offers the same question again, under its card.
  const last = turns.at(-1)
  const retryable = !streaming && last?.author === 'assistant' && last.failed
  const retry = () => {
    const asked = [...turns].reverse().find((turn) => turn.author === 'user')
    if (asked !== undefined) ask(asked.text)
    keepFocus()
  }

  // What the box says under it, one thing at a time: why the last send was
  // not taken (while its words are still there), that this conversation is
  // answering, or how close the words are to the limit.
  const refused = refusal !== null && draft === refusal.message
  const helper = refused
    ? refusal.sentence
    : streaming && draft.trim() !== ''
      ? t('busy')
      : draft.length >= MESSAGE_MAX_LENGTH * LENGTH_WARNING
        ? t('length', { length: String(draft.length), max: String(MESSAGE_MAX_LENGTH) })
        : undefined

  const history = (
    <HistoryPanel
      conversations={chat.conversations}
      activeId={activeId}
      onNew={startNew}
      onForget={setForgetting}
      inDrawer={!wide}
      loading={chat.historyLoading}
      older={chat.older}
      onPicked={(event, conversation) => {
        // The open one picked again is only a close: a link to the same
        // address would replace the drawer's entry with a second copy.
        if (conversation.id === activeId && historyOpen) {
          event.preventDefault()
          closeHistory()
        }
      }}
    />
  )

  return (
    // Below md the card has no floor but its own pieces': a short window (the
    // keyboard up, a phone on its side) keeps the composer on screen and the
    // transcript gives way. The list floor (480) put the box 241px under a
    // 374px window.
    <RecordScreensContext.Provider value={recordAt}>
      <ResultExportContext.Provider value={resultExport}>
      <Card sx={{ display: 'flex', flexDirection: 'row', height: CHAT_HEIGHT, overflow: 'clip' }}>
        {wide && (
          <Stack
            sx={{
              width: HISTORY_WIDTH,
              flexShrink: 0,
              borderRight: (theme) => `1px dashed ${theme.palette.divider}`,
            }}
          >
            {history}
          </Stack>
        )}

        {!wide && (
          <Drawer
            anchor="left"
            open={historyOpen}
            onClose={closeHistory}
            slotProps={{ paper: { sx: { width: HISTORY_WIDTH } } }}
          >
            {history}
          </Drawer>
        )}

        <Stack sx={{ flexGrow: 1, minWidth: 0 }}>
          {!wide && (
            <>
              <Stack
                direction="row"
                alignItems="center"
                justifyContent="space-between"
                sx={{ px: 1, py: 0.5 }}
              >
                <IconButton aria-label={t('history_open')} onClick={openHistory}>
                  <Iconify name="clock" />
                </IconButton>
                <IconButton aria-label={t('new')} color="primary" onClick={startNew}>
                  <Iconify name="add" />
                </IconButton>
              </Stack>
              <Divider />
            </>
          )}

          {/*
            A phone's 12px a side: the answer card keeps its own 16px inside.
            The transcript is a log: what is added to it - a question, an
            answer's arrival - is read out, and an answer's own body is not
            (`aria-live="off"` on the card) until it says it arrived. Keyed by
            the conversation, so opening another is a new log, not a burst of
            additions. Measured before: no live region said an answer came.
          */}
          <Box
            key={activeId}
            ref={transcript}
            onScroll={readScroll}
            onWheel={markTouched}
            onTouchMove={markTouched}
            onPointerDown={markTouched}
            onKeyDown={markTouched}
            role="log"
            aria-live="polite"
            aria-relevant="additions"
            aria-label={t('transcript')}
            tabIndex={-1}
            // Focused by a script when a chip or a retry goes away: no ring for
            // that, the keyboard's own focus keeps one.
            sx={{
              flexGrow: 1,
              height: 0,
              overflowY: 'auto',
              p: { xs: 1.5, sm: 2.5 },
              outline: 'none',
              '&:focus-visible': { outline: (theme) => `2px solid ${theme.palette.primary.main}`, outlineOffset: -2 },
            }}
          >
            {chat.loading ? (
              // The shape of a turn, not a lone spinner: a 24px arc painted one
              // pixel of ink and read as an empty white panel.
              <Stack spacing={3} aria-hidden>
                <Stack spacing={1} sx={{ alignItems: 'flex-end' }}>
                  <Skeleton variant="rounded" width="40%" height={36} />
                </Stack>
                <Stack spacing={1}>
                  <Skeleton variant="rounded" height={120} />
                </Stack>
              </Stack>
            ) : chat.missing ? (
              // A link to no conversation of the reader's: said, with the way
              // out - not an empty conversation the next question would start
              // under a key someone else may hold.
              <Stack sx={{ minHeight: 1 }}>
                <Stack alignItems="center" spacing={1} sx={{ my: 'auto', textAlign: 'center' }}>
                  <Typography variant="h6" component="h2">
                    {t('not_found')}
                  </Typography>
                  <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                    {t('not_found_hint')}
                  </Typography>
                  <Box sx={{ pt: 2 }}>
                    <Button variant="contained" startIcon={<Iconify name="add" />} onClick={startNew}>
                      {t('new')}
                    </Button>
                  </Box>
                </Stack>
              </Stack>
            ) : turns.length === 0 ? (
              // Centred by its own margins, not by the box: a box centring
              // content taller than itself pushed the title above the scroll
              // origin, out of reach at 320px (measured: 10px hidden, 34 in English).
              <Stack sx={{ minHeight: 1 }}>
                <Stack alignItems="center" spacing={1} sx={{ my: 'auto', textAlign: 'center' }}>
                  <Typography variant="h6" component="h2">
                    {t('empty')}
                  </Typography>
                  <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                    {t('empty_hint')}
                  </Typography>
                  {/* A blank box asks the reader to guess what the data holds; four
                    questions it answers show what to ask. */}
                  <Stack
                    direction="row"
                    flexWrap="wrap"
                    useFlexGap
                    spacing={1}
                    justifyContent="center"
                    sx={{ pt: 2, maxWidth: 560 }}
                  >
                    {EXAMPLES.map((key) => (
                      <Button
                        key={key}
                        variant="outlined"
                        size="small"
                        disabled={modelMissing}
                        onClick={() => askExample(t(key))}
                        sx={{ textTransform: 'none', '@media (pointer: coarse)': { minHeight: TOUCH_TARGET } }}
                      >
                        {t(key)}
                      </Button>
                    ))}
                  </Stack>
                </Stack>
              </Stack>
            ) : (
              // A turn is a card, and two cards 12px apart read as one block:
              // the gap between turns is wider than the one inside a turn.
              <Stack spacing={3}>
                {turns.map((turn) => (
                  <Stack
                    key={turn.id}
                    ref={turn.id === last?.id ? lastTurn : undefined}
                    spacing={1}
                    sx={{ alignItems: turn.author === 'user' ? 'flex-end' : 'flex-start' }}
                  >
                    <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                      {turn.author === 'user' ? t('you') : t('assistant')}
                    </Typography>
                    {turn.author === 'user' ? (
                      <Box
                        sx={{
                          maxWidth: BUBBLE_MAX_WIDTH,
                          px: 2,
                          py: 1,
                          borderRadius: 1.5,
                          // The reader's own words carry the primary tint; the
                          // answer is a white card with a hairline, the report
                          // card's surface - the pair holds in both modes.
                          bgcolor: (theme) => alpha(theme.palette.primary.main, 0.16),
                        }}
                      >
                        <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>
                          {turn.text}
                        </Typography>
                      </Box>
                    ) : (
                      <>
                        {/* A screen with no root yet is the card's progress while it
                          runs, and nothing once the turn is over. */}
                        {/* A stopped answer keeps its card, the stop said inside it -
                          the frame does not fold to a caption. */}
                        {((turn.spec !== null && turn.spec.root !== '') || turn.streaming || turn.stopped === true) && (
                          <LibraryChatAnswerCard
                            spec={turn.spec}
                            streaming={turn.streaming}
                            stopped={turn.stopped === true}
                            phase={turn.phase}
                            startedAt={turn.startedAt}
                          />
                        )}
                        {/* A stop is said as the stop, never as an answer with no title. */}
                        {arrived.has(turn.id) && (
                          <Typography sx={VISUALLY_HIDDEN}>
                            {turn.stopped === true
                              ? t('stopped')
                              : t('answered', { title: turn.text.split('\n')[0] ?? '' })}
                          </Typography>
                        )}
                        {turn.stopped === true && !turn.streaming && turn.spec !== null && turn.spec.root !== '' && (
                          <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                            {t('stopped')}
                          </Typography>
                        )}
                        {turn.agentRunId !== null && <LibraryChatReportCard agentRunId={turn.agentRunId} />}
                        {retryable && turn.id === last.id && (
                          <Button
                            size="small"
                            startIcon={<Iconify name="refresh" />}
                            disabled={modelMissing}
                            onClick={retry}
                          >
                            {tCommon('actions.retry')}
                          </Button>
                        )}
                      </>
                    )}
                  </Stack>
                ))}
              </Stack>
            )}
          </Box>

          <Divider />

          {modelMissing && (
            <Alert
              severity="warning"
              sx={{ mx: 2, mt: 2 }}
              action={
                <Button component={RouterLink} to={PATHS.llm} color="inherit" size="small">
                  {t('model_missing_action')}
                </Button>
              }
            >
              {t('model_missing')}
            </Alert>
          )}

          {/*
          The verb lives inside the box, as an end adornment: the input is the
          whole row, and a button beside it took width from the thing being
          typed into for no gain — there is one action and its target is the
          text under it.
        */}
          <Box sx={{ p: 2 }}>
            <TextField
              fullWidth
              size="small"
              multiline
              maxRows={4}
              disabled={chat.missing}
              placeholder={t('placeholder')}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              // Enter sends, Shift+Enter is a newline: the box is a message, not a form.
              onKeyDown={onComposerKey}
              inputRef={composer}
              // Typing while an answer is written is fine; sending is not yet,
              // and the box says so rather than taking the Enter silently.
              helperText={helper}
              error={refused}
              slotProps={{
                htmlInput: { 'aria-label': t('composer_label'), maxLength: MESSAGE_MAX_LENGTH },
                input: {
                  endAdornment: (
                    <InputAdornment position="end">
                      {streaming ? (
                        <IconButton
                          aria-label={t('stop')}
                          color="error"
                          disabled={chat.stopping}
                          onClick={chat.stop}
                        >
                          <Iconify name="stop" />
                        </IconButton>
                      ) : (
                        <IconButton
                          aria-label={t('send')}
                          color="primary"
                          disabled={draft.trim() === '' || modelMissing}
                          onClick={send}
                        >
                          <Iconify name="run" />
                        </IconButton>
                      )}
                    </InputAdornment>
                  ),
                },
              }}
            />
          </Box>
        </Stack>

        <ConfirmDialog
          open={forgetting !== null}
          title={t('forget')}
          content={t('delete_confirm', { title: forgetting?.title ?? '' })}
          confirmLabel={tCommon('actions.delete')}
          cancelLabel={tCommon('actions.cancel')}
          pending={false}
          onConfirm={() => {
            if (forgetting !== null) remove(forgetting)
            setForgetting(null)
          }}
          onClose={() => setForgetting(null)}
        />
      </Card>
      <LibraryTitleDetailDialog open={openTitleId !== null} titleId={openTitleId} onClose={closeTitle} />
      </ResultExportContext.Provider>
    </RecordScreensContext.Provider>
  )
}

interface HistoryPanelProps {
  conversations: Conversation[]
  activeId: string
  onNew: () => void
  onForget: (conversation: Conversation) => void
  /** Whether the panel is the phone's drawer - a row then replaces the drawer's history entry. */
  inDrawer: boolean
  /** A row was opened - the phone's drawer closes on it. */
  onPicked: (event: MouseEvent, conversation: Conversation) => void
  /** The older pages of the history, read as the list scrolls near its end. */
  older: { more: boolean; loading: boolean; failed: boolean; total: number; load: () => void }
  /** The list has not been read yet - not "no conversation started". */
  loading: boolean
}

/** The date groups of the history, newest first - the locale's `group.*`. */
type HistoryGroup = 'today' | 'yesterday' | 'week' | 'month' | 'older'

/**
 * The history: its head with the new-conversation button, and the rows under
 * it in date groups.
 *
 * **One tab stop.** The rows are a list the arrows walk (Home and End reach
 * its ends), entered on the open conversation; Delete forgets the focused
 * one. Measured before: two stops a row - the link and its trash - put 55-59
 * Tabs between the page and the composer with fifteen conversations.
 *
 * **Grouped by when.** Many conversations open with the same question, and
 * eight of fifteen titles read the same: the group (today, yesterday, the
 * last week, month, before) says which is which before the time under each.
 */
function HistoryPanel({ conversations, activeId, onNew, onForget, inDrawer, onPicked, older, loading }: HistoryPanelProps) {
  const { t } = useTranslation('chat')
  const { t: tCommon } = useTranslation('common')
  const list = useRef<HTMLUListElement | null>(null)
  // The groups are counted from when the screen opened - a list left open past
  // midnight keeps yesterday's word until it is opened again.
  const [today] = useState(() => new Date().setHours(0, 0, 0, 0))
  const groups = groupedByDay(conversations, today)
  const stop = conversations.some((conversation) => conversation.id === activeId)
    ? activeId
    : conversations[0]?.id

  /**
   * The next page is read when the scroller's end comes within one screen: a
   * sentinel after the rows, watched from the scroller itself (the one
   * vertical scroll of the column or the drawer). One-shot per render - it
   * disconnects on its first sighting, and the page's arrival (or failure)
   * puts it back, so a page in flight is never asked twice and the end of the
   * list (`older.more` false) watches nothing.
   */
  const scroller = useRef<HTMLDivElement | null>(null)
  const sentinel = useRef<HTMLDivElement | null>(null)
  const load = useRef(older.load)
  useEffect(() => {
    load.current = older.load
  })
  const watching = older.more && !older.loading && !older.failed
  useEffect(() => {
    const root = scroller.current
    const target = sentinel.current
    if (!watching || root === null || target === null) return
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting !== true) return
        observer.disconnect()
        load.current()
      },
      { root, rootMargin: HISTORY_READ_AHEAD },
    )
    observer.observe(target)
    return () => observer.disconnect()
  }, [watching, conversations.length])

  /**
   * The rows listed when the keyboard asked for older ones: ArrowDown past the
   * last loaded row reads the next page, and once it is in, focus goes to the
   * first row it brought and the walk goes on from there.
   */
  const [askedFrom, setAskedFrom] = useState<ReadonlySet<string> | null>(null)
  useEffect(() => {
    if (askedFrom === null || older.loading || older.failed) return
    const added = [...(list.current?.querySelectorAll<HTMLElement>('[data-chat-row]') ?? [])].find(
      (row) => !askedFrom.has(row.dataset.chatRow ?? ''),
    )
    if (added === undefined) return
    setAskedFrom(null)
    // The reader moved on while the page was read: focus is not taken from where it went.
    if (list.current?.contains(document.activeElement) === true) added.focus()
  }, [askedFrom, older.loading, older.failed, conversations])

  /** What a screen reader hears when a page lands: how many came and how far the list now reaches. */
  const [announcement, setAnnouncement] = useState('')
  const reading = useRef<number | null>(null)
  useEffect(() => {
    if (older.loading) {
      reading.current ??= conversations.length
      return
    }
    if (reading.current === null) return
    const added = conversations.length - reading.current
    reading.current = null
    if (added > 0) setAnnouncement(t('loaded_more', { count: added, loaded: String(conversations.length), all: String(older.total) }))
  }, [older.loading, older.total, conversations.length, t])

  const onKeyDown = (event: KeyboardEvent<HTMLUListElement>) => {
    const rows = [...(list.current?.querySelectorAll<HTMLElement>('[data-chat-row]') ?? [])]
    const at = rows.findIndex((row) => row === document.activeElement)
    if (at === -1) return
    if (event.key === 'Delete') {
      const conversation = conversations.find((candidate) => candidate.id === rows[at].dataset.chatRow)
      if (conversation?.savedId !== null && conversation !== undefined) {
        event.preventDefault()
        onForget(conversation)
      }
      return
    }
    if (event.key === 'ArrowDown' && at === rows.length - 1 && older.more) {
      // Past the last loaded row: the page is read (it may already be on its
      // way) and focus follows it in.
      event.preventDefault()
      setAskedFrom(new Set(conversations.map((conversation) => conversation.id)))
      older.load()
      return
    }
    const next =
      event.key === 'ArrowDown'
        ? Math.min(at + 1, rows.length - 1)
        : event.key === 'ArrowUp'
          ? Math.max(at - 1, 0)
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? rows.length - 1
              : null
    if (next === null) return
    event.preventDefault()
    rows[next].focus()
  }

  return (
    <>
      <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ px: 2.5, py: 2 }}>
        <Typography variant="subtitle1" component="h2">
          {t('history')}
        </Typography>
        <Tooltip title={t('new')}>
          <IconButton aria-label={t('new')} color="primary" onClick={onNew}>
            <Iconify name="add" />
          </IconButton>
        </Tooltip>
      </Stack>

      <Divider />

      {/* `height: 0`: a scrolling box contributes nothing to the card's own
          size, so the card fills the window instead of growing with the list.
          `position: relative`: the hidden status line is absolute, and without
          this box as its containing block it sat at the end of the rows in the
          drawer's paper - a second scroller around the list. */}
      <Box ref={scroller} sx={{ position: 'relative', flexGrow: 1, height: 0, overflowY: 'auto', p: 1 }}>
        {loading && conversations.length === 0 && (
          <Stack spacing={1} sx={{ p: 1.5 }} aria-hidden>
            {HISTORY_SKELETON_ROWS.map((row) => (
              <Skeleton key={row} variant="rounded" height={40} />
            ))}
          </Stack>
        )}
        {!loading && conversations.length === 0 && (
          <Typography variant="body2" sx={{ color: 'text.secondary', p: 1.5 }}>
            {t('history_empty')}
          </Typography>
        )}

        <Box
          component="ul"
          ref={list}
          aria-label={t('history')}
          aria-busy={older.loading}
          onKeyDown={onKeyDown}
          sx={{ listStyle: 'none', m: 0, p: 0 }}
        >
          {groups.map(({ group, rows }, index) => (
            <Box component="li" key={`${group}-${String(index)}`} sx={{ mb: 1 }}>
              <Typography
                id={`chat-group-${group}-${String(index)}`}
                variant="overline"
                component="div"
                sx={{ px: 1.5, color: 'text.secondary' }}
              >
                {t(`group.${group}`)}
              </Typography>
              <Box
                component="ul"
                aria-labelledby={`chat-group-${group}-${String(index)}`}
                sx={{ listStyle: 'none', m: 0, p: 0 }}
              >
                {rows.map((conversation) => (
                  <HistoryRow
                    key={conversation.id}
                    conversation={conversation}
                    selected={conversation.id === activeId}
                    tabbable={conversation.id === stop}
                    replace={inDrawer}
                    onRemove={() => onForget(conversation)}
                    onPicked={(event) => onPicked(event, conversation)}
                  />
                ))}
              </Box>
            </Box>
          ))}
        </Box>

        {older.loading && (
          <Stack direction="row" spacing={1} alignItems="center" justifyContent="center" aria-hidden sx={{ py: 1.5, color: 'text.secondary' }}>
            <CircularProgress size={16} />
            <Typography variant="caption">{t('loading_more')}</Typography>
          </Stack>
        )}
        {older.failed && (
          <Stack direction="row" spacing={1} alignItems="center" justifyContent="center" sx={{ py: 0.5 }}>
            <Typography variant="caption" role="alert" sx={{ color: 'error.main' }}>
              {t('more_failed')}
            </Typography>
            <Button size="small" onClick={older.load}>
              {tCommon('actions.retry')}
            </Button>
          </Stack>
        )}
        {/* The sentinel: nothing to see, one pixel the scroller's end is read from. */}
        <Box ref={sentinel} aria-hidden sx={{ height: '1px' }} />
        <Box role="status" sx={VISUALLY_HIDDEN}>
          {announcement}
        </Box>
      </Box>
    </>
  )
}

/** The history's rows in runs of one date group, in the order they came. */
function groupedByDay(conversations: Conversation[], today: number): { group: HistoryGroup; rows: Conversation[] }[] {
  const runs: { group: HistoryGroup; rows: Conversation[] }[] = []
  for (const conversation of conversations) {
    const group = groupOf(conversation.updatedAt, today)
    const run = runs.at(-1)
    if (run?.group === group) run.rows.push(conversation)
    else runs.push({ group, rows: [conversation] })
  }
  return runs
}

/** Which date group a conversation that last moved at `updatedAt` falls in; one being started is today's. */
function groupOf(updatedAt: string | null, today: number): HistoryGroup {
  if (updatedAt === null) return 'today'
  const at = Date.parse(updatedAt)
  if (at >= today) return 'today'
  if (at >= today - GROUP_DAYS.yesterday * DAY_MS) return 'yesterday'
  if (at >= today - GROUP_DAYS.week * DAY_MS) return 'week'
  if (at >= today - GROUP_DAYS.month * DAY_MS) return 'month'
  return 'older'
}

interface HistoryRowProps {
  conversation: Conversation
  selected: boolean
  /** The row the list's one tab stop lands on. */
  tabbable: boolean
  /** Replace the current entry instead of pushing one - the drawer's own. */
  replace: boolean
  onRemove: () => void
  onPicked: (event: MouseEvent) => void
}

/**
 * One conversation in the history: what was asked first, and when it last moved.
 *
 * The reference's row is a person, a last message and a time. There is no
 * person here, so the row is the conversation's own name - the reader's first
 * question - and the time of its last turn, which is how a reader finds the one
 * they left. A conversation being started has no time yet; it is saved when
 * its first turn ends. Forgetting one is the row's own control, shown with it
 * for the pointer and the Delete key for the keyboard. A dot beside the title
 * says a turn or a report of it is at work (primary), or that an answer ended
 * since it was last open here (red, the unread badge) - a picture with a name,
 * not a live region: fifteen rows were nine status regions before.
 *
 * The row is an anchor to the conversation (`?c=`), not a click handler: the
 * browser's own open-in-new-tab and copy-link work on it. The open one is
 * `aria-current`; its title is text, not a heading (fifty `h6` before).
 */
function HistoryRow({ conversation, selected, tabbable, replace, onRemove, onPicked }: HistoryRowProps) {
  const { t } = useTranslation('chat')
  const when = conversation.updatedAt === null ? t('unsaved') : formatDateTime(conversation.updatedAt)
  return (
    <Stack component="li" direction="row" alignItems="center" sx={{ mb: 0.5 }}>
      <ListItemButton
        component={RouterLink}
        to={conversationHref(conversation.id)}
        replace={replace}
        selected={selected}
        aria-current={selected ? 'page' : undefined}
        aria-keyshortcuts={conversation.savedId === null ? undefined : 'Delete'}
        tabIndex={tabbable ? 0 : -1}
        data-chat-row={conversation.id}
        title={when}
        onClick={onPicked}
        sx={{ borderRadius: 1, display: 'block', py: 1, minWidth: 0 }}
      >
        <Stack direction="row" alignItems="center" spacing={1}>
          <Typography variant="subtitle2" component="span" noWrap sx={{ minWidth: 0 }}>
            {conversation.title}
          </Typography>
          {(conversation.running || conversation.unseen) && (
            <Box
              role="img"
              aria-label={t(conversation.running ? 'running' : 'settled')}
              sx={{
                width: DOT_SIZE,
                height: DOT_SIZE,
                borderRadius: '50%',
                flexShrink: 0,
                bgcolor: conversation.running ? 'primary.main' : 'error.main',
              }}
            />
          )}
        </Stack>
        <Typography variant="caption" component="span" noWrap sx={{ color: 'text.secondary', display: 'block' }}>
          {when}
        </Typography>
      </ListItemButton>
      {conversation.savedId !== null && (
        <Tooltip title={t('forget')}>
          {/* Out of the tab order: the list's Delete key is the keyboard's way to it. */}
          <IconButton
            size="small"
            aria-label={t('forget')}
            tabIndex={-1}
            onClick={onRemove}
            sx={{
              '@media (pointer: coarse)': {
                width: DELETE_TOUCH_BOX,
                height: DELETE_TOUCH_BOX,
              },
            }}
          >
            <Iconify name="delete" width={16} />
          </IconButton>
        </Tooltip>
      )}
    </Stack>
  )
}

/** The link a history row is: this screen with that conversation open. */
function conversationHref(conversationId: string): string {
  return `${PATHS.library.chat}?${new URLSearchParams({ [CONVERSATION_PARAM]: conversationId })}`
}
