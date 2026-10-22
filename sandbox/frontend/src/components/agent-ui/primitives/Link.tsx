/**
 * Link — a word that goes somewhere: a screen of this app, or a page outside.
 *
 * An answer that ends "see the title list" now takes the reader there,
 * filters and all (a screen path with its query string). A path is routed
 * inside the app; a URL opens in a new tab. Anything else - a `javascript:`
 * href above all - is not a link at all, only its label.
 *
 * It stands on a line of its own, so under a finger it answers the line's full
 * 44px (`TOUCH_REACH_SX`) - measured, a 22px link on a phone; and a URL as its
 * own label breaks where the answer ends instead of running 264px past it.
 */

import { Link as MuiLink, Typography } from '@mui/material'
import { Link as RouterLink } from 'react-router-dom'
import type { ComponentRenderProps } from '@json-render/react'
import { safeUrl } from '@/components/agent-ui/values'
import { TOUCH_REACH_SX } from '@/theme/overrides'

/** A link on a line of its own: a finger's reach, and a long label wrapped. */
const LINE_LINK = { ...TOUCH_REACH_SX, overflowWrap: 'anywhere' } as const

export interface LinkProps {
  label: string
  href: string
}

export default function Link({ element }: ComponentRenderProps<LinkProps>) {
  const { label } = element.props
  const href = safeUrl(element.props.href)
  if (href === null) {
    return (
      <Typography variant="body2" sx={{ overflowWrap: 'anywhere' }}>
        {label}
      </Typography>
    )
  }
  if (href.startsWith('/')) {
    return (
      <MuiLink component={RouterLink} to={href} variant="body2" sx={LINE_LINK}>
        {label}
      </MuiLink>
    )
  }
  return (
    <MuiLink href={href} target="_blank" rel="noopener noreferrer" variant="body2" sx={LINE_LINK}>
      {label}
    </MuiLink>
  )
}
