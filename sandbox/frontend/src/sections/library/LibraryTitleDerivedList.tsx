/**
 * The 서지 list — a derived table the nightly derive job rebuilds and nobody edits here.
 *
 * The **derived list** shape (the 업소 list, copied):
 *   `useDataGridState`   → paging, density, column visibility
 *   `use<Domain>List`    → the page, refetched on mount and focus
 *   `useListFilters`     → one box per filterable column
 *   `useQueryErrorToast` → a failed read, reported the same way as everywhere
 *
 * No `useCrudDialog`, no `useToast`, no row edit and no add: the rows are a
 * function of three library ledgers, rewritten whole by `derive_library_tables`
 * every night, and the backend has no verb to accept one typed here.
 *
 * The row is the door: the author's other editions are a list no cell can
 * hold, so the grid shows the catalogue's own columns and the dialog the rest.
 */

import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Card } from '@mui/material'
import type { GridColDef } from '@mui/x-data-grid'
import ListCardHead from '@/components/data-grid/ListCardHead'
import ListFilters from '@/components/data-grid/ListFilters'
import ServerDataGrid from '@/components/data-grid/ServerDataGrid'
import { useDataGridState } from '@/hooks/useDataGridState'
import { useListFilters } from '@/hooks/useListFilters'
import { useQueryErrorToast } from '@/hooks/useQueryErrorToast'
import { useLibraryTitleFacets, useLibraryTitleList } from '@/lib/api/hooks/useLibrary'
import LibraryTitleDetailDialog from '@/sections/library/LibraryTitleDetailDialog'
import type { LibraryTitle, LibraryTitleListParams } from '@/types/library'

/**
 * Every column has a **floor** and a **share** (rule://frontend-screens, Column
 * Width). Floors fit a 13-digit ISBN, a title and an author of a few words, a
 * three-digit KDC class, the copy count, a YYYYMM month and its loan count, and
 * each header in both locales. The seven total 1,000, inside the 1,080px card a
 * 1440px screen leaves beside the nav; the publisher is the dialog's.
 */
const COLUMN: Record<string, { floor: number; share: number }> = {
  isbn: { floor: 150, share: 0.8 },
  title: { floor: 210, share: 2 },
  author: { floor: 140, share: 1 },
  subject_code: { floor: 130, share: 0.5 },
  copy_count: { floor: 120, share: 0.5 },
  latest_period: { floor: 130, share: 0.6 },
  latest_loan_count: { floor: 120, share: 0.6 },
}

/** The grid props a column's floor and share become. */
const sized = (field: keyof typeof COLUMN) => ({
  field,
  flex: COLUMN[field].share,
  minWidth: COLUMN[field].floor,
})

/**
 * The columns this screen filters, in the order the boxes stand - the query
 * parameters' names, so a box and the parameter it sends cannot drift apart.
 * Four are free text; the subject class and the language are facets reads.
 */
const FILTER_FIELDS = ['title', 'author', 'publisher', 'isbn', 'subject_code', 'language_code'] as const

const SELECT_FIELDS = ['subject_code', 'language_code'] as const

const FILTER_LABEL_KEYS = {
  title: 'title.filter.title',
  author: 'title.filter.author',
  publisher: 'title.filter.publisher',
  isbn: 'title.filter.isbn',
  subject_code: 'title.filter.subject_code',
  language_code: 'title.filter.language_code',
} as const

type FilterField = (typeof FILTER_FIELDS)[number]

type SelectField = (typeof SELECT_FIELDS)[number]

export default function LibraryTitleDerivedList() {
  const { t } = useTranslation('library')
  const { t: tCommon } = useTranslation('common')

  const grid = useDataGridState()
  const filters = useListFilters(FILTER_FIELDS, grid.resetPage)
  const params = useMemo<LibraryTitleListParams>(
    () => ({ ...grid.params, ...filters.params }),
    [grid.params, filters.params],
  )
  const query = useLibraryTitleList(params)
  const facets = useLibraryTitleFacets()
  const [openId, setOpenId] = useState<string | null>(null)

  const rows = query.data?.items ?? []
  const rowCount = query.data?.total ?? 0

  useQueryErrorToast(query, tCommon('messages.load_failed'))
  useQueryErrorToast(facets, tCommon('messages.load_failed'))

  const columns = useMemo<GridColDef<LibraryTitle>[]>(
    () => [
      { ...sized('isbn'), headerName: t('title.table.isbn') },
      { ...sized('title'), headerName: t('title.table.title') },
      { ...sized('author'), headerName: t('title.table.author') },
      { ...sized('subject_code'), headerName: t('title.table.subject_code') },
      { ...sized('copy_count'), headerName: t('title.table.copy_count'), type: 'number' },
      {
        ...sized('latest_period'),
        headerName: t('title.table.latest_period'),
        valueFormatter: (value: string | null) => value ?? '—',
      },
      {
        ...sized('latest_loan_count'),
        headerName: t('title.table.latest_loan_count'),
        type: 'number',
        valueFormatter: (value: number | null) => (value === null ? '—' : String(value)),
      },
    ],
    [t],
  )

  return (
    <Card>
      <ListCardHead
        title={t('title.list_title')}
        count={rowCount}
        reset={{
          label: tCommon('actions.reset'),
          onReset: filters.reset,
          disabled: !filters.isFiltered,
        }}
        refreshLabel={tCommon('actions.retry')}
        onRefresh={() => void query.refetch()}
        refreshing={query.isFetching}
        filters={
          <ListFilters
            fields={FILTER_FIELDS.map((field) => ({
              name: field,
              label: t(FILTER_LABEL_KEYS[field]),
              options: !SELECT_FIELDS.includes(field as SelectField)
                ? undefined
                : (facets.data?.[field as SelectField] ?? []),
            }))}
            values={filters.inputs}
            onChange={(name, value) => filters.setInput(name as FilterField, value)}
            allLabel={tCommon('filters.all')}
            noOptionsLabel={tCommon('filters.no_options')}
            clearLabel={tCommon('filters.clear')}
            openLabel={tCommon('filters.open')}
            closeLabel={tCommon('filters.close')}
          />
        }
      />

      <ServerDataGrid
        rows={rows}
        columns={columns}
        rowCount={rowCount}
        emptyTitle={tCommon('messages.no_data')}
        loading={query.isFetching}
        paginationModel={grid.paginationModel}
        onPaginationModelChange={grid.setPaginationModel}
        sortModel={grid.sortModel}
        onSortModelChange={grid.setSortModel}
        density={grid.density}
        columnVisibilityModel={grid.columnVisibilityModel}
        onColumnVisibilityModelChange={grid.setColumnVisibilityModel}
        localeText={grid.localeText}
        onRowClick={(row) => setOpenId(row.id)}
      />

      <LibraryTitleDetailDialog
        open={openId !== null}
        onClose={() => setOpenId(null)}
        titleId={openId}
      />
    </Card>
  )
}
