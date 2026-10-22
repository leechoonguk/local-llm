/**
 * Component list — the chat agent's json-render catalog, edited in place.
 *
 * The operations pattern (rule://product-areas): a row is configuration, the
 * preview exercises it, and the row is the door to its uses log. What an
 * operator changes by is a column — the description the model is told and
 * whether it may use the component at all. Identity (`code`, `kind`) and the
 * rendering contract (props schema, template) are set in the create dialog;
 * a primitive's contract belongs to the frontend registry and the server
 * refuses to change it.
 */

import { useCallback, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { Card, Switch } from '@mui/material'
import { useGridApiRef } from '@mui/x-data-grid'
import type { GridColDef } from '@mui/x-data-grid'
import ComponentFormDialog, { DESCRIPTION_MAX_LENGTH } from '@/sections/component/ComponentFormDialog'
import ComponentUsesDialog from '@/sections/component/ComponentUsesDialog'
import ConfirmDialog from '@/components/confirm-dialog/ConfirmDialog'
import ListCardHead from '@/components/data-grid/ListCardHead'
import ListFilters from '@/components/data-grid/ListFilters'
import { rowActionsColumn } from '@/components/data-grid/RowActions'
import Label from '@/components/label/Label'
import ServerDataGrid from '@/components/data-grid/ServerDataGrid'
import {
  useComponent,
  useComponentList,
  useDeleteComponent,
  useUpdateComponent,
} from '@/lib/api/hooks/useComponent'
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
import type { Component, ComponentListParams } from '@/types/component'

/**
 * Every column has a **floor** and a **share** (rule://frontend-screens, Column
 * Width). The description is the row's prose and takes the largest share; the
 * other columns are a word each.
 */
const COLUMN: Record<string, { floor: number; share: number }> = {
  code: { floor: 150, share: 0.6 },
  kind: { floor: 130, share: 0.3 },
  description: { floor: 260, share: 2 },
  accepts: { floor: 190, share: 0.6 },
  enabled: { floor: 120, share: 0.3 },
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

/** The query parameter that opens one component's uses log. */
const USES_PARAM = 'uses'

/** The free-text column a row edits. */
type EditableField = 'description'

interface FieldProblem {
  key: 'validation.description_required' | 'validation.description_max'
  count?: number
}


/** No page yet - one array, so the memoised grid is not handed a new one per render. */
const EMPTY_ROWS: Component[] = []

export default function ComponentList() {
  const { t } = useTranslation('component')
  const { t: tCommon } = useTranslation('common')
  const toast = useToast()

  const grid = useDataGridState()
  const apiRef = useGridApiRef()
  const filters = useListFilters(FILTER_FIELDS, grid.resetPage)
  const params = useMemo<ComponentListParams>(
    () => ({ ...grid.params, ...filters.params }),
    [grid.params, filters.params],
  )
  const query = useComponentList(params)
  const rows = query.data?.items ?? EMPTY_ROWS
  const rowCount = query.data?.total ?? 0
  const dialog = useCrudDialog<Component>()
  const usesDialog = useUrlDialog(USES_PARAM)
  const usesComponentId = usesDialog.value
  const usesQuery = useComponent(usesComponentId)
  const usesComponent = usesQuery.data ?? null
  const openUses = usesDialog.open
  const closeUses = usesDialog.close
  const deleteMutation = useDeleteComponent()
  const updateMutation = useUpdateComponent()

  useQueryErrorToast(query, tCommon('messages.load_failed'))

  const refusal = useCallback(
    (row: Component): RowRefusal<EditableField> | null => {
      const problem = problemOf(String(row.description ?? ''))
      if (problem === null) return null
      return { field: 'description', sentence: t(problem.key, { count: problem.count ?? 0 }) }
    },
    [t],
  )
  const editor = useRowEditor<Component, EditableField>({ apiRef, refusal })

  const columns = useMemo<GridColDef<Component>[]>(
    () => [
      { ...sized('code'), headerName: t('table.code') },
      {
        ...sized('kind'),
        headerName: t('table.kind'),
        renderCell: ({ row }) => (
          <Label color={row.kind === 'COMPOSITE' ? 'info' : 'default'}>{t(`kind.${row.kind}`)}</Label>
        ),
      },
      {
        ...sized('description'),
        headerName: t('table.description'),
        editable: true,
        sortable: false,
        preProcessEditCellProps: (cell) => ({
          ...cell.props,
          error: problemOf(String(cell.props.value ?? '')) !== null,
        }),
      },
      { ...sized('accepts'), headerName: t('table.accepts') },
      {
        ...sized('enabled'),
        headerName: t('table.enabled'),
        align: 'center',
        headerAlign: 'center',
        type: 'boolean',
        editable: true,
        renderCell: ({ row }) => (
          <Label color={row.enabled ? 'success' : 'default'}>
            {row.enabled ? tCommon('status.enabled') : tCommon('status.disabled')}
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
      rowActionsColumn<Component>({
        count: 2,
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
    [t, tCommon, dialog, editor],
  )

  /** One PATCH for the row; the returned row carries the new `version`. */
  const handleRowUpdate = editor.guardRowUpdate(async (updated: Component, original: Component) => {
    const unchanged =
      updated.description === original.description && updated.enabled === original.enabled
    if (unchanged) return original

    const saved = await updateMutation.mutateAsync({
      id: updated.id,
      data: { description: updated.description, enabled: updated.enabled },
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

  const handleRowClick = useCallback((row: Component) => openUses(row.id), [openUses])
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
          add={{ label: tCommon('actions.add'), onAdd: dialog.openCreate }}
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

      <ComponentUsesDialog
        open={usesComponent !== null}
        component={usesComponent}
        onClose={closeUses}
      />

      <ComponentFormDialog open={dialog.isCreateOpen} onClose={dialog.close} />

      <ConfirmDialog
        open={dialog.isDeleteOpen}
        title={t('delete_title')}
        content={t('messages.delete_confirm', { code: dialog.selected?.code ?? '' })}
        confirmLabel={tCommon('actions.delete')}
        cancelLabel={tCommon('actions.cancel')}
        pending={deleteMutation.isPending}
        onConfirm={() => void handleDelete()}
        onClose={dialog.close}
      />
    </>
  )
}

/** The one place a row's description is judged — the red cell and the blocked save agree. */
function problemOf(value: string): FieldProblem | null {
  const trimmed = value.trim()
  if (trimmed === '') return { key: 'validation.description_required' }
  return trimmed.length > DESCRIPTION_MAX_LENGTH
    ? { key: 'validation.description_max', count: DESCRIPTION_MAX_LENGTH }
    : null
}
