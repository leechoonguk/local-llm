/**
 * Text — one paragraph; its line breaks are the model's and are kept, and a
 * word longer than the line (a URL, an id) breaks where the answer ends.
 */

import { Typography } from '@mui/material'
import type { ComponentRenderProps } from '@json-render/react'

export interface TextProps {
  text: string
  tone?: 'default' | 'secondary'
}

export default function Text({ element }: ComponentRenderProps<TextProps>) {
  return (
    <Typography
      variant="body2"
      sx={{
        whiteSpace: 'pre-line',
        overflowWrap: 'anywhere',
        color: element.props.tone === 'secondary' ? 'text.secondary' : 'text.primary',
      }}
    >
      {element.props.text}
    </Typography>
  )
}
