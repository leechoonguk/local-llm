/**
 * The printed page's type scale, in points — what `components/agent-ui/pdf.tsx`
 * sets a report in.
 *
 * Not a typography variant: a variant is `rem` and responsive, and a page
 * neither reflows nor has a root font size. So the scale is its own, beside the
 * screen's, and owned here with the rest of the design values.
 */

export const PRINT_TYPE = {
  /** The face registered for the page — a Korean one; react-pdf's Helvetica has no Hangul. */
  family: 'NanumGothic',
  body: 9.5,
  small: 8,
  /** A chart's value and period labels. */
  axis: 7,
  /** A Metric's number. */
  metric: 20,
  heading: { 1: 16, 2: 13, 3: 11, 4: 10 },
  bold: 'bold',
} as const
