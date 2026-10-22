/**
 * One assistant answer, on the report card's own surface.
 *
 * An outlined card around the turn's screen: the title the server writes as its
 * first element, the model's elements, and the footnote under a rule the server
 * writes last. A report's card is the same surface, so the two read as one kind
 * of thing in a conversation that holds both. Measured before: the answer sat
 * on a grey fill with no title, its tables framed again inside the fill, and a
 * reader scrolling back could not tell where one answer ended or what it was
 * about without reading its body.
 *
 * **Until the screen has a root, the card says the turn is at work.** A turn
 * reads first and places its screen last: the tools' results land in `/state`
 * one by one as each returns, and `/root` with every element comes in one go at
 * the end - 15 to 200 seconds later. The card counts those reads and the seconds
 * since it opened. Measured before: the spinner went with the first `/state`
 * patch, and an empty 34px card sat on screen for up to 97s, indistinguishable
 * from an answer that had died.
 *
 * **The line stays until the screen has something to draw** (`drawable`), not
 * merely a root: the screen's `/root` lands before the elements it names, and
 * a root Stack lands before its children. Measured before: one sample (~0.5s)
 * of an empty 34px card between the spinner and the answer.
 */

import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Card, CircularProgress, Stack, Typography } from '@mui/material'
import AgentSpecView from '@/components/agent-ui/AgentSpecView'
import Iconify from '@/components/iconify/Iconify'
import type { AgentSpec } from '@/types/component'
import type { AgentChatPhase } from '@/types/agent'

/** How often the waiting line's seconds move. */
const TICK_MS = 1000

export default function LibraryChatAnswerCard({
  spec,
  streaming,
  phase,
  startedAt,
  stopped = false,
}: {
  spec: AgentSpec | null
  streaming: boolean
  /**
   * The reader stopped it: with nothing drawn yet the card stays, the stop said
   * where the progress line was - measured before, the 56px card folded to a
   * caption on the stop.
   */
  stopped?: boolean
  /** The turn's last `step` - what the line says between two patches. */
  phase?: AgentChatPhase
  /** When the turn began, on this tab's clock - the seconds count from it, else from the card's mount. */
  startedAt?: number
}) {
  const { t } = useTranslation('chat')
  return (
    // A phone keeps the old box's 16px a side: every pixel there is a table's.
    // Its body is not read out as it lands (`aria-live="off"` inside the
    // transcript's log): the log says the answer arrived, by its title.
    <Card
      variant="outlined"
      aria-live="off"
      aria-busy={streaming}
      sx={{ alignSelf: 'stretch', px: { xs: 2, sm: 2.5 }, py: 2 }}
    >
      {stopped && !streaming && (spec === null || spec.root === '') ? (
        // The waiting line's own shape - a 14px glyph beside a body2 line - so
        // the card keeps its height when the stop takes the line's place.
        <Stack direction="row" alignItems="center" spacing={1.5}>
          <Iconify name="stop" width={14} sx={{ color: 'text.secondary' }} />
          <Typography variant="body2" sx={{ color: 'text.secondary' }}>
            {t('stopped')}
          </Typography>
        </Stack>
      ) : spec === null || (streaming ? !drawable(spec) : spec.root === '') ? (
        <AnswerProgress reads={Object.keys(spec?.state ?? {}).length} phase={phase} startedAt={startedAt} />
      ) : (
        <AgentSpecView spec={spec} settled={!streaming} />
      )}
    </Card>
  )
}

/**
 * Whether the screen draws anything yet: its root placed, and down from it an
 * element with no children - a text, a table, a rule - already landed.
 */
function drawable(spec: AgentSpec): boolean {
  const visited = new Set<string>()
  const lands = (id: string): boolean => {
    const element = spec.elements[id]
    if (element === undefined || visited.has(id)) return false
    visited.add(id)
    const children = element.children ?? []
    return children.length === 0 || children.some(lands)
  }
  return spec.root !== '' && lands(spec.root)
}

/**
 * The waiting line: a spinner, what the turn is at, and the seconds since the
 * turn began - the reader can tell a turn at work from a stuck one.
 *
 * What it is at is the server's `step` when there is one: measured on a 107s
 * turn, the last read returned at 28s and the line said "1단계 완료" until
 * 104s while the model composed its screen and sent it again three times.
 *
 * The seconds are the turn's, not the card's: a conversation opened again
 * mounts a new card, and counting from its mount started a 40-second turn at
 * 0 on every return (measured). The turn's start comes from the server as a
 * duration (`duration_ms`), so the two clocks are never compared.
 */
function AnswerProgress({ reads, phase, startedAt }: { reads: number; phase?: AgentChatPhase; startedAt?: number }) {
  const { t } = useTranslation('chat')
  const [mountedAt] = useState(() => Date.now())
  const from = startedAt ?? mountedAt
  const [now, setNow] = useState(mountedAt)
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), TICK_MS)
    return () => window.clearInterval(timer)
  }, [])
  const seconds = String(Math.max(0, Math.floor((now - from) / TICK_MS)))
  return (
    <Stack direction="row" alignItems="center" spacing={1.5}>
      <CircularProgress size={14} />
      {/* The status is the reads; the seconds move every second and are not announced. */}
      <Typography variant="body2" role="status" sx={{ color: 'text.secondary' }}>
        {/* The step the server said, else what the pages that landed show. */}
        {phase === 'answering'
          ? t('progress.answering')
          : phase === 'revising'
            ? t('progress.revising')
            : reads > 0
              ? t('progress.read', { reads: String(reads) })
              : phase === 'reading'
                ? t('progress.reading')
                : t('progress.started')}
      </Typography>
      {/* `text.secondary`, not disabled: the seconds are read, at 4.5:1 or more (2.73:1 before). */}
      <Typography variant="caption" aria-hidden sx={{ color: 'text.secondary' }}>
        {t('progress.elapsed', { seconds })}
      </Typography>
    </Stack>
  )
}
