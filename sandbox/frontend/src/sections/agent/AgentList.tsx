/**
 * Agent list — the wordings of the agents' written rules, edited in place.
 *
 * The operations pattern (rule://product-areas): the row is configuration, the
 * preview exercises it now, and the row is the door to its call log. The title
 * and `active` are columns; the rules are paragraphs, so a new wording is made
 * in the create dialog — empty, or copied from a row to start from its text —
 * and the old one stays, which is what going back is: marking it active again.
 *
 * `active` is exclusive per agent on the server: switching one wording on
 * switches its agent's other off in the same transaction, which is why an edit
 * invalidates the whole list rather than one row.
 */

import { useCallback, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Card, Switch } from '@mui/material'
import { useGridApiRef } from '@mui/x-data-grid'
import type { GridColDef } from '@mui/x-data-grid'
import AgentCallsDialog from '@/sections/agent/AgentCallsDialog'
import AgentFormDialog, { TITLE_MAX_LENGTH } from '@/sections/agent/AgentFormDialog'
import AgentPreviewDialog from '@/sections/agent/AgentPreviewDialog'
import ConfirmDialog from '@/components/confirm-dialog/ConfirmDialog'
import ListCardHead from '@/components/data-grid/ListCardHead'
import ListFilters from '@/components/data-grid/ListFilters'
import { rowActionsColumn } from '@/components/data-grid/RowActions'
import Label from '@/components/label/Label'
import ServerDataGrid from '@/components/data-grid/ServerDataGrid'
import { useAgent, useAgentList, useDeleteAgent, useUpdateAgent } from '@/lib/api/hooks/useAgent'
import { useCrudDialog } from '@/hooks/useCrudDialog'
import { useDataGridState } from '@/hooks/useDataGridState'
import { useListFilters } from '@/hooks/useListFilters'
import { useQueryErrorToast } from '@/hooks/useQueryErrorToast'
import { useRowEditor } from '@/hooks/useRowEditor'
import { useUrlDialog } from '@/hooks/useUrlDialog'
import type { RowRefusal } from '@/hooks/useRowEditor'
import { useToast } from '@/hooks/useToast'
import { toApiError } from '@/lib/api/errors'
import { serverErrorMessage } from '@/lib/api/formErrors'
import { TIMESTAMP_COLUMN_FLOOR } from '@/config'
import { formatDateTime } from '@/utils/formatTime'
import type { Agent, AgentListParams } from '@/types/agent'

/**
 * Every column has a **floor** and a **share** (rule://frontend-screens, Column
 * Width). The title is the row's one free text and takes the largest share;
 * the agent's name floors at `Collector` in English, the widest of its three.
 */
const COLUMN: Record<string, { floor: number; share: number }> = {
  code: { floor: 130, share: 0.5 },
  title: { floor: 200, share: 1.6 },
  active: { floor: 140, share: 0.4 },
  version: { floor: 125, share: 0.3 },
  updated_at: { floor: TIMESTAMP_COLUMN_FLOOR, share: 0.8 },
}


/** The grid props a column's floor and share become. */
const sized = (field: keyof typeof COLUMN) => ({
  field,
  flex: COLUMN[field].share,
  minWidth: COLUMN[field].floor,
})

/** The columns this screen filters — the query parameters' own names. */
const FILTER_FIELDS = ['code'] as const

const FILTER_LABEL_KEYS = {
  code: 'filter.code',
} as const

type FilterField = (typeof FILTER_FIELDS)[number]

/** The query parameter that opens one wording's call log. */
const CALLS_PARAM = 'calls'

/** The free-text column a row edits. */
type EditableField = 'title'

interface FieldProblem {
  key: 'validation.title_required' | 'validation.title_max'
  count?: number
}


/** No page yet - one array, so the memoised grid is not handed a new one per render. */
const EMPTY_ROWS: Agent[] = []

