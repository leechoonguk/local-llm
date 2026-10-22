/**
 * Stack — children stacked down or across.
 *
 * Across, the children share the width and wrap when it runs out: a metric
 * beside an alert shared 580px as 140/440 by content, and a phone had no room
 * for either. Equal shares with a floor keep the pair even and put the second
 * under the first when the row is too narrow.
 */

import { Stack as MuiStack } from '@mui/material'
import type { ComponentRenderProps } from '@json-render/react'

/** Gaps are the seed's 0–6 scale, which is MUI's own spacing units. */
const DEFAULT_GAP = 2

/** The narrowest a child of a row keeps before the row wraps. */
const ROW_CHILD_MIN_WIDTH = 220

export interface StackProps {
  direction?: 'column' | 'row'
  gap?: number
}

export default function Stack({ element, children }: ComponentRenderProps<StackProps>) {
  const row = element.props.direction === 'row'
  return (
    <MuiStack
      direction={row ? 'row' : 'column'}
      spacing={element.props.gap ?? DEFAULT_GAP}
      useFlexGap
      sx={row ? { flexWrap: 'wrap', '& > *': { flex: '1 1 0', minWidth: ROW_CHILD_MIN_WIDTH } } : undefined}
    >
      {children}
    </MuiStack>
  )
}
