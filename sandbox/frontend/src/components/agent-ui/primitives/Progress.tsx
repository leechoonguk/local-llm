/**
 * Progress — one part of a whole as a bar: the label, the bar, and `value / max`
 * with its share.
 *
 * A share was a sentence ("86%가 이어진다") or a donut with two slices; a bar
 * says it in one line, and several bars compare. `value` and `max` are usually
 * bound to two totals (`{"$state": "/r1/total"}`), so either may not have
 * arrived: a skeleton while the turn runs, a dash once it has ended without one.
 * With no `max` the value is read as a percentage already.
 */

import { useContext } from 'react'
import { LinearProgress, Skeleton, Stack, Typography } from '@mui/material'
import type { ComponentRenderProps } from '@json-render/react'
import { SettledContext } from '@/components/agent-ui/settled'
import { isMissing, shown } from '@/components/agent-ui/values'
import type { Tone } from '@/components/agent-ui/values'

const PERCENT = 100

/** The bar's tone as the theme's colour - `default` is the action colour. */
const BAR_COLORS: Record<Tone, 'primary' | 'info' | 'success' | 'warning' | 'error'> = {
  default: 'primary',
  info: 'info',
  success: 'success',
  warning: 'warning',
  error: 'error',
}

export interface ProgressProps {
  label: string
  value: unknown
  max?: unknown
  tone?: Tone
}

/** Under this share a whole percent rounds to nothing: 1,267 of 492,354 read "0%". */
const FINE_BELOW = 10

/** The share as the reader reads it: whole percents, a decimal where a whole would round away. */
export function shareText(percent: number | null): string {
  if (percent === null) return shown(null)
  return percent < FINE_BELOW && percent > 0 ? `${percent.toFixed(1)}%` : `${Math.round(percent)}%`
}

/** The share as a percent, or null when either number is missing or the whole is zero. */
export function share(value: unknown, max: unknown): number | null {
  if (typeof value !== 'number') return null
  if (max === undefined || max === null) return Math.max(0, Math.min(PERCENT, value))
  if (typeof max !== 'number' || max <= 0) return null
  return Math.max(0, Math.min(PERCENT, (value / max) * PERCENT))
}

export default function Progress({ element }: ComponentRenderProps<ProgressProps>) {
  const settled = useContext(SettledContext)
  const { label, value, max, tone } = element.props
  const percent = share(value, max)
  const pending = !settled && (isMissing(value) || (max !== undefined && isMissing(max)))
  return (
    <Stack spacing={0.75}>
      {/* The figure goes under the label where the two do not fit beside each other (a phone's 230px). */}
      <Stack direction="row" justifyContent="space-between" alignItems="baseline" useFlexGap sx={{ flexWrap: 'wrap', columnGap: 2 }}>
        <Typography variant="subtitle2" component="p" sx={{ minWidth: 0, overflowWrap: 'anywhere' }}>
          {label}
        </Typography>
        {pending ? (
          <Skeleton variant="text" width={64} />
        ) : (
          <Typography variant="body2" sx={{ color: 'text.secondary' }}>
            {max === undefined || max === null ? '' : `${shown(value)} / ${shown(max)} · `}
            {shareText(percent)}
          </Typography>
        )}
      </Stack>
      <LinearProgress
        variant="determinate"
        value={percent ?? 0}
        color={BAR_COLORS[tone ?? 'default']}
        sx={{ height: 8, borderRadius: 1 }}
      />
    </Stack>
  )
}
