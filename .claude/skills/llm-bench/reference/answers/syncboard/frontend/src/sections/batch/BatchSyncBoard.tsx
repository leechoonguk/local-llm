/**
 * 원장 동기화 현황판 — every ledger sync schedule, one row each, with how its
 * latest run ended.
 *
 * The question is "did last night's ledgers run", which the schedule screen
 * answers one dialog at a time: runs are read per schedule and no endpoint
 * crosses them. The board asks every sync schedule's log at once
 * (`useBatchLatestRuns`) and keeps one line per job; the history itself stays
 * `BatchRunsDialog`'s, and a row is the door to it — the same dialog, under the
 * same `batchRunKeys`, so opening it starts from the rows already fetched.
 *
 * Read-only on purpose: running, stopping and editing a schedule belong to the
 * schedule screen, where the confirmation and the running-state guard live.
 *
 * Not `ServerDataGrid`: the rows are a filtered handful, not a page of a
 * collection — nothing to page, sort or hide. A plain fixed table, as the runs
 * dialog draws, with every cell through `ClippedText`. The outcome badge is the
 * run log's vocabulary and colours, verbatim.
 */

import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  Box,
  Card,
  LinearProgress,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  Typography,
} from '@mui/material'
import type { ComponentProps } from 'react'
import ClippedText from '@/components/detail/ClippedText'
import Label from '@/components/label/Label'
import { RECORD_SURFACE } from '@/config'
import { useQueryErrorToast } from '@/hooks/useQueryErrorToast'
import { useBatchLatestRuns } from '@/lib/api/hooks/useBatch'
import BatchRunsDialog from '@/sections/batch/BatchRunsDialog'
import { formatDateTime } from '@/utils/formatTime'
import type { Batch, BatchRunStatus } from '@/types/batch'

type LabelColor = NonNullable<ComponentProps<typeof Label>['color']>

/**
 * A ledger sync job is known by its **code**, never its name: the code is what
 * the seeds write and `JOB_PROVIDERS` keys, so a fourth ledger appears here on
 * its own, and no job is named in this file.
 */
const LEDGER_SYNC_CODE_PREFIX = 'sync_'

const isLedgerSync = (batch: Batch) => batch.code.startsWith(LEDGER_SYNC_CODE_PREFIX)

/** The run log's map, keyed by the union so a sixth ending fails the build here. */
const STATUS_COLORS: Record<BatchRunStatus, LabelColor> = {
  RUNNING: 'info',
  SUCCEEDED: 'success',
  FAILED: 'error',
  STOPPED: 'warning',
  INTERRUPTED: 'default',
  SKIPPED: 'default',
}

/** Percentages, as the runs dialog declares them, so the columns keep their rhythm. */
const COLUMN_WIDTHS = ['32%', '16%', '14%', '16%', '22%'] as const

const ROW_HEIGHT = RECORD_SURFACE.TABLE_ROW_HEIGHT

export default function BatchSyncBoard() {
  const { t } = useTranslation('batch')
  const { t: tCommon } = useTranslation('common')
  const [historyBatch, setHistoryBatch] = useState<Batch | null>(null)

  const { rows, isLoading, schedules } = useBatchLatestRuns(isLedgerSync)

  useQueryErrorToast(schedules, tCommon('messages.load_failed'))

  return (
    <>
      <Card>
        <Typography variant="h6" sx={{ px: 3, pt: 3, pb: 2 }}>
          {t('syncboard.list_title')}
        </Typography>

        {/* Zero height when idle so the rows do not shift by the bar's 4px on every fetch. */}
        <Box sx={{ height: 0, overflow: 'visible' }}>{isLoading && <LinearProgress />}</Box>

        {rows.length === 0 ? (
          // The empty sentence is a fact only once the schedules have answered.
          !isLoading && (
            <Typography variant="body2" color="text.secondary" sx={{ px: 3, pb: 3 }}>
              {t('syncboard.empty')}
            </Typography>
          )
        ) : (
          <Table
            size="small"
            sx={{
              tableLayout: 'fixed',
              '& th, & td': { whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' },
            }}
          >
            <TableHead>
              <TableRow sx={{ height: ROW_HEIGHT }}>
                <TableCell sx={{ width: COLUMN_WIDTHS[0] }}>
                  <ClippedText text={t('syncboard.columns.sync_code')} />
                </TableCell>
                <TableCell sx={{ width: COLUMN_WIDTHS[1] }}>
                  <ClippedText text={t('syncboard.columns.sync_cron')} />
                </TableCell>
                <TableCell sx={{ width: COLUMN_WIDTHS[2] }}>
                  <ClippedText text={t('syncboard.columns.sync_enabled')} />
                </TableCell>
                <TableCell sx={{ width: COLUMN_WIDTHS[3] }}>
                  <ClippedText text={t('syncboard.columns.last_outcome')} />
                </TableCell>
                <TableCell sx={{ width: COLUMN_WIDTHS[4] }}>
                  <ClippedText text={t('syncboard.columns.last_finished')} />
                </TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {rows.map(({ batch, latest, isLoading: logLoading }) => (
                <TableRow
                  key={batch.id}
                  hover
                  onClick={() => setHistoryBatch(batch)}
                  sx={{ height: ROW_HEIGHT, cursor: 'pointer' }}
                >
                  <TableCell>
                    <ClippedText text={batch.code} />
                  </TableCell>
                  <TableCell>
                    <ClippedText text={batch.cron} />
                  </TableCell>
                  <TableCell>
                    <Label color={batch.enabled ? 'success' : 'default'}>
                      {batch.enabled ? tCommon('status.enabled') : tCommon('status.disabled')}
                    </Label>
                  </TableCell>
                  <TableCell>
                    {latest !== null ? (
                      <Label color={STATUS_COLORS[latest.status]}>
                        {t(`runs.status.${latest.status}`)}
                      </Label>
                    ) : (
                      // "No run yet" is a fact only once the log has answered empty.
                      <ClippedText text={logLoading ? '—' : t('syncboard.no_run')} />
                    )}
                  </TableCell>
                  <TableCell>
                    <ClippedText
                      text={latest?.finished_at != null ? formatDateTime(latest.finished_at) : '—'}
                    />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>

      <BatchRunsDialog
        open={historyBatch !== null}
        batch={historyBatch}
        onClose={() => setHistoryBatch(null)}
      />
    </>
  )
}
