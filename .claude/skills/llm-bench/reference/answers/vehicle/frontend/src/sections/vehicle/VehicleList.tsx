/**
 * The vehicle list — a table that is also the form, the way the user list edits.
 *
 * A vehicle is four values and every one of them is a column, so the row is the
 * form (rule://product-areas, Pattern: record): `+` puts an empty row at the top
 * in edit mode and saving it is a create; the pencil opens a saved row the same
 * way and saving it is an update. There is no form dialog to ask again for what
 * the row already shows.
 *
 * The server orders grounded vehicles first — they are the ones needing action —
 * so the grid shows the endpoint's own order until a header is clicked.
 */

import { useCallback, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Card, Switch } from '@mui/material'
import { GridRowModes, useGridApiRef } from '@mui/x-data-grid'
import type { GridColDef, GridRowId } from '@mui/x-data-grid'
import ConfirmDialog from '@/components/confirm-dialog/ConfirmDialog'
import ListCardHead from '@/components/data-grid/ListCardHead'
import ListFilters from '@/components/data-grid/ListFilters'
import { rowActionsColumn } from '@/components/data-grid/RowActions'
import Label from '@/components/label/Label'
import ServerDataGrid from '@/components/data-grid/ServerDataGrid'
import { useCrudDialog } from '@/hooks/useCrudDialog'
import { useDataGridState } from '@/hooks/useDataGridState'
import { useListFilters } from '@/hooks/useListFilters'
import { useQueryErrorToast } from '@/hooks/useQueryErrorToast'
import { useRowEditor } from '@/hooks/useRowEditor'
import type { RowRefusal } from '@/hooks/useRowEditor'
import { useToast } from '@/hooks/useToast'
import { toApiError } from '@/lib/api/errors'
import { serverErrorMessage } from '@/lib/api/formErrors'
import {
  useCreateVehicle,
  useDeleteVehicle,
  useUpdateVehicle,
  useVehicleList,
} from '@/lib/api/hooks/useVehicle'
import { TIMESTAMP_COLUMN_FLOOR } from '@/config'
import { formatDateTime } from '@/utils/formatTime'
import type { Vehicle, VehicleListParams } from '@/types/vehicle'

/**
 * Every column has a floor and a share (rule://frontend-screens, Column Width).
 * A plate is the row's identity and never clips; a note is prose the grid's
 * tooltip completes, so its share is the largest and its floor modest.
 */
const COLUMN: Record<string, { floor: number; share: number }> = {
  plate: { floor: 160, share: 0.8 },
  note: { floor: 220, share: 2 },
  grounded: { floor: 140, share: 0.4 },
  inspected_at: { floor: TIMESTAMP_COLUMN_FLOOR, share: 0.8 },
}

/** The grid props a column's floor and share become. */
const sized = (field: keyof typeof COLUMN) => ({
  field,
  flex: COLUMN[field].share,
  minWidth: COLUMN[field].floor,
})

/** Mirrors `PLATE_LENGTH` on the server. */
const PLATE_MAX_LENGTH = 40

interface FieldProblem {
  key: 'validation.plate_required' | 'validation.plate_max' | 'validation.note_required'
  count?: number
}

/** The free-text columns a row judges; `grounded` is a switch and cannot be wrong. */
const EDITABLE_FIELDS = ['plate', 'note'] as const

type EditableField = (typeof EDITABLE_FIELDS)[number]

/** The columns this screen filters — the query parameters' own names. */
const FILTER_FIELDS = ['plate'] as const

const FILTER_LABEL_KEYS = {
  plate: 'filter.plate',
} as const

type FilterField = (typeof FILTER_FIELDS)[number]

/** A grid row: a saved vehicle, or the one being created (`isNew`). */
interface VehicleRow extends Vehicle {
  isNew?: boolean
}

const draftRow = (): VehicleRow => ({
  id: crypto.randomUUID(),
  plate: '',
  note: '',
  grounded: false,
  inspected_at: null,
  created_by: null,
  updated_by: null,
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
  version: 0,
  isNew: true,
})

