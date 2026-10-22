/**
 * Table — a bound list as rows.
 *
 * Framed, because it stands on the white chat pane as often as inside a card;
 * ruled, because rows of names and dates with no line between them read as one
 * paragraph (measured on the first live answers: MUI's bare table showed no
 * rule a reader could see). A cell clips and completes itself on hover, dates
 * read as dates and numbers align right with separators.
 *
 * Rows that have not arrived are skeleton rows while the turn runs; after it,
 * no rows are the `empty` sentence - "loading" and "none" are different facts.
 *
 * A bound page is up to fifty rows, and fifty rows in a chat bubble was a
 * screen and a half to scroll past to reach the next question (measured on the
 * first long answers). Past one page the table pages itself, in the list screens'
 * footer and words, so the answer keeps its height and the rows are still there.
 *
 * The page is rarely the whole: the server binds `total` to the result's own
 * count, and when the rows are fewer the table says "20 / 39,325" - twenty
 * rows of a much larger result otherwise read as all of them. It binds `query`
 * too, the request the page is one page of, and where the screen serves an
 * export (`ResultExportContext`) the table offers the whole as an Excel
 * workbook read again by it, named by the server for its rows - a PDF of tens
 * of thousands of rows would be thousands of pages.
 *
 * **A row of an entity with a record opens it over the conversation.** The
 * bound request names the entity its rows are (`query.record`) and each row
 * carries its `id`; the screen drawing the answer says what opening such a
 * row does (`RecordScreensContext`) - a record dialog over the chat, whose
 * close returns to the conversation, which never left. The first cell is a
 * link a key reaches with Tab and opens with Enter, and the rest of the row
 * answers a click the same way.
 *
 * **It never scrolls sideways.** A table that did sat inside the transcript,
 * itself a scroll: measured at 1280x720, six columns ran 307px past a pane
 * whose rows were taller than the transcript, so its scrollbar was never in
 * view and the table read as clipped, and a trackpad moved the page both ways.
 * A cell wraps to `CELL_LINES` lines and clips there, its whole on hover
 * (`ClippedText lines`), between words; a column of one-word values - a
 * number, a date, a code - is never broken (measured: "1,234 / ,567" and
 * "2025- / 02-19" when every cell could break anywhere).
 *
 * **Where the columns do not fit, each row is a card.** Six columns made a
 * 990px table in a 300px pane: one column in view at 390, none at 320, and
 * nothing said the rest was sideways. When the table's own measured width
 * gives a column less than `COLUMN_MIN_WIDTH` - a phone, a narrow window, a
 * pane beside the history - a row reads as the list screens' phone cards do
 * do: the first column is its title - the record link, when
 * there is one - and the rest are labelled lines, wrapped rather than clipped.
 * Five to a page, so a page is about one screen.
 *
 * **One count, said once.** The caption said "표시 50행 / 전체 1,234건" while the
 * pager under it said "1–20 / 전체 50": two "전체" for two different wholes. A
 * paged table now says it in the pager's one line - the page, the rows the
 * answer received, the result's whole (`1–20 · 받은 50행 / 전체 1,234건`) - and
 * the caption is left for a table that fits on one page.
 *
 * **The export keeps the focus it was given.** A button disabled while its
 * workbook was being made dropped the focus to `<body>`; it is
 * `aria-disabled` instead, a second press does nothing, and the spinner in its
 * icon says it is working.
 */

