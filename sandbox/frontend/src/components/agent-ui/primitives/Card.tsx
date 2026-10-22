/**
 * Card — a titled section, in `DetailSection`'s proportions: title row, rule,
 * spaced body.
 *
 * Each part is drawn only when it has something in it. The model writes
 * `title: ""` for "no title", which drew an empty header; and a card with no
 * children drew an empty padded body under a rule, which read as content that
 * failed to load (measured on the preview, 40px).
 *
 * **A table in a card is the card's.** A `Table` draws its own frame for when it
 * stands on the chat pane; inside a card that was a second rule 20px inside
 * the first, and on a phone the two paddings and the answer's own left the
 * table 260px of a 390px screen. So the card's body lets a table reach its
 * edges - its side rules and corners go, the card's are enough - and a table
 * that ends the card ends at its bottom edge.
 */

import { Card as MuiCard, Divider, Stack, Typography } from '@mui/material'
import type { ComponentRenderProps } from '@json-render/react'
import { present } from '@/components/agent-ui/values'

/** The card body's padding, in theme spacing - the distance a table bleeds back out. */
const BODY_INSET = 2.5

/** A table (or its phone list, the same container) reaching the card's edges. */
const TABLE_BLEED = {
  '& > .MuiTableContainer-root': {
    mx: -BODY_INSET,
    width: 'auto',
    borderLeft: 0,
    borderRight: 0,
    borderRadius: 0,
    '&:last-child': { mb: -BODY_INSET, borderBottom: 0 },
  },
} as const

export interface CardProps {
  title?: string
  description?: string
}

export default function Card({ element, children }: ComponentRenderProps<CardProps>) {
  const title = present(element.props.title)
  const description = present(element.props.description)
  const filled = (element.children?.length ?? 0) > 0
  return (
    <MuiCard>
      {title !== null && (
        <Stack spacing={0.5} sx={{ px: 2.5, py: 2 }}>
          <Typography variant="subtitle1" component="h3" sx={{ overflowWrap: 'anywhere' }}>
            {title}
          </Typography>
          {description !== null && (
            <Typography variant="body2" sx={{ color: 'text.secondary', overflowWrap: 'anywhere' }}>
              {description}
            </Typography>
          )}
        </Stack>
      )}
      {title !== null && filled && <Divider />}
      {filled && (
        <Stack spacing={2} sx={{ p: BODY_INSET, ...TABLE_BLEED }}>
          {children}
        </Stack>
      )}
    </MuiCard>
  )
}
