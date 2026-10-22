/** Spinner — a turning indicator with an optional word beside it. */

import { CircularProgress, Stack, Typography } from '@mui/material'
import type { ComponentRenderProps } from '@json-render/react'
import { present } from '@/components/agent-ui/values'

/** The ring's diameter per size, in pixels. */
const SIZES = { sm: 16, md: 24, lg: 40 } as const

export interface SpinnerProps {
  size?: 'sm' | 'md' | 'lg'
  label?: string
}

export default function Spinner({ element }: ComponentRenderProps<SpinnerProps>) {
  const label = present(element.props.label)
  return (
    <Stack direction="row" alignItems="center" spacing={1.5}>
      <CircularProgress size={SIZES[element.props.size ?? 'md']} />
      {label !== null && (
        <Typography variant="body2" sx={{ minWidth: 0, color: 'text.secondary', overflowWrap: 'anywhere' }}>
          {label}
        </Typography>
      )}
    </Stack>
  )
}
