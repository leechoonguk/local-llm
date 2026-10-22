/**
 * Grid — children in equal columns that reflow.
 *
 * A row Stack shares width by content and wraps by a floor; a grid keeps the
 * model's column count where the box holds it - three metrics stay three tiles
 * across, six cards make two rows of three.
 *
 * **The box decides, not the window.** The columns were the window's (one below
 * `sm`, two below `md`, all above), and the answer is narrower than the window:
 * measured at 1440 the answer was 738px and six columns gave each card 110px,
 * its title three syllables a line. Each track is now at least
 * `TRACK_MIN_WIDTH`, so a column drops wherever the box runs out - one column on
 * a phone's 230px answer, two in a half-width card.
 */

import { Box, useTheme } from '@mui/material'
import type { ComponentRenderProps } from '@json-render/react'
import { fluidColumns } from '@/components/agent-ui/width'

/** Gaps are the seed's 0–6 scale, which is MUI's own spacing units. */
const DEFAULT_GAP = 2

const DEFAULT_COLUMNS = 2

/** The narrowest a column reads at: a metric tile's figure, a card's title of two lines. */
const TRACK_MIN_WIDTH = 160

export interface GridProps {
  columns?: 1 | 2 | 3 | 4 | 5 | 6
  gap?: number
}

export default function Grid({ element, children }: ComponentRenderProps<GridProps>) {
  const theme = useTheme()
  const gap = element.props.gap ?? DEFAULT_GAP
  return (
    <Box
      sx={{
        display: 'grid',
        gap,
        gridTemplateColumns: fluidColumns(element.props.columns ?? DEFAULT_COLUMNS, theme.spacing(gap), TRACK_MIN_WIDTH),
      }}
    >
      {children}
    </Box>
  )
}
