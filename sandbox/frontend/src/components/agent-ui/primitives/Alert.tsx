/**
 * Alert — a caution or a note, in the theme's alert tones; an empty title is no title.
 *
 * MUI's message box scrolls what it cannot wrap: measured, a URL in the text
 * scrolled 330px sideways inside a phone's alert. A long word breaks instead.
 */

import { Alert as MuiAlert, AlertTitle } from '@mui/material'
import type { ComponentRenderProps } from '@json-render/react'
import { present } from '@/components/agent-ui/values'
import type { Tone } from '@/components/agent-ui/values'

/** The message wraps a word it cannot fit rather than scroll it. */
const WRAPPED_MESSAGE = { '& .MuiAlert-message': { minWidth: 0, overflowWrap: 'anywhere' } } as const

export interface AlertProps {
  tone?: Tone
  title?: string
  text: string
}

export default function Alert({ element }: ComponentRenderProps<AlertProps>) {
  const title = present(element.props.title)
  const tone = element.props.tone
  // `default` has no alert of its own: it reads as information.
  return (
    <MuiAlert severity={tone === undefined || tone === 'default' ? 'info' : tone} sx={WRAPPED_MESSAGE}>
      {title !== null && <AlertTitle>{title}</AlertTitle>}
      {element.props.text}
    </MuiAlert>
  )
}