export default function AgentList() {
  const { t } = useTranslation('agent')
  const { t: tCommon } = useTranslation('common')
  const toast = useToast()

  const grid = useDataGridState()
  const apiRef = useGridApiRef()
  const filters = useListFilters(FILTER_FIELDS, grid.resetPage)
  const params = useMemo<AgentListParams>(
    () => ({ ...grid.params, ...filters.params }),
    [grid.params, filters.params],
  )
  const query = useAgentList(params)
  const rows = query.data?.items ?? EMPTY_ROWS
  const rowCount = query.data?.total ?? 0
  const dialog = useCrudDialog<Agent>()
  /** The wording a new one is copied from; null opens the create dialog empty. */
  const [source, setSource] = useState<Agent | null>(null)
  /** The wording whose assembled prompt is shown. */
  const [previewed, setPreviewed] = useState<Agent | null>(null)
  const closePreview = useCallback(() => setPreviewed(null), [])
  const callsDialog = useUrlDialog(CALLS_PARAM)
  const callsAgentId = callsDialog.value
  const callsAgent = useAgent(callsAgentId).data ?? null
  const openCalls = callsDialog.open
  const closeCalls = callsDialog.close
  const deleteMutation = useDeleteAgent()
  const updateMutation = useUpdateAgent()

  useQueryErrorToast(query, tCommon('messages.load_failed'))

  const openCreate = useCallback(
    (from: Agent | null) => {
      setSource(from)
      dialog.openCreate()
    },
    [dialog],
  )

  const refusal = useCallback(
    (row: Agent): RowRefusal<EditableField> | null => {
      const problem = problemOf(row.title)
      return problem === null
        ? null
        : { field: 'title', sentence: t(problem.key, { count: problem.count ?? 0 }) }
    },
    [t],
  )
  const editor = useRowEditor<Agent, EditableField>({ apiRef, refusal })

  const columns = useMemo<GridColDef<Agent>[]>(
    () => [
      {
        ...sized('code'),
        headerName: t('table.code'),
        renderCell: ({ row }) => t(`code.${row.code}`),
      },
      {
        ...sized('title'),
        headerName: t('table.title'),
        editable: true,
        preProcessEditCellProps: (cell) => ({
          ...cell.props,
          error: problemOf(String(cell.props.value ?? '')) !== null,
        }),
      },
      {
        ...sized('active'),
        headerName: t('table.active'),
        align: 'center',
        headerAlign: 'center',
        type: 'boolean',
        editable: true,
        renderCell: ({ row }) => (
          <Label color={row.active ? 'success' : 'default'}>
            {row.active ? t('status.active') : t('status.draft')}
          </Label>
        ),
        renderEditCell: ({ id, value, field, api }) => (
          <Switch
            size="small"
            checked={value === true}
            onChange={(event) =>
              void api.setEditCellValue({ id, field, value: event.target.checked })
            }
          />
        ),
      },
      {
        ...sized('version'),
        headerName: t('table.version'),
        type: 'number',
        // Not in `AgentSortQuery`: an edit count is read, not ranked.
        sortable: false,
        valueFormatter: (value: number) => `v${value}`,
      },
      {
        ...sized('updated_at'),
        headerName: tCommon('fields.updated_at'),
        valueFormatter: (value: string) => formatDateTime(value),
      },
      rowActionsColumn<Agent>({
        count: 4,
        actions: ({ id, row }) =>
          editor.isEditing(id)
            ? [
                {
                  label: tCommon('actions.save'),
                  icon: 'check',
                  tone: 'primary',
                  onClick: () => editor.commitEdit(id),
                },
                {
                  label: tCommon('actions.cancel'),
                  icon: 'close',
                  onClick: () => editor.cancelEdit(id),
                },
              ]
            : [
                {
                  label: t('actions.preview'),
                  icon: 'view',
                  onClick: () => setPreviewed(row),
                },
                {
                  label: t('actions.copy'),
                  icon: 'layers',
                  onClick: () => openCreate(row),
                },
                {
                  label: tCommon('actions.edit'),
                  icon: 'edit',
                  onClick: () => editor.startEdit(id),
                },
                {
                  label: tCommon('actions.delete'),
                  icon: 'delete',
                  tone: 'error',
                  onClick: () => dialog.openDelete(row),
                },
              ],
      }),
    ],
    [t, tCommon, dialog, editor, openCreate],
  )

  /** One PATCH for the row; the returned row carries the new `version`. */
  const handleRowUpdate = editor.guardRowUpdate(async (updated: Agent, original: Agent) => {
    if (updated.title === original.title && updated.active === original.active) return original
    const saved = await updateMutation.mutateAsync({
      id: updated.id,
      data: { title: updated.title, active: updated.active },
    })
    toast.success(tCommon('messages.saved'))
    return saved
  })

  const handleDelete = async () => {
    if (dialog.selected === null) return
    try {
      await deleteMutation.mutateAsync(dialog.selected.id)
      toast.success(tCommon('messages.deleted'))
      dialog.close()
    } catch (error) {
      toast.error(serverErrorMessage(toApiError(error).code, tCommon))
    }
  }

  const handleRowClick = useCallback((row: Agent) => openCalls(row.id), [openCalls])
  const { rowUpdateError } = editor
  const handleRowUpdateError = useCallback(
    (error: unknown) =>
      rowUpdateError(error, (failure) => serverErrorMessage(toApiError(failure).code, tCommon)),
    [rowUpdateError, tCommon],
  )

  return (
    <>
      <Card>
        <ListCardHead
          title={t('list_title')}
          count={rowCount}
          reset={{
            label: tCommon('actions.reset'),
            onReset: filters.reset,
            disabled: !filters.isFiltered,
          }}
          add={{ label: tCommon('actions.add'), onAdd: () => openCreate(null) }}
          refreshLabel={tCommon('actions.retry')}
          onRefresh={() => void query.refetch()}
          refreshing={query.isFetching}
          filters={
            <ListFilters
              fields={FILTER_FIELDS.map((field) => ({
                name: field,
                label: t(FILTER_LABEL_KEYS[field]),
              }))}
              values={filters.inputs}
              onChange={(name, value) => filters.setInput(name as FilterField, value)}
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
          onRowClick={handleRowClick}
          rowModesModel={editor.rowModes}
          onRowModesModelChange={editor.setRowModes}
          processRowUpdate={handleRowUpdate}
          apiRef={apiRef}
          onProcessRowUpdateError={handleRowUpdateError}
        />
      </Card>

      <AgentCallsDialog open={callsAgent !== null} agent={callsAgent} onClose={closeCalls} />

      <AgentPreviewDialog agent={previewed} onClose={closePreview} />

      <AgentFormDialog open={dialog.isCreateOpen} source={source} onClose={dialog.close} />

      <ConfirmDialog
        open={dialog.isDeleteOpen}
        title={t('delete_title')}
        content={t('messages.delete_confirm', { title: dialog.selected?.title ?? '' })}
        confirmLabel={tCommon('actions.delete')}
        cancelLabel={tCommon('actions.cancel')}
        pending={deleteMutation.isPending}
        onConfirm={() => void handleDelete()}
        onClose={dialog.close}
      />
    </>
  )
}

/**
 * The one place the title cell is judged — the red cell and the blocked save's
 * sentence both come from here, with the dialog's own limit.
 */
function problemOf(value: string): FieldProblem | null {
  const trimmed = value.trim()
  if (trimmed === '') return { key: 'validation.title_required' }
  return trimmed.length > TITLE_MAX_LENGTH
    ? { key: 'validation.title_max', count: TITLE_MAX_LENGTH }
    : null
}
