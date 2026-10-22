/**
 * Agent call log — one wording's model calls, newest first, read back from Phoenix.
 *
 * The execution-log leg of the operations pattern (rule://product-areas): every
 * model call an agent makes is an LLM span stamped with the wording's id and
 * the row version it ran with, so this is the row's own log with no table
 * behind it, and an edit's effect is read off the version column. A Phoenix that is down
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
import { useAgentCallList } from '@/lib/api/hooks/useAgent'
import { formatDateTime } from '@/utils/formatTime'
import type { Agent, AgentCallResponse, AgentCallStatus } from '@/types/agent'

type LabelColor = NonNullable<ComponentProps<typeof Label>['color']>

/** Phoenix's span status, the whole vocabulary — `UNSET` is a span no one marked. */
const STATUS_COLORS: Record<AgentCallStatus, LabelColor> = {
  OK: 'success',
  ERROR: 'error',
  UNSET: 'default',
}

const CALL_WIDTHS = ['14%', '30%', '14%', '14%', '14%', '14%'] as const

interface AgentCallsDialogProps {
  open: boolean
  agent: Agent | null
  onClose: () => void
}

export default function AgentCallsDialog({ open, agent, onClose }: AgentCallsDialogProps) {
  const { t } = useTranslation('agent')
  const { t: tCommon } = useTranslation('common')

  const callsPage = useServerTablePage<AgentCallResponse>()
  const agentId = open && agent !== null ? agent.id : null
  const callsQuery = useAgentCallList(agentId, callsPage.params)
  const calls = callsPage.resolve(callsQuery.data)

  useQueryErrorToast(callsQuery, tCommon('messages.load_failed'))

  const handleClose = () => {
    callsPage.reset()
    onClose()
  }

  const columns: TableColumn[] = [
    { key: 'status', width: CALL_WIDTHS[0], label: t('calls.table.status') },
    { key: 'started_at', width: CALL_WIDTHS[1], label: t('calls.table.started_at') },
    { key: 'version', width: CALL_WIDTHS[2], label: t('calls.table.version'), align: 'right' },
    { key: 'duration', width: CALL_WIDTHS[3], label: t('calls.table.duration'), align: 'right' },
    { key: 'prompt', width: CALL_WIDTHS[4], label: t('calls.table.prompt'), align: 'right' },
    { key: 'completion', width: CALL_WIDTHS[5], label: t('calls.table.completion'), align: 'right' },
  ]

  return (
    <Dialog open={open} onClose={handleClose} maxWidth={RECORD_SURFACE.DIALOG_MAX_WIDTH} fullWidth>
      {/* The head's × is the only exit a phone has besides the back gesture: the
          dialog is full screen there. */}
      <FormDialogHeader name="view" title={t('calls.title', { title: agent?.title ?? '' })} onClose={handleClose} />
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
                <ClippedText text={call.version === null ? '—' : `v${call.version}`} />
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
