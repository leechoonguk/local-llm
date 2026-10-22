/**
 * The rows a chart is bound to, read into the points it plots.
 *
 * One reading for the three charts: a binding that has not delivered an array
 * is "not yet" (null), and a row's number is read as a number whatever the
 * tool typed it - a count arrives as an int, a measurement as a decimal string.
 */

/**
 * One plotted point: the category or period as a reader reads it, and its number.
 * A type alias, not an interface: the chart's `dataset` wants an index-signature
 * record, which an alias satisfies structurally and an interface does not.
 */
export type ChartPoint = {
  label: string
  value: number
}

/** The bound value as rows, or null while it is not an array yet. */
export function chartRows(data: unknown): Record<string, unknown>[] | null {
  return Array.isArray(data) ? (data as Record<string, unknown>[]) : null
}

/**
 * Each row as a point: its `labelKey` worded for a reader, its `valueKey` as a number.
 *
 * Rows that carry neither key are no points: measured on a stored answer, a bar
 * chart bound to fifty search rows by `label`/`value` - keys a search row does
 * not have - drew fifty bars named `—` of height 0, and its text alternative
 * read "50 items, the largest — 0". Nothing plotted is the frame's empty sentence.
 */
export function plotted(
  rows: Record<string, unknown>[],
  labelKey: string,
  valueKey: string,
  word: (value: unknown) => string,
): ChartPoint[] {
  if (!rows.some((row) => row[labelKey] !== undefined && row[valueKey] !== undefined)) return []
  return rows.map((row) => ({ label: word(row[labelKey]), value: Number(row[valueKey]) || 0 }))
}

/**
 * The most parts a donut keeps apart; past it the smallest are one slice. The
 * catalog's own description says six - measured on a report, a donut of twenty
 * slices read as stripes and its legend ran past the chart.
 */
export const PIE_SLICES_MAX = 6

/**
 * The points as a donut draws them: the largest `PIE_SLICES_MAX - 1` apart, and
 * the rest summed under `other` - so a whole of twenty parts still adds up.
 */
export function folded(points: ChartPoint[], other: string): ChartPoint[] {
  if (points.length <= PIE_SLICES_MAX) return points
  const largest = [...points].sort((a, b) => b.value - a.value)
  const kept = largest.slice(0, PIE_SLICES_MAX - 1)
  const rest = largest.slice(PIE_SLICES_MAX - 1).reduce((sum, point) => sum + point.value, 0)
  return [...kept, { label: other, value: rest }]
}