export default function VehicleList() {
  const { t } = useTranslation('vehicle')
  const { t: tCommon } = useTranslation('common')
  const toast = useToast()

  const grid = useDataGridState()
  const apiRef = useGridApiRef()
  const filters = useListFilters(FILTER_FIELDS, grid.resetPage)
  const [draft, setDraft] = useState<VehicleRow | null>(null)
  const params = useMemo<VehicleListParams>(
    () => ({ ...grid.params, ...filters.params }),
    [grid.params, filters.params],
  )
  const query = useVehicleList(params)
  /** The draft is a row of this page, so the footer counts it. */
  const rows = useMemo<VehicleRow[]>(() => {
    const saved = query.data?.items ?? []
    return draft === null ? saved : [draft, ...saved]
  }, [query.data?.items, draft])
  const rowCount = (query.data?.total ?? 0) + (draft === null ? 0 : 1)
  const dialog = useCrudDialog<Vehicle>()
  const createMutation = useCreateVehicle()
  const updateMutation = useUpdateVehicle()
  const deleteMutation = useDeleteVehicle()

  useQueryErrorToast(query, tCommon('messages.load_failed'))

  const refusal = useCallback(
    (row: VehicleRow): RowRefusal<EditableField> | null => {
      for (const field of EDITABLE_FIELDS) {
        const problem = problemOf(field, String(row[field] ?? ''))
        if (problem === null) continue
        return { field, sentence: t(problem.key, { count: problem.count ?? 0 }) }
      }
      return null
    },
    [t],
  )

  /**
   * Cancelling a draft removes it; cancelling a saved row restores it. The draft
   * is dropped in the update *after* the one that ends its edit, or the grid
   * commits the vanished row and POSTs an empty draft (the user list measured it).
   */
  const dropDraft = useCallback(
    (id: GridRowId) => {
      if (draft?.id === id) queueMicrotask(() => setDraft(null))
    },
    [draft],
  )

  const editor = useRowEditor<VehicleRow, EditableField>({
    apiRef,
    refusal,
    onCancelled: dropDraft,
  })

  const startCreate = () => {
    const row = draftRow()
    setDraft(row)
    grid.resetPage()
    editor.setRowModes((previous) => ({
      ...previous,
      [row.id]: { mode: GridRowModes.Edit, fieldToFocus: 'plate' },
    }))
  }

  const columns = useMemo<GridColDef<VehicleRow>[]>(
    () => [
      {
        ...sized('plate'),
        headerName: t('table.plate'),
        editable: true,
        preProcessEditCellProps: (params) => ({
          ...params.props,
          error: problemOf('plate', String(params.props.value ?? '')) !== null,
        }),
      },
      {
        ...sized('note'),
        headerName: t('table.note'),
        sortable: false,
        editable: true,
        preProcessEditCellProps: (params) => ({
          ...params.props,
          error: problemOf('note', String(params.props.value ?? '')) !== null,
        }),
      },
      {
        ...sized('grounded'),
        headerName: t('table.grounded'),
        align: 'center',
        headerAlign: 'center',
        type: 'boolean',
        editable: true,
        renderCell: ({ row }) => (
          <Label color={row.grounded ? 'warning' : 'success'}>
            {row.grounded ? t('status.grounded') : t('status.in_service')}
          </Label>
        ),
        // A switch reads as the state it is in, where a checkbox reads as a choice.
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
        ...sized('inspected_at'),
        headerName: t('table.inspected_at'),
        type: 'dateTime',
        editable: true,
        // The grid edits a `Date`; the row keeps the API's ISO string, so the
        // write sends what the read returned and `null` stays "never inspected".
        valueGetter: (value: string | null) => (value === null ? null : new Date(value)),
        valueSetter: (value: Date | null, row) => ({
          ...row,
          inspected_at: value === null ? null : value.toISOString(),
        }),
        valueFormatter: (value: Date | null) => formatDateTime(value?.toISOString() ?? null),
      },
      rowActionsColumn<VehicleRow>({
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

  /** One row, one write; the saved row carries the server's `id` and `version`. */
  const handleRowUpdate = editor.guardRowUpdate(
    async (updated: VehicleRow): Promise<VehicleRow> => {
      const values = {
        plate: updated.plate.trim(),
        note: updated.note,
        grounded: updated.grounded,
        inspected_at: updated.inspected_at,
      }
      if (updated.isNew === true) {
        const created = await createMutation.mutateAsync(values)
        setDraft(null)
        toast.success(tCommon('messages.created'))
        return created
      }
      const saved = await updateMutation.mutateAsync({ id: updated.id, data: values })
      toast.success(tCommon('messages.saved'))
      return saved
    },
  )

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
          add={{ label: tCommon('actions.add'), onAdd: startCreate, disabled: draft !== null }}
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
          apiRef={apiRef}
          rowModesModel={editor.rowModes}
          onRowModesModelChange={editor.setRowModes}
          processRowUpdate={handleRowUpdate}
          onProcessRowUpdateError={(error) =>
            editor.rowUpdateError(error, (failure) =>
              serverErrorMessage(toApiError(failure).code, tCommon),
            )
          }
        />
      </Card>

      <ConfirmDialog
        open={dialog.isDeleteOpen}
        title={t('delete_title')}
        content={t('messages.delete_confirm', { plate: dialog.selected?.plate ?? '' })}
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
 * The one place a value is judged — the red cell and the refused save's
 * sentence both come from here, so they cannot disagree.
 */
function problemOf(field: EditableField, value: string): FieldProblem | null {
  const trimmed = value.trim()
  if (field === 'note') return trimmed === '' ? { key: 'validation.note_required' } : null
  if (trimmed === '') return { key: 'validation.plate_required' }
  return trimmed.length > PLATE_MAX_LENGTH
    ? { key: 'validation.plate_max', count: PLATE_MAX_LENGTH }
    : null
}
