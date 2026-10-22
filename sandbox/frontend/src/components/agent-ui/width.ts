/**
 * The width the answer gives a primitive — measured on the primitive's own box,
 * never read off the window.
 *
 * One hook for every primitive that has a phone form of its own
 * (`PHONE_FORMS` in `registry.ts`): the same window holds a wide answer, an
 * answer beside the history and a metric tile a sixth of a card wide, so the
 * window's breakpoint answered the wrong question. Measured: at 1440 the answer
 * is 738px and a six-column grid gave each card 110px, while at 600 the answer
 * is 486px - the window said "tablet" both times.
 *
 * The width is null until the first measurement, so a primitive draws its wide
 * form for one frame at most and never decides on a guess.
 */

import { useLayoutEffect, useRef, useState } from 'react'
import type { RefObject } from 'react'

/**
 * The answer's width on the narrowest phone (320px): the box a phone form is
 * proven at, and the widest a primitive may fix a length to (rule://frontend-agent-ui).
 */
export const PHONE_ANSWER_WIDTH = 230

/**
 * The box's width: inside its padding (`content`, what a plot or a table is
 * given), or with it (`border`) - for a box whose padding is part of its phone
 * form. A tile that took its phone padding below a content width grew past
 * that width and dropped it again: measured, a metric switching 195 <-> 203px
 * every frame.
 */
export function useAnswerWidth<T extends HTMLElement = HTMLDivElement>(
  measured: 'content' | 'border' = 'content',
): [RefObject<T | null>, number | null] {
  const box = useRef<T>(null)
  const [width, setWidth] = useState<number | null>(null)
  useLayoutEffect(() => {
    const element = box.current
    if (element === null || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(([entry]) =>
      setWidth(Math.floor(measured === 'border' ? (entry.borderBoxSize[0]?.inlineSize ?? 0) : entry.contentRect.width)),
    )
    observer.observe(element)
    return () => observer.disconnect()
  }, [measured])
  return [box, width]
}

/**
 * Up to `columns` equal tracks, none narrower than `trackMin`: the grid keeps
 * the model's count where the box holds it and drops a column at a time where
 * it does not - one column on a phone, two in a half-width card - by the box's
 * own width, with no breakpoint. `gap` is the grid's gap as CSS (`theme.spacing`).
 */
export function fluidColumns(columns: number, gap: string, trackMin: number): string {
  const share = `calc((100% - ${columns - 1} * ${gap}) / ${columns})`
  return `repeat(auto-fill, minmax(min(100%, max(${trackMin}px, ${share})), 1fr))`
}
