/**
 * Badge — one word of state, as the app's `Label` (never a `Chip`, rule://frontend-design).
 *
 * The label is one line by design, and the model does not always write one
 * word: measured, a badge of a sentence ran 138px past a phone's answer. Past
 * the answer's width the label wraps - a word of state is still one line.
 */

import { Box } from '@mui/material'
import type { ComponentRenderProps } from '@json-render/react'
import Label from '@/components/label/Label'
import { shown } from '@/components/agent-ui/values'
import type { Tone } from '@/components/agent-ui/values'

/** The label's line gives way where the answer ends: wrapped lines, the label's own height at least. */
const WRAPPED_LABEL = {
  '& > span': { maxWidth: '100%', height: 'auto', minHeight: 24, py: 0.25, whiteSpace: 'normal', lineHeight: 1.5, overflowWrap: 'anywhere' },
} as const

export interface BadgeProps {
  text: unknown
  tone?: Tone
}

export default function Badge({ element }: ComponentRenderProps<BadgeProps>) {
  // Boxed: a label straight in a column stack stretches to the column's width.
  return (
    <Box sx={WRAPPED_LABEL}>
      <Label color={element.props.tone ?? 'default'}>{shown(element.props.text)}</Label>
    </Box>
  )
}
