/**
 * List — items one under another, bulleted or numbered.
 *
 * Recommendations and reasons were written as one paragraph with line breaks,
 * which a reader cannot scan. The items are the model's own strings, or a
 * bound page (`{"$state": "/<ref>/data/items"}`) read through `textKey` - a
 * ranking's `label`, a title's `title`. A bound page that has not
 * arrived is skeleton lines while the turn runs and nothing after it.
 */

import { useContext } from 'react'
import { List as MuiList, ListItem, ListItemText, Skeleton, Typography } from '@mui/material'
import type { ComponentRenderProps } from '@json-render/react'
import { SettledContext } from '@/components/agent-ui/settled'
import { useFieldText } from '@/components/agent-ui/values'

/** Placeholder lines while the bound tool is still running. */
const LOADING_LINES = 3

/** The marker column: wide enough for `10.` at `body2`. */
const MARKER_WIDTH = 24

export interface ListProps {
  items: unknown
  textKey?: string
  ordered?: boolean
}

export default function List({ element }: ComponentRenderProps<ListProps>) {
  const settled = useContext(SettledContext)
  const itemText = useFieldText()
  const { items, textKey, ordered } = element.props
  const rows = Array.isArray(items) ? items : null
  if (rows === null) {
    if (settled) return null
    return (
      <MuiList disablePadding>
        {Array.from({ length: LOADING_LINES }, (_, index) => (
          <ListItem key={index} disableGutters sx={{ py: 0.5 }}>
            <Skeleton variant="text" width="70%" />
          </ListItem>
        ))}
      </MuiList>
    )
  }
  return (
    <MuiList disablePadding>
      {rows.map((row, index) => {
        const value =
          row !== null && typeof row === 'object'
            ? textKey !== undefined
              ? (row as Record<string, unknown>)[textKey]
              : rowWords(row as Record<string, unknown>)
            : row
        return (
          <ListItem key={index} disableGutters sx={{ py: 0.5, alignItems: 'flex-start' }}>
            <Typography
              variant="body2"
              sx={{ width: MARKER_WIDTH, flexShrink: 0, color: 'text.secondary' }}
            >
              {ordered === true ? `${index + 1}.` : '•'}
            </Typography>
            <ListItemText
              primary={itemText(textKey ?? '', value)}
              slotProps={{ primary: { variant: 'body2' } }}
              sx={{ m: 0, minWidth: 0, overflowWrap: 'anywhere' }}
            />
          </ListItem>
        )
      })}
    </MuiList>
  )
}

/**
 * A row with no `textKey` as the words it holds, never as JSON. The server
 * refuses such a List now; a stored answer from before still printed
 * `{"label":"…","value":12}` as the item.
 */
function rowWords(row: Record<string, unknown>): string {
  return Object.values(row)
    .filter((value) => typeof value === 'string' || typeof value === 'number')
    .map(String)
    .join(' · ')
}
