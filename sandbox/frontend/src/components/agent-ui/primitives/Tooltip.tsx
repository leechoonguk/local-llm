/**
 * Tooltip — a word or phrase that shows more on hover; the mark says there is more.
 *
 * A phone has no hover, and MUI opens a tooltip on a 700ms press nobody makes;
 * a shorter `enterTouchDelay` still loses to a quick tap, whose touchend clears
 * the timer before it fires (measured: a tap showed nothing at 0ms). So a tap
 * opens it itself, and it stays long enough to read (`READ_TIME`) - the
 * `mouseleave` a phone sends after the tap does not close it (measured: shut
 * within 500ms). Under a finger its phrase answers 44px (`TOUCH_REACH_SX`). A
 * pointer's hover and a key's focus open it as before.
 */

import { useRef, useState } from 'react'
import { Tooltip as MuiTooltip, Typography } from '@mui/material'
import type { ComponentRenderProps } from '@json-render/react'
import { TOUCH_REACH_SX } from '@/theme/overrides'

/** How long a tapped tooltip stays, in milliseconds: a sentence's reading. */
const READ_TIME = 4000

export interface TooltipProps {
  text: string
  content: string
}

export default function Tooltip({ element }: ComponentRenderProps<TooltipProps>) {
  const [open, setOpen] = useState(false)
  /** Whether the last thing that reached it was a finger: its mouseleave is no leaving. */
  const touched = useRef(false)
  return (
    <MuiTooltip
      title={element.props.content}
      arrow
      open={open}
      onOpen={() => setOpen(true)}
      onClose={(event) => {
        if (!(touched.current && event.type === 'mouseleave')) setOpen(false)
      }}
      leaveTouchDelay={READ_TIME}
    >
      <Typography
        variant="body2"
        component="span"
        tabIndex={0}
        onTouchStart={() => {
          touched.current = true
        }}
        onMouseEnter={(event) => {
          // A real pointer: the browser's emulated mouse events after a tap carry no movement.
          if (event.movementX !== 0 || event.movementY !== 0) touched.current = false
        }}
        onClick={() => setOpen(true)}
        sx={{
          ...TOUCH_REACH_SX,
          textDecoration: 'underline dotted',
          textUnderlineOffset: 3,
          cursor: 'help',
          overflowWrap: 'anywhere',
        }}
      >
        {element.props.text}
      </Typography>
    </MuiTooltip>
  )
}
