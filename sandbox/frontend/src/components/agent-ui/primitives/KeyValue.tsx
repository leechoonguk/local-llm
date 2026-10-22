/**
 * KeyValue — one record's facts as label/value pairs, in `DetailField`'s
 * proportions: the caption above the value, laid in columns that reflow by the
 * box's own width (`fluidColumns`) - a half-width card keeps one, a phone one.
 *
 * The one-row table was the model's only way to show a single record, and it
 * read as a list of one. A value is usually bound to a row's field
 * (`{"$state": "/<ref>/data/items/0/title"}`), so it may not have
 * arrived: a skeleton while the turn runs, a dash once it has ended without one.
 */

import { useContext } from 'react'
import { Box, Skeleton, useTheme } from '@mui/material'
import type { ComponentRenderProps } from '@json-render/react'
import DetailField from '@/components/detail/DetailField'
import { SettledContext } from '@/components/agent-ui/settled'
import { isMissing, useFieldText } from '@/components/agent-ui/values'
import { fluidColumns } from '@/components/agent-ui/width'

const DEFAULT_COLUMNS = 2

/** Between two pairs, in theme spacing. */
const GAP = 2

/** The narrowest a pair's column reads at: a ten-digit report number on one line. */
const TRACK_MIN_WIDTH = 160

export interface KeyValueItem {
  label: string
  value: unknown
  /** The field the value came from, so a `*_date` reads as a date - as a table cell does. */
  key?: string
}

export interface KeyValueProps {
  items: KeyValueItem[]
  columns?: 1 | 2 | 3
}

export default function KeyValue({ element }: ComponentRenderProps<KeyValueProps>) {
  const settled = useContext(SettledContext)
  const valueText = useFieldText()
  const theme = useTheme()
  const columns = element.props.columns ?? DEFAULT_COLUMNS
  return (
    <Box
      sx={{
        display: 'grid',
        gap: GAP,
        gridTemplateColumns: fluidColumns(columns, theme.spacing(GAP), TRACK_MIN_WIDTH),
      }}
    >
      {element.props.items.map((item, index) => (
        <DetailField key={`${item.label}-${index}`} label={item.label}>
          {isMissing(item.value) && !settled ? (
            <Skeleton variant="text" width="60%" />
          ) : (
            valueText(item.key ?? '', item.value)
          )}
        </DetailField>
      ))}
    </Box>
  )
}
