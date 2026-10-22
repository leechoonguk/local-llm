/**
 * Heading — a title line at one of four levels, as the app's own type scale.
 *
 * The level is the outline's as well as the size's. MUI maps `h6` and both
 * subtitles to `<h6>`, so an answer's title (level 2) was an `<h6>` straight
 * under the page's `<h1>` - five levels skipped, and every heading of every
 * answer the same level to a screen reader. An answer sits under the page's
 * `h1`, so its top levels are `h2` and the rest step down from there.
 */

import { Typography } from '@mui/material'
import type { ComponentRenderProps } from '@json-render/react'

/** A heading level as the MUI variant it becomes. */
const VARIANTS = { 1: 'h5', 2: 'h6', 3: 'subtitle1', 4: 'subtitle2' } as const

/** A heading level as the element it is in the page's outline, under the page's `h1`. */
const ELEMENTS = { 1: 'h2', 2: 'h2', 3: 'h3', 4: 'h4' } as const

export interface HeadingProps {
  text: string
  level?: 1 | 2 | 3 | 4
}

export default function Heading({ element }: ComponentRenderProps<HeadingProps>) {
  const level = element.props.level ?? 2
  return (
    <Typography variant={VARIANTS[level]} component={ELEMENTS[level]} sx={{ overflowWrap: 'anywhere' }}>
      {element.props.text}
    </Typography>
  )
}
