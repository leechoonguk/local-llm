/**
 * The frame the three charts stand in — the one place a chart's title, its
 * height and its three states are decided.
 *
 * Extracted because three primitives draw it and it owns an invariant each of
 * them would otherwise decide on its own: bound data that has not arrived is a
 * skeleton of the chart's own height while the turn runs, and a dataset that
 * is missing or empty after it is one sentence in that same space — a chart
 * whose height jumped when its data landed pushed the whole answer down.
 */

import { useContext } from 'react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Box, Skeleton, Stack, Typography } from '@mui/material'
import type { ChartPoint } from '@/components/agent-ui/chart'
import { SettledContext } from '@/components/agent-ui/settled'
import { present, shown } from '@/components/agent-ui/values'
import { useAnswerWidth } from '@/components/agent-ui/width'

/** A chart's height when the model names none: room for axes and a dozen bars. */
export const CHART_DEFAULT_HEIGHT = 280

/** Read by a screen reader, drawn nowhere: the chart's figures as a table. */
const SCREEN_READER_ONLY = {
  position: 'absolute',
  width: '1px',
  height: '1px',
  margin: '-1px',
  overflow: 'hidden',
  clip: 'rect(0 0 0 0)',
  whiteSpace: 'nowrap',
} as const

interface ChartFrameProps {
  title: string | undefined
  /** The bound rows as points, or null while the binding has delivered no array. */
  points: ChartPoint[] | null
  height: number | undefined
  /** The plot, given the points, the height and the width the frame leaves it (0 until measured). */
  children: (points: ChartPoint[], height: number, width: number) => ReactNode
}

/**
 * **A chart says what it shows to a reader who cannot see it.** The plot is one
 * `role="img"` named by its title and a sentence (how many parts, the largest),
 * and every point is a row of a table drawn nowhere - measured before: an SVG
 * with no role, name or description, so a screen reader read its tick labels
 * one by one, the clipped `20,0…` included.
 *
 * The frame also measures the width the plot gets, so a chart can choose its
 * shape by the room it has: a bar chart's eight long names did not fit under
 * a 266px plot, and the axis showed two of them.
 */
export default function ChartFrame({ title, points, height, children }: ChartFrameProps) {
  const { t: tCommon } = useTranslation('common')
  const { t } = useTranslation('chat')
  const settled = useContext(SettledContext)
  const [frame, measured] = useAnswerWidth()
  const width = measured ?? 0
  const heading = present(title)
  const plotHeight = height ?? CHART_DEFAULT_HEIGHT
  const largest =
    points === null || points.length === 0
      ? null
      : points.reduce((top, point) => (point.value > top.value ? point : top))
  const summary =
    points === null || largest === null
      ? ''
      : t('chart.summary', { parts: shown(points.length), top: largest.label, value: shown(largest.value) })
  return (
    <Stack ref={frame} spacing={1} sx={{ p: 2, border: 1, borderColor: 'divider', borderRadius: 1.5 }}>
      {heading !== null && (
        <Typography variant="subtitle2" component="p">
          {heading}
        </Typography>
      )}
      {points === null && !settled && <Skeleton variant="rounded" height={plotHeight} />}
      {((points === null && settled) || points?.length === 0) && (
        <Box sx={{ height: plotHeight, display: 'grid', placeItems: 'center' }}>
          <Typography variant="body2" sx={{ color: 'text.secondary' }}>
            {tCommon('messages.no_data')}
          </Typography>
        </Box>
      )}
      {points !== null && points.length > 0 && (
        <>
          <Box role="img" aria-label={heading === null ? summary : `${heading}. ${summary}`}>
            {width > 0 && children(points, plotHeight, width)}
          </Box>
          <Box component="table" sx={SCREEN_READER_ONLY}>
            {heading !== null && <caption>{heading}</caption>}
            <tbody>
              {points.map((point, index) => (
                <tr key={index}>
                  <th scope="row">{point.label}</th>
                  <td>{shown(point.value)}</td>
                </tr>
              ))}
            </tbody>
          </Box>
        </>
      )}
    </Stack>
  )
}
