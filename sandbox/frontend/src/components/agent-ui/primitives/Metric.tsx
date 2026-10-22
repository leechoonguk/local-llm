/**
 * Metric — one number, large: a tile with the caption above and the hint
 * below, the proportion `StatCard` gives a dashboard number.
 *
 * A `tone` tints the tile and its number the way `StatCard` colours a
 * dashboard figure - a count of failures reads as a caution, a count of
 * passes as good news; `default` is the neutral tile. The value is usually
 * bound to a tool's total, so it may not have arrived: a skeleton while the
 * turn runs, a dash once it has ended without one.
 *
 * **The figure fits its tile.** A number has nowhere to break, and at `h3` a
 * ten-digit count is ~230px: measured at 1440, four tiles in a 738px answer
 * printed `1,234,567,890` 127px into the next tile, and a phone's 230px answer
 * pushed a fifteen-digit total 59px past its edge. So the figure steps down the
 * type scale (`FIGURE_STEPS`) until it fits the tile it was given, and only a
 * figure too long for the smallest step wraps - between digits, never past the
 * edge. A narrow tile (`PHONE_TILE_WIDTH`) also gives its padding to the figure.
 */

import { useContext, useLayoutEffect, useRef, useState } from 'react'
import { Skeleton, Stack, Typography, alpha, useTheme } from '@mui/material'
import type { ComponentRenderProps } from '@json-render/react'
import { SettledContext } from '@/components/agent-ui/settled'
import { isMissing, present, shown } from '@/components/agent-ui/values'
import type { Tone } from '@/components/agent-ui/values'
import { useAnswerWidth } from '@/components/agent-ui/width'

/** The skeleton's width: about four digits at `h3`. */
const LOADING_WIDTH = 96

/** How much of the tone washes the tile - `StatCard`'s own tint. */
const TILE_TINT = 0.08

/** The figure's sizes, largest first: each is tried until the figure fits its tile. */
const FIGURE_STEPS = ['h3', 'h4', 'h5', 'h6'] as const

/** A tile narrower than this (padding included) is a phone's or a grid track's: its padding goes to the figure. */
const PHONE_TILE_WIDTH = 200

/** The tile's padding, in theme spacing: wide, and the phone's. */
const TILE_INSET = 2.5
const PHONE_TILE_INSET = 2

export interface MetricProps {
  label: string
  value: unknown
  hint?: string
  tone?: Tone
}

export default function Metric({ element }: ComponentRenderProps<MetricProps>) {
  const settled = useContext(SettledContext)
  const theme = useTheme()
  const hint = present(element.props.hint)
  const known = !isMissing(element.props.value)
  const tone = element.props.tone ?? 'default'
  const toned = tone === 'default' ? null : theme.palette[tone]
  // A tone's dark reads on the light tint and its light on the dark one (rule://frontend-design).
  const numberColor =
    toned === null ? 'text.primary' : theme.palette.mode === 'light' ? toned.dark : toned.light
  const figure = shown(element.props.value)
  const [tile, width] = useAnswerWidth('border')
  const number = useRef<HTMLParagraphElement>(null)
  // The size fitted to one width and one figure: a new either starts again from the largest.
  const fitting = `${width}|${figure}`
  const [fitted, setFitted] = useState({ fitting, step: 0 })
  const step = fitted.fitting === fitting ? fitted.step : 0
  // Step down while the figure runs past its tile.
  useLayoutEffect(() => {
    const element = number.current
    if (element !== null && element.scrollWidth > element.clientWidth && step < FIGURE_STEPS.length - 1) {
      setFitted({ fitting, step: step + 1 })
    }
  }, [fitting, step])
  const last = step === FIGURE_STEPS.length - 1
  return (
    <Stack
      ref={tile}
      spacing={0.5}
      sx={{
        p: width !== null && width < PHONE_TILE_WIDTH ? PHONE_TILE_INSET : TILE_INSET,
        borderRadius: 1.5,
        bgcolor: toned === null ? 'background.neutral' : alpha(toned.main, TILE_TINT),
      }}
    >
      <Typography variant="subtitle2" component="p" sx={{ color: 'text.secondary', overflowWrap: 'anywhere' }}>
        {element.props.label}
      </Typography>
      {known || settled ? (
        <Typography
          ref={number}
          variant={FIGURE_STEPS[step]}
          component="p"
          sx={{ color: numberColor, ...(last ? { overflowWrap: 'anywhere' } : { whiteSpace: 'nowrap', overflow: 'hidden' }) }}
        >
          {figure}
        </Typography>
      ) : (
        <Skeleton variant="text" width={LOADING_WIDTH} sx={{ typography: 'h3' }} />
      )}
      {hint !== null && (
        <Typography variant="caption" sx={{ color: 'text.secondary', overflowWrap: 'anywhere' }}>
          {hint}
        </Typography>
      )}
    </Stack>
  )
}
