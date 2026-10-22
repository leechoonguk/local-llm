/**
 * Divider — a rule between two parts of an answer, with an optional word on it.
 *
 * MUI keeps the word on one line: measured, a sentence of a label ran 102px past
 * a phone's answer. The word wraps between two short rules instead.
 */

import { Divider as MuiDivider, Typography } from '@mui/material'
import type { ComponentRenderProps } from '@json-render/react'
import { present } from '@/components/agent-ui/values'

/** The shortest a rule beside a wrapped label keeps. */
const RULE_MIN_WIDTH = 16

/** The label wraps; the rules either side keep a stub. */
const WRAPPED_LABEL = {
  '& .MuiDivider-wrapper': { whiteSpace: 'normal', textAlign: 'center', overflowWrap: 'anywhere' },
  '&::before, &::after': { minWidth: RULE_MIN_WIDTH },
} as const

export interface DividerProps {
  label?: string
}

export default function Divider({ element }: ComponentRenderProps<DividerProps>) {
  const label = present(element.props.label)
  return (
    <MuiDivider sx={WRAPPED_LABEL}>
      {label !== null && (
        <Typography variant="caption" sx={{ color: 'text.secondary' }}>
          {label}
        </Typography>
      )}
    </MuiDivider>
  )
}
