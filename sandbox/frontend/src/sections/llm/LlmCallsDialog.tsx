/**
 * LLM call log — one model's calls, newest first, read back from Phoenix.
 *
 * The execution-log leg of the operations pattern (rule://product-areas): every
 * chat turn and every connection test is an LLM span stamped with the row's id,
 * so this is the row's own log with no table behind it. A Phoenix that is down
 * or not configured is a 503 the load toast words; the table then stays empty.
 * A failed call shows its status only: Phoenix's status message is the SDK's
 * English log line, which no screen here renders (rule://frontend-i18n).
 *
 * `ServerPagedTable`, not `ServerDataGrid`, for the reason `BatchRunsDialog`
 * gives: a dialog's log is paged and read, never sorted or configured.
 */

import { useTranslation } from 'react-i18next'
import { Dialog, DialogContent, TableCell } from '@mui/material'
import type { ComponentProps } from 'react'
import ClippedText from '@/components/detail/ClippedText'
import FormDialogHeader from '@/components/dialog/FormDialogHeader'
import { RECORD_SURFACE } from '@/config'
import Label from '@/components/label/Label'
import ServerPagedTable from '@/components/detail/ServerPagedTable'
import type { TableColumn } from '@/components/detail/PagedTableSection'
import { useQueryErrorToast } from '@/hooks/useQueryErrorToast'
import { useServerTablePage } from '@/hooks/useServerTablePage'
import { useLlmCallList } from '@/lib/api/hooks/useLlm'
import { formatDateTime } from '@/utils/formatTime'
import type { Llm, LlmCallResponse, LlmCallStatus } from '@/types/llm'

type LabelColor = NonNullable<ComponentProps<typeof Label>['color']>

/** Phoenix's span status, the whole vocabulary — `UNSET` is a span no one marked. */
const STATUS_COLORS: Record<LlmCallStatus, LabelColor> = {
  OK: 'success',
  ERROR: 'error',
  UNSET: 'default',
}

const CALL_WIDTHS = ['16%', '36%', '16%', '16%', '16%'] as const

interface LlmCallsDialogProps {
  open: boolean
  llm: Llm | null
  onClose: () => void
}

export default function LlmCallsDialog({ open, llm, onClose }: LlmCallsDialogProps) {
  const { t } = useTranslation('llm')
  const { t: tCommon } = useTranslation('common')

  const callsPage = useServerTablePage<LlmCallResponse>()
  const llmId = open && llm !== null ? llm.id : null
  const callsQuery = useLlmCallList(llmId, callsPage.params)
  const calls = callsPage.resolve(callsQuery.data)

  useQueryErrorToast(callsQuery, tCommon('messages.load_failed'))

  const handleClose = () => {
    callsPage.reset()
    onClose()
  }

  const columns: TableColumn[] = [
    { key: 'status', width: CALL_WIDTHS[0], label: t('calls.table.status') },
    { key: 'started_at', width: CALL_WIDTHS[1], label: t('calls.table.started_at') },
    { key: 'duration', width: CALL_WIDTHS[2], label: t('calls.table.duration'), align: 'right' },
    { key: 'prompt', width: CALL_WIDTHS[3], label: t('calls.table.prompt'), align: 'right' },
    { key: 'completion', width: CALL_WIDTHS[4], label: t('calls.table.completion'), align: 'right' },
  ]

  return (
    <Dialog open={open} onClose={handleClose} maxWidth={RECORD_SURFACE.DIALOG_MAX_WIDTH} fullWidth>
      {/* The head's × is the only exit a phone has besides the back gesture: the
          dialog is full screen there. */}
      <FormDialogHeader name="view" title={t('calls.title', { code: llm?.code ?? '' })} onClose={handleClose} />
      {/* A phone's 16px gutter, not the dialog's 24: the table's pager needs 347px. */}
      <DialogContent sx={{ px: { xs: 2, sm: 3 } }}>
        <ServerPagedTable
          columns={columns}
          rows={calls.rows}
          rowKey={(call) => call.id}
          pagination={calls.pagination}
          empty={t('calls.empty')}
          loading={callsQuery.isFetching}
          renderCells={(call) => (
            <>
              <TableCell>
                <Label color={STATUS_COLORS[call.status]}>{t(`calls.status.${call.status}`)}</Label>
              </TableCell>
              <TableCell>
                <ClippedText text={formatDateTime(call.started_at)} />
              </TableCell>
              <TableCell align="right">
                <ClippedText text={`${(call.duration_ms / 1000).toFixed(1)}s`} />
              </TableCell>
              <TableCell align="right">
                <ClippedText text={String(call.prompt_token_count ?? '—')} />
              </TableCell>
              <TableCell align="right">
                <ClippedText text={String(call.completion_token_count ?? '—')} />
              </TableCell>
            </>
          )}
        />
      </DialogContent>
    </Dialog>
  )
}
