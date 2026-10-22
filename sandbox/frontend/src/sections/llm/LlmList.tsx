/**
 * LLM list — the models the chat agent can speak to, edited in place.
 *
 * The operations pattern (rule://product-areas): the row is configuration, the
 * test verb exercises it now, and the row is the door to its call log. The
 * scalars a model changes by — URL, model id, timeout, thinking switch, and
 * which row is active — are columns; `code` is identity, so it lives in the
 * create dialog alone. The token is write-only and no cell could show it, so a
 * row's token is replaced through its own action (`LlmTokenDialog`).
 *
 * `active` is exclusive on the server: switching one row on switches the
 * others off in the same transaction, which is why an edit invalidates the whole
 * list rather than one row.
 */

import { useCallback, useEffect, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { Card, MenuItem, Select, Switch } from '@mui/material'
import { useGridApiRef } from '@mui/x-data-grid'
import type { GridColDef } from '@mui/x-data-grid'
import LlmCallsDialog from '@/sections/llm/LlmCallsDialog'
import LlmFormDialog, {
  BASE_URL_MAX_LENGTH,
  BASE_URL_PATTERN,
  THINKING_MODES,
  REASONING_EFFORTS,
  TIMEOUT_MS_MAX,
  isMaxOutputTokens,
} from '@/sections/llm/LlmFormDialog'
import LlmTokenDialog from '@/sections/llm/LlmTokenDialog'
import ConfirmDialog from '@/components/confirm-dialog/ConfirmDialog'
import ListCardHead from '@/components/data-grid/ListCardHead'
import ListFilters from '@/components/data-grid/ListFilters'
import { rowActionsColumn } from '@/components/data-grid/RowActions'
import Label from '@/components/label/Label'
import ServerDataGrid from '@/components/data-grid/ServerDataGrid'
import { useDeleteLlm, useLlm, useLlmList, useTestLlm, useUpdateLlm } from '@/lib/api/hooks/useLlm'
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
import type { Llm, LlmListParams, LlmReasoningEffort, LlmThinkingMode } from '@/types/llm'

/**
 * Every column has a **floor** and a **share** (rule://frontend-screens, Column
 * Width). A URL and a model id are the row's widest facts and take the largest
 * shares; the three short columns floor at their English headers (`Timeout
 * (ms)` 151px, `Chat uses it` 155px), the widest of the two locales.
 */
const COLUMN: Record<string, { floor: number; share: number }> = {
  code: { floor: 130, share: 0.8 },
  base_url: { floor: 170, share: 1.2 },
  model: { floor: 150, share: 1.2 },
  timeout_ms: { floor: 155, share: 0.3 },
  thinking_mode: { floor: 135, share: 0.3 },
  reasoning_effort: { floor: 140, share: 0.3 },
  max_output_tokens: { floor: 200, share: 0.3 },
  active: { floor: 160, share: 0.3 },
}

/**
 * The two call settings start hidden: the six columns before them and the
 * actions already fill the 1,080px card (1,074px of floors). A new row sets
 * them in its dialog; the column chooser brings them back to edit a row's.
 */
const HIDDEN_BY_DEFAULT: Record<string, boolean> = {
  reasoning_effort: false,
  max_output_tokens: false,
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

/** The query parameter that opens one model's call log. */
const CALLS_PARAM = 'calls'

/** The query parameter that opens one model's token dialog. */
const TOKEN_PARAM = 'token'

/** The free-text columns a row edits, and what each can be wrong about. `model` is
 * the row's identity (its code is derived from it), so it is read, not edited. */
const EDITABLE_FIELDS = ['base_url', 'timeout_ms', 'max_output_tokens'] as const

type EditableField = (typeof EDITABLE_FIELDS)[number]

interface FieldProblem {
  key:
    | 'validation.base_url_invalid'
    | 'validation.base_url_max'
    | 'validation.timeout_invalid'
    | 'validation.max_output_tokens_invalid'
  count?: number
}


/** No page yet - one array, so the memoised grid is not handed a new one per render. */
const EMPTY_ROWS: Llm[] = []

export default function LlmList() {
  const { t } = useTranslation('llm')
  const { t: tCommon } = useTranslation('common')
  const toast = useToast()

  const grid = useDataGridState()
  const apiRef = useGridApiRef()
  const { setColumnVisibilityModel } = grid
  useEffect(() => {
    setColumnVisibilityModel((current) => ({ ...HIDDEN_BY_DEFAULT, ...current }))
  }, [setColumnVisibilityModel])
  const filters = useListFilters(FILTER_FIELDS, grid.resetPage)
  const params = useMemo<LlmListParams>(
    () => ({ ...grid.params, ...filters.params }),
    [grid.params, filters.params],
  )
  const query = useLlmList(params)
  const rows = query.data?.items ?? EMPTY_ROWS
  const rowCount = query.data?.total ?? 0
  const dialog = useCrudDialog<Llm>()
  const callsDialog = useUrlDialog(CALLS_PARAM)
  const callsLlmId = callsDialog.value
  const callsQuery = useLlm(callsLlmId)
  const callsLlm = callsQuery.data ?? null
  const openCalls = callsDialog.open
  const closeCalls = callsDialog.close
  const tokenDialog = useUrlDialog(TOKEN_PARAM)
  const tokenQuery = useLlm(tokenDialog.value)
  const tokenLlm = tokenQuery.data ?? null
  const openToken = tokenDialog.open
  const deleteMutation = useDeleteLlm()
  const testMutation = useTestLlm()
  const updateMutation = useUpdateLlm()

  useQueryErrorToast(query, tCommon('messages.load_failed'))

  const handleTest = useCallback(
    async (llm: Llm) => {
      try {
        const answer = await testMutation.mutateAsync({
          id: llm.id,
          data: { message: t('test.prompt') },
        })
        toast.success(
          t('messages.test_answered', {
            seconds: (answer.duration_ms / 1000).toFixed(1),
            text: answer.text.trim(),
          }),
        )
      } catch (error) {
        toast.error(serverErrorMessage(toApiError(error).code, tCommon))
      }
    },
    [testMutation, toast, t, tCommon],
  )

  const refusal = useCallback(
    (row: Llm): RowRefusal<EditableField> | null => {
      for (const field of EDITABLE_FIELDS) {
        const problem = problemOf(field, String(row[field] ?? ''))
        if (problem === null) continue
        return { field, sentence: t(problem.key, { count: problem.count ?? 0 }) }
      }
      return null
    },
    [t],
  )
  const editor = useRowEditor<Llm, EditableField>({ apiRef, refusal })

  const columns = useMemo<GridColDef<Llm>[]>(
    () => [
      { ...sized('code'), headerName: t('table.code') },
      {
        ...sized('base_url'),
        headerName: t('table.base_url'),
        editable: true,
        preProcessEditCellProps: (cell) => ({
          ...cell.props,
          error: problemOf('base_url', String(cell.props.value ?? '')) !== null,
        }),
      },
      { ...sized('model'), headerName: t('table.model') },
      {
        ...sized('timeout_ms'),
        headerName: t('table.timeout_ms'),
        type: 'number',
        editable: true,
        // Not in `LlmSortQuery`: a timeout is read, not ranked.
        sortable: false,
        preProcessEditCellProps: (cell) => ({
          ...cell.props,
          error: problemOf('timeout_ms', String(cell.props.value ?? '')) !== null,
        }),
      },
      {
        ...sized('thinking_mode'),
        headerName: t('table.thinking_mode'),
        editable: true,
        // Declared as a closed list too, so the phone's row form (which cannot
        // reuse the cell editor below) offers the same three words.
        type: 'singleSelect',
        valueOptions: [...THINKING_MODES],
        getOptionLabel: (mode) => t(`thinking_mode.${mode as LlmThinkingMode}`),
        // Not in `LlmSortQuery`: three words have no useful order.
        sortable: false,
        renderCell: ({ row }) => t(`thinking_mode.${row.thinking_mode}`),
        renderEditCell: ({ id, value, field, api }) => (
          <Select
            size="small"
            fullWidth
            value={value as LlmThinkingMode}
            onChange={(event) =>
              void api.setEditCellValue({ id, field, value: event.target.value })
            }
          >
            {THINKING_MODES.map((mode) => (
              <MenuItem key={mode} value={mode}>
                {t(`thinking_mode.${mode}`)}
              </MenuItem>
            ))}
          </Select>
        ),
      },
      {
        ...sized('reasoning_effort'),
        headerName: t('table.reasoning_effort'),
        editable: true,
        type: 'singleSelect',
        valueOptions: [...REASONING_EFFORTS],
        getOptionLabel: (effort) => t(`reasoning_effort.${effort as LlmReasoningEffort}`),
        // Not in `LlmSortQuery`: four words have no useful order.
        sortable: false,
        renderCell: ({ row }) => t(`reasoning_effort.${row.reasoning_effort}`),
        renderEditCell: ({ id, value, field, api }) => (
          <Select
            size="small"
            fullWidth
            value={value as LlmReasoningEffort}
            onChange={(event) =>
              void api.setEditCellValue({ id, field, value: event.target.value })
            }
          >
            {REASONING_EFFORTS.map((effort) => (
              <MenuItem key={effort} value={effort}>
                {t(`reasoning_effort.${effort}`)}
              </MenuItem>
            ))}
          </Select>
        ),
      },
      {
        ...sized('max_output_tokens'),
        headerName: t('table.max_output_tokens'),
        type: 'number',
        editable: true,
        // Not in `LlmSortQuery`: a limit is read, not ranked.
        sortable: false,
        preProcessEditCellProps: (cell) => ({
          ...cell.props,
          error: problemOf('max_output_tokens', String(cell.props.value ?? '')) !== null,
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
            {row.active ? t('status.active') : t('status.standby')}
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
      rowActionsColumn<Llm>({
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
                  label: t('actions.test'),
                  icon: 'run',
                  disabled: testMutation.isPending,
                  onClick: () => void handleTest(row),
                },
                {
                  label: t('actions.token'),
                  icon: 'lock',
                  onClick: () => openToken(row.id),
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
    [t, tCommon, dialog, handleTest, editor, testMutation.isPending, openToken],
  )

  /** One PATCH for the row; the returned row carries the new `version`. */
  const handleRowUpdate = editor.guardRowUpdate(async (updated: Llm, original: Llm) => {
    const unchanged =
      updated.base_url === original.base_url &&
      Number(updated.timeout_ms) === original.timeout_ms &&
      updated.thinking_mode === original.thinking_mode &&
      updated.reasoning_effort === original.reasoning_effort &&
      maxOutputTokensOf(updated.max_output_tokens) === original.max_output_tokens &&
      updated.active === original.active
    if (unchanged) return original

    const saved = await updateMutation.mutateAsync({
      id: updated.id,
      data: {
        base_url: updated.base_url,
        timeout_ms: Number(updated.timeout_ms),
        thinking_mode: updated.thinking_mode,
        reasoning_effort: updated.reasoning_effort,
        max_output_tokens: maxOutputTokensOf(updated.max_output_tokens),
        active: updated.active,
      },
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

  const handleRowClick = useCallback((row: Llm) => openCalls(row.id), [openCalls])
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

      <LlmCallsDialog open={callsLlm !== null} llm={callsLlm} onClose={closeCalls} />

      <LlmFormDialog open={dialog.isCreateOpen} onClose={dialog.close} />

      <LlmTokenDialog open={tokenLlm !== null} llm={tokenLlm} onClose={tokenDialog.close} />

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

/**
 * The one place a row's editable value is judged — the red cell and the blocked
 * save's sentence both come from here, with the dialog's own limits.
 */
function problemOf(field: EditableField, value: string): FieldProblem | null {
  const trimmed = value.trim()
  if (field === 'base_url') {
    if (trimmed.length > BASE_URL_MAX_LENGTH) {
      return { key: 'validation.base_url_max', count: BASE_URL_MAX_LENGTH }
    }
    return BASE_URL_PATTERN.test(trimmed) ? null : { key: 'validation.base_url_invalid' }
  }
  if (field === 'max_output_tokens') {
    return isMaxOutputTokens(trimmed) ? null : { key: 'validation.max_output_tokens_invalid' }
  }
  const timeout = Number(trimmed)
  return Number.isInteger(timeout) && timeout > 0 && timeout <= TIMEOUT_MS_MAX
    ? null
    : { key: 'validation.timeout_invalid' }
}

/** A cell's value as the column holds it: empty is the model default (null). */
function maxOutputTokensOf(value: number | string | null | undefined): number | null {
  if (value === null || value === undefined || String(value).trim() === '') return null
  return Number(value)
}
