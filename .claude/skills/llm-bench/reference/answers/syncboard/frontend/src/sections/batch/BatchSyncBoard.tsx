/**
 * 원장 동기화 현황판 — every ledger sync schedule and how its last run ended.
 *
 * The question this screen answers is "did last night work", which today costs
 * one dialog per schedule: the run log is read per schedule and there is no
 * endpoint that crosses them. The board asks the same questions in parallel and
 * puts the answers on one page.
 *
 * Read-only on purpose. Starting and stopping a job is the schedule screen's,
 * where the confirmation and the running-state guard already live; a board that
 * also ran jobs would be a second place to get that wrong.
 *
 * Not `ServerDataGrid`: the collection is the sync schedules, which is a
 * bounded list the fan-out already caps — there is no page to fetch, and that
 * template's chrome (density, column visibility, a toolbar) is a list screen's.
 * The status vocabulary and its colours are the run log's, verbatim.
 */
import { useTranslation } from 'react-i18next'
import { Card, Table, TableBody, TableCell, TableHead, TableRow, Typography } from '@mui/material'
import type { ComponentProps } from 'react'
import ClippedText from '@/components/detail/ClippedText'
import Label from '@/components/label/Label'
import { useSyncBoard } from '@/lib/api/hooks/useBatch'
import { formatDateTime } from '@/utils/formatTime'
import type { BatchRunStatus } from '@/types/batch'

type LabelColor = NonNullable<ComponentProps<typeof Label>['color']>

/**
 * The run log's whole vocabulary, keyed by status so the compiler refuses a map
 * that misses an ending — the same map the runs dialog carries.
 */
const STATUS_COLORS: Record<BatchRunStatus, LabelColor> = {
  RUNNING: 'info',
  SUCCEEDED: 'success',
  FAILED: 'error',
  STOPPED: 'warning',
  INTERRUPTED: 'default',
  SKIPPED: 'default',
}

/** Percentages, so the columns keep their rhythm at any width. */
const COLUMN_WIDTHS = ['34%', '16%', '14%', '18%', '18%'] as const

export default function BatchSyncBoard() {
  const { t } = useTranslation('batch')
  const { rows, isLoading } = useSyncBoard()

  return (
    <Card sx={{ p: 3 }}>
      <Typography variant="h6" sx={{ mb: 2 }}>
        {t('syncboard.title')}
      </Typography>
      <Table size="small">
        <TableHead>
          <TableRow>
            <TableCell sx={{ width: COLUMN_WIDTHS[0] }}><ClippedText text={t('syncboard.columns.job_code')} /></TableCell>
            <TableCell sx={{ width: COLUMN_WIDTHS[1] }}><ClippedText text={t('syncboard.columns.schedule')} /></TableCell>
            <TableCell sx={{ width: COLUMN_WIDTHS[2] }}><ClippedText text={t('syncboard.columns.active')} /></TableCell>
            <TableCell sx={{ width: COLUMN_WIDTHS[3] }}><ClippedText text={t('syncboard.columns.last_run')} /></TableCell>
            <TableCell sx={{ width: COLUMN_WIDTHS[4] }}><ClippedText text={t('syncboard.columns.ended_at')} /></TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {rows.map(({ batch, latest }) => (
            <TableRow key={batch.id} hover>
              <TableCell>
                <ClippedText text={batch.code} />
              </TableCell>
              <TableCell>
                <ClippedText text={batch.cron} />
              </TableCell>
              <TableCell>
                <Label color={batch.enabled ? 'success' : 'default'}>
                  {batch.enabled ? t('syncboard.enabled.on') : t('syncboard.enabled.off')}
                </Label>
              </TableCell>
              <TableCell>
                {latest === null ? (
                  <Typography variant="body2" color="text.secondary">
                    {t('syncboard.never_run')}
                  </Typography>
                ) : (
                  <Label color={STATUS_COLORS[latest.status]}>{latest.status}</Label>
                )}
              </TableCell>
              <TableCell>
                <ClippedText
                  text={latest?.finished_at == null ? '—' : formatDateTime(latest.finished_at)}
                />
              </TableCell>
            </TableRow>
          ))}
          {!isLoading && rows.length === 0 && (
            <TableRow>
              <TableCell colSpan={COLUMN_WIDTHS.length}>
                <Typography variant="body2" color="text.secondary">
                  {t('syncboard.empty')}
                </Typography>
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
    </Card>
  )
}
