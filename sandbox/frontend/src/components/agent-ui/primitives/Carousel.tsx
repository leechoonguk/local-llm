/**
 * Carousel — a handful of cards, side by side.
 *
 * A handful of picks (three recommended titles) reads as a row of cards. Each
 * item is a title and a line under it, as the seed shapes it.
 *
 * **Two forms, by the width the answer gives it.** The row scrolled sideways at
 * every width: measured at 1440, six cards ran 782px past a 738px answer with no
 * scrollbar in view, and a mouse had no way across. So where two cards fit
 * side by side (`GRID_MIN_WIDTH`) the cards wrap into rows and every one is in
 * view; on a phone (`CarouselPhone`) they are one card a swipe, the next one's
 * edge showing that there is more, each swipe landing on a card.
 */

import { Box, Card, Stack, Typography } from '@mui/material'
import type { ComponentRenderProps } from '@json-render/react'
import { present } from '@/components/agent-ui/values'
import { useAnswerWidth } from '@/components/agent-ui/width'

/** One card's narrowest width in the wrapping rows. */
const CARD_MIN_WIDTH = 220

/** Between two cards, in theme spacing. */
const GAP = 2

/** Two cards and the gap between them: under this the phone's swipe is drawn. */
const GRID_MIN_WIDTH = CARD_MIN_WIDTH * 2 + GAP * 8

/** A phone's card: most of the answer, the next card's edge in view. */
const PHONE_CARD_SHARE = '85%'

export interface CarouselItem {
  title?: string
  description?: string
}

export interface CarouselProps {
  items: CarouselItem[]
}

export default function Carousel({ element }: ComponentRenderProps<CarouselProps>) {
  const [box, width] = useAnswerWidth()
  const items = element.props.items
  return (
    <Box ref={box}>
      {width !== null && width < GRID_MIN_WIDTH ? (
        <CarouselPhone items={items} />
      ) : (
        <Box sx={{ display: 'grid', gap: GAP, gridTemplateColumns: `repeat(auto-fill, minmax(${CARD_MIN_WIDTH}px, 1fr))` }}>
          {items.map((item, index) => (
            <CarouselCard key={index} item={item} />
          ))}
        </Box>
      )}
    </Box>
  )
}

/** The phone's form: one card a swipe, snapping to each, the swipe kept inside the row. */
function CarouselPhone({ items }: { items: CarouselItem[] }) {
  return (
    <Box
      sx={{
        display: 'flex',
        gap: GAP,
        overflowX: 'auto',
        overscrollBehaviorX: 'contain',
        scrollSnapType: 'x mandatory',
        pb: 1,
        '& > *': { flex: `0 0 ${PHONE_CARD_SHARE}`, scrollSnapAlign: 'start' },
      }}
    >
      {items.map((item, index) => (
        <CarouselCard key={index} item={item} />
      ))}
    </Box>
  )
}

function CarouselCard({ item }: { item: CarouselItem }) {
  const title = present(item.title)
  const description = present(item.description)
  return (
    <Card sx={{ p: 2.5, minWidth: 0 }}>
      <Stack spacing={0.5}>
        {title !== null && (
          <Typography variant="subtitle1" component="p" sx={{ overflowWrap: 'anywhere' }}>
            {title}
          </Typography>
        )}
        {description !== null && (
          <Typography variant="body2" sx={{ color: 'text.secondary', overflowWrap: 'anywhere' }}>
            {description}
          </Typography>
        )}
      </Stack>
    </Card>
  )
}
