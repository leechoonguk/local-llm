/**
 * Popover — a small button that opens a note beside it; for a definition or a caveat.
 *
 * A URL in the note breaks where the note ends: measured, unbroken it scrolled
 * the note 292px sideways inside a phone's 288px popover.
 */

import { useState } from 'react'
import type { MouseEvent } from 'react'
import { Box, Button, Popover as MuiPopover, Typography } from '@mui/material'
import type { ComponentRenderProps } from '@json-render/react'

/** The note's widest, so a long caveat wraps instead of spanning the pane. */
const CONTENT_MAX_WIDTH = 320

export interface PopoverProps {
  trigger: string
  content: string
}

export default function Popover({ element }: ComponentRenderProps<PopoverProps>) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  return (
    <Box>
      <Button size="small" variant="outlined" onClick={(event: MouseEvent<HTMLElement>) => setAnchor(event.currentTarget)}>
        {element.props.trigger}
      </Button>
      <MuiPopover
        open={anchor !== null}
        anchorEl={anchor}
        onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
      >
        <Typography variant="body2" sx={{ p: 2, maxWidth: CONTENT_MAX_WIDTH, whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}>
          {element.props.content}
        </Typography>
      </MuiPopover>
    </Box>
  )
}