import { Fragment, useContext, useState } from 'react'
import type { MouseEvent, ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import {
  Box,
  Button,
  Link,
  CircularProgress,
  Skeleton,
  Stack,
  Table as MuiTable,
  Typography,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TablePagination,
  TableRow,
  useMediaQuery,
} from '@mui/material'
import type { Theme } from '@mui/material'
import type { ComponentRenderProps } from '@json-render/react'
import ClippedText from '@/components/detail/ClippedText'
import Iconify from '@/components/iconify/Iconify'
import { PAGE_SIZE_OPTIONS, RECORD_SURFACE } from '@/config'
import { TOUCH_TARGET } from '@/theme/overrides'
import { usePaginationLabels } from '@/hooks/usePaginationLabels'
import type { DisplayedRowsInfo } from '@/hooks/usePaginationLabels'
import { useToast } from '@/hooks/useToast'
import { toApiError } from '@/lib/api/errors'
import { serverErrorMessage } from '@/lib/api/formErrors'
import { RecordScreensContext, ResultExportContext } from '@/components/agent-ui/records'
import { SettledContext } from '@/components/agent-ui/settled'
import { present, shown, useFieldText } from '@/components/agent-ui/values'
import { useAnswerWidth } from '@/components/agent-ui/width'
import type { AgentChatBoundQuery } from '@/types/agent'
import { saveFile } from '@/utils/saveFile'

/** The lines a cell wraps to before its text clips (and the tooltip completes it). */
const CELL_LINES = 3

/** The lines a column's label wraps to. */
const LABEL_LINES = 2

/**
 * The narrowest a column reads at: three lines of four or five syllables. A
 * table whose width gives a column less is drawn as row cards.
 */
const COLUMN_MIN_WIDTH = 112

/** Placeholder rows while the bound tool is still running. */
const LOADING_ROWS = 3

const ROW_HEIGHT = RECORD_SURFACE.TABLE_ROW_HEIGHT

/**
 * A row that opens its record is a finger's height under a coarse pointer: a
 * tablet's table (600px, not yet row cards) drew its one-line rows 37px tall.
 */
const TOUCH_ROW = { '@media (pointer: coarse)': { height: TOUCH_TARGET } } as const

/** Rows on one page of the answer - the list screens' smallest page. */
const PAGE_SIZE = PAGE_SIZE_OPTIONS[0]

/** Row cards on one page of a phone's answer: about one screen of them. */
const PHONE_PAGE_SIZE = 5

/** A row card's field caption column: a five-syllable caption on one line. */
const CAPTION_WIDTH = 80

/** The rule between two rows, in both layouts. */
const ROW_RULE = { borderBottom: 1, borderBottomStyle: 'dashed', borderColor: 'divider' } as const

export interface TableColumn {
  key: string
  label: string
}

export interface TableProps {
  columns: TableColumn[]
  rows: unknown
  empty?: string
  /** The result's whole count, bound by the server from the rows' binding. */
  total?: number
  /** The request the rows are one page of, bound by the server beside `total`. */
  query?: AgentChatBoundQuery
}

export default function Table({ element }: ComponentRenderProps<TableProps>) {
  const { t: tCommon } = useTranslation('common')
  const { t } = useTranslation('chat')
  const settled = useContext(SettledContext)
  const labels = usePaginationLabels()
  const cellText = useFieldText()
  const [page, setPage] = useState(0)
  const toast = useToast()
  const exporting = useContext(ResultExportContext)
  const recordAt = useContext(RecordScreensContext)
  const { columns, rows, total, query } = element.props
  /** What opening a row does, when the screen says where its entity's records open. */
  const recordOf = (row: Record<string, unknown>): (() => void) | null =>
    query?.record === undefined ? null : recordAt(query, row)
  const items = Array.isArray(rows) ? (rows as Record<string, unknown>[]) : null
  const phone = useMediaQuery((theme: Theme) => theme.breakpoints.down('sm'))
  // The frame's own width decides the layout, not the window's: the same
  // window holds a wide pane, or one beside the history.
  const [frame, width] = useAnswerWidth()
  const cards = phone || (width !== null && width < columns.length * COLUMN_MIN_WIDTH)
  const pageSize = cards ? PHONE_PAGE_SIZE : PAGE_SIZE
  const paged = items !== null && items.length > pageSize
  const partial = items !== null && typeof total === 'number' && total > items.length
  // A page kept across a turn of the phone stays in range.
  const currentPage = paged ? Math.min(page, Math.ceil(items.length / pageSize) - 1) : 0
  const shownItems = paged ? items.slice(currentPage * pageSize, (currentPage + 1) * pageSize) : items
  const numeric = new Set(
    columns.filter((column) => typeof items?.[0]?.[column.key] === 'number').map((column) => column.key),
  )
  // The columns whose every value is one word: a number, a date, a code - kept on one line.
  const whole = new Set(
    columns
      .filter(
        (column) =>
          numeric.has(column.key) ||
          (shownItems?.every((row) => !/\s/.test(cellText(column.key, row[column.key]))) ?? false),
      )
      .map((column) => column.key),
  )
  const emptyText = present(element.props.empty) ?? tCommon('messages.no_data')
  /** The pager's line: the page, and - when the answer holds part of a result - the received rows and the whole. */
  const displayedRows = (info: DisplayedRowsInfo) =>
    partial
      ? t(phone ? 'table.range_partial_compact' : 'table.range_partial', {
          from: shown(info.from),
          to: shown(info.to),
          shown: shown(info.count),
          total: shown(total),
        })
      : labels.labelDisplayedRows(info)
  /** The pointer's way into a row's record; the link in its first cell is the key's. */
  const openOnClick = (record: (() => void) | null) =>
    record === null
      ? undefined
      : (event: MouseEvent) => {
          if (event.target instanceof Element && event.target.closest('button') !== null) return
          record()
        }
  const exportAll = () => {
    if (query === undefined || exporting === null || exporting.pending) return
    exporting
      .run({ tool: query.tool, arguments: query.arguments })
      .then(({ file, name }) => saveFile(file, name ?? `${query.tool}.xlsx`))
      .catch((error: unknown) => toast.error(serverErrorMessage(toApiError(error).code, tCommon)))
  }
  /** The first cell's text as the key's way into the row's record. */
  const linked = (record: (() => void) | null, children: ReactNode) =>
    record === null ? (
      children
    ) : (
      <Link component="button" type="button" color="inherit" onClick={record} sx={{ textAlign: 'left', font: 'inherit' }}>
        {children}
      </Link>
    )

  // `clip`, not `hidden`: a `hidden` x axis turns the y axis into `auto`, and the
  // frame became a 3px vertical scroller nested in the transcript (measured on
  // 820 and 1024 touch screens), which a finger felt as a wobble.
  return (
    <TableContainer ref={frame} sx={{ border: 1, borderColor: 'divider', borderRadius: 1.5, overflow: 'clip' }}>
      {cards ? (
        <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0 }}>
          {items === null &&
            !settled &&
            Array.from({ length: LOADING_ROWS }, (_, index) => (
              <Box component="li" key={index} sx={{ px: 2, py: 1.5, ...ROW_RULE }}>
                <Skeleton variant="text" />
                <Skeleton variant="text" width="60%" />
              </Box>
            ))}
          {(items?.length === 0 || (items === null && settled)) && (
            <Box component="li" sx={{ px: 2, py: 1.5 }}>
              <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                {emptyText}
              </Typography>
            </Box>
          )}
          {shownItems?.map((row, index) => {
            const record = recordOf(row)
            const [head, ...fields] = columns
            const title = head === undefined ? '' : cellText(head.key, row[head.key])
            return (
              <Box
                component="li"
                key={String(row.id ?? index)}
                onClick={openOnClick(record)}
                sx={{
                  px: 2,
                  py: 1.5,
                  ...ROW_RULE,
                  '&:last-of-type': { borderBottom: 0 },
                  cursor: record === null ? undefined : 'pointer',
                }}
              >
                <Typography variant="subtitle2" component="p" sx={{ overflowWrap: 'anywhere' }}>
                  {linked(record, title)}
                </Typography>
                <Box
                  component="dl"
                  sx={{
                    m: 0,
                    mt: 0.5,
                    display: 'grid',
                    gridTemplateColumns: `${CAPTION_WIDTH}px minmax(0, 1fr)`,
                    columnGap: 1.5,
                    rowGap: 0.25,
                    alignItems: 'baseline',
                  }}
                >
                  {fields.map((column) => (
                    <Fragment key={column.key}>
                      <Typography variant="caption" component="dt" sx={{ color: 'text.secondary' }}>
                        {column.label}
                      </Typography>
                      <Typography variant="body2" component="dd" sx={{ m: 0, overflowWrap: 'anywhere' }}>
                        {cellText(column.key, row[column.key])}
                      </Typography>
                    </Fragment>
                  ))}
                </Box>
              </Box>
            )
          })}
        </Box>
      ) : (
        <MuiTable
          size="small"
          sx={{
            '& th, & td': { verticalAlign: 'top' },
            '& tbody td': ROW_RULE,
            '& tbody tr:last-of-type td': { borderBottom: 0 },
          }}
        >
          <TableHead>
            <TableRow sx={{ height: ROW_HEIGHT }}>
              {columns.map((column) => (
                <TableCell key={column.key} align={numeric.has(column.key) ? 'right' : 'left'}>
                  <ClippedText text={column.label} lines={LABEL_LINES} />
                </TableCell>
              ))}
            </TableRow>
          </TableHead>
          <TableBody>
            {items === null &&
              !settled &&
              Array.from({ length: LOADING_ROWS }, (_, index) => (
                <TableRow key={index} sx={{ height: ROW_HEIGHT }}>
                  {columns.map((column) => (
                    <TableCell key={column.key}>
                      <Skeleton variant="text" />
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            {(items?.length === 0 || (items === null && settled)) && (
              <TableRow sx={{ height: ROW_HEIGHT }}>
                <TableCell colSpan={columns.length} sx={{ color: 'text.secondary' }}>
                  <ClippedText text={emptyText} />
                </TableCell>
              </TableRow>
            )}
            {shownItems?.map((row, index) => {
              const record = recordOf(row)
              return (
                <TableRow
                  key={String(row.id ?? index)}
                  hover
                  onClick={openOnClick(record)}
                  sx={{ height: ROW_HEIGHT, cursor: record === null ? undefined : 'pointer', ...(record === null ? {} : TOUCH_ROW) }}
                >
                  {columns.map((column, at) => (
                    <TableCell key={column.key} align={numeric.has(column.key) ? 'right' : 'left'}>
                      {at === 0 && record !== null ? (
                        linked(
                          record,
                          <ClippedText
                            text={cellText(column.key, row[column.key])}
                            lines={whole.has(column.key) ? undefined : CELL_LINES}
                          />,
                        )
                      ) : (
                        <ClippedText
                          text={cellText(column.key, row[column.key])}
                          lines={whole.has(column.key) ? undefined : CELL_LINES}
                        />
                      )}
                    </TableCell>
                  ))}
                </TableRow>
              )
            })}
          </TableBody>
        </MuiTable>
      )}
      {((partial && !paged) || (query !== undefined && exporting !== null)) && (
        <Stack direction="row" alignItems="center" spacing={1} useFlexGap sx={{ px: 2, py: 0.5 }}>
          {partial && !paged && (
            <Typography variant="caption" sx={{ color: 'text.secondary', flexGrow: 1 }}>
              {t('table.partial', { shown: shown(items.length), total: shown(total) })}
            </Typography>
          )}
          {query !== undefined && exporting !== null && (
            <Button
              size="small"
              // The theme's buttons capitalize each word: "Download All As Excel".
              sx={{ ml: 'auto', textTransform: 'none' }}
              aria-disabled={exporting.pending || undefined}
              aria-busy={exporting.pending || undefined}
              startIcon={exporting.pending ? <CircularProgress size={14} /> : <Iconify name="download" />}
              onClick={exportAll}
            >
              {t('table.export')}
            </Button>
          )}
        </Stack>
      )}
      {paged && (
        <TablePagination
          component="div"
          count={items.length}
          page={currentPage}
          rowsPerPage={pageSize}
          rowsPerPageOptions={[pageSize]}
          labelRowsPerPage={labels.labelRowsPerPage}
          labelDisplayedRows={displayedRows}
          onPageChange={(_event, next) => setPage(next)}
        />
      )}
    </TableContainer>
  )
}
