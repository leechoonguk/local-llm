/**
 * One background report, followed in the chat turn that asked for it.
 *
 * The run outlives the turn that started it, so the card reads the report
 * itself (`useLibraryChatReport`), polled while it waits or works: the plan as the
 * agent last wrote it, the steps it has taken, and a stop. Once it succeeded
 * the card is the report — the screen the run stored, drawn with the chat's
 * own primitives, and the same spec drawn as a PDF on request. Once it failed,
 * the reason, in the words the codes map to.
 */

import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { ComponentProps } from 'react'
import { Box, Button, Card, CircularProgress, Divider, Stack, Typography } from '@mui/material'
import AgentSpecView from '@/components/agent-ui/AgentSpecView'
import { storedSpec } from '@/components/agent-ui/stored'
import Iconify from '@/components/iconify/Iconify'
import Label from '@/components/label/Label'
import { useToast } from '@/hooks/useToast'
import { toApiError } from '@/lib/api/errors'
import { serverErrorMessage } from '@/lib/api/formErrors'
import { isActiveReport, useLibraryChatReport, useStopLibraryChatReport } from '@/lib/api/hooks/useLibrary'
import type { AgentRunStatus, AgentTodo } from '@/types/agent'

type LabelColor = NonNullable<ComponentProps<typeof Label>['color']>

/** `ck_agent_run_status`, verbatim — the compiler refuses a map that misses one. */
const STATUS_COLORS: Record<AgentRunStatus, LabelColor> = {
  QUEUED: 'default',
  RUNNING: 'info',
  SUCCEEDED: 'success',
  FAILED: 'error',
  STOPPED: 'warning',
  INTERRUPTED: 'warning',
}

/** How many of the latest steps the card lists while the run works. */
const RECENT_STEPS = 4

export default function LibraryChatReportCard({ agentRunId }: { agentRunId: string }) {
  const { t } = useTranslation('chat')
  const { t: tCommon } = useTranslation('common')
  const toast = useToast()
  const { data: report, isError } = useLibraryChatReport(agentRunId)
  const stop = useStopLibraryChatReport()
  /** Whether the PDF is being drawn — a report of charts takes a moment. */
  const [printing, setPrinting] = useState(false)

  if (isError) {
    return (
      <Card variant="outlined" sx={{ p: 2, alignSelf: 'stretch' }}>
        <Typography variant="body2" sx={{ color: 'text.secondary' }}>
          {serverErrorMessage('not_found', tCommon)}
        </Typography>
      </Card>
    )
  }

  if (report === undefined) {
    return (
      <Card variant="outlined" sx={{ p: 2, alignSelf: 'stretch' }}>
        <CircularProgress size={16} />
      </Card>
    )
  }

  const { run, steps } = report
  const active = isActiveReport(report)
  const spec = storedSpec(run.report_spec)
  const title = run.title ?? run.question

  const onStop = () =>
    stop.mutate(run.id, {
      onError: (error) => toast.error(serverErrorMessage(toApiError(error).code, tCommon)),
    })

  const onDownload = () => {
    if (spec === null) return
    setPrinting(true)
    // Loaded on the click: the PDF renderer and its font are a megabyte the
    // chat has no use for until a reader asks for a file. A failure here is
    // this tab's own drawing, not a request - there is no server code to map.
    import('@/components/agent-ui/pdf')
      .then(({ downloadReportPdf }) => downloadReportPdf(spec, title))
      .catch(() => toast.error(t('report.pdf_failed')))
      .finally(() => setPrinting(false))
  }

  return (
    <Card variant="outlined" sx={{ p: 2, alignSelf: 'stretch' }}>
      <Stack spacing={1.5}>
        <Stack direction="row" alignItems="center" spacing={1}>
          <Iconify name="layers" />
          <Typography variant="subtitle2" sx={{ flexGrow: 1 }} noWrap>
            {title}
          </Typography>
          <Label color={STATUS_COLORS[run.status]}>{t(`report.status.${run.status}`)}</Label>
          {active && (
            <Button
              size="small"
              color="error"
              startIcon={<Iconify name="stop" />}
              disabled={stop.isPending}
              onClick={onStop}
            >
              {t('report.stop')}
            </Button>
          )}
          {spec !== null && (
            <Button
              size="small"
              startIcon={printing ? <CircularProgress size={14} /> : <Iconify name="download" />}
              disabled={printing}
              onClick={onDownload}
            >
              {t('report.download_pdf')}
            </Button>
          )}
        </Stack>

        {run.todos.length > 0 && run.status !== 'SUCCEEDED' && (
          <Stack spacing={0.5}>
            {run.todos.map(asTodo).map((todo) => (
              <TodoRow key={todo.content} todo={todo} />
            ))}
          </Stack>
        )}

        {active && steps.length > 0 && (
          <Stack spacing={0.25}>
            <Typography variant="caption" sx={{ color: 'text.secondary' }}>
              {t('report.steps', { count: steps.length })}
            </Typography>
            {steps.slice(-RECENT_STEPS).map((step) => (
              <Typography
                key={step.id}
                variant="caption"
                noWrap
                sx={{ color: step.status === 'FAILED' ? 'error.main' : 'text.secondary' }}
              >
                {step.kind === 'TASK' ? t('report.handed_off') : step.name} · {step.summary}
              </Typography>
            ))}
          </Stack>
        )}

        {run.status === 'FAILED' && (
          <Typography variant="body2" sx={{ color: 'error.main' }}>
            {serverErrorMessage(run.error_code ?? 'unknown', tCommon)}
          </Typography>
        )}

        {run.status === 'SUCCEEDED' && spec !== null && (
          <>
            <Divider />
            <Box>
              <AgentSpecView spec={spec} settled />
            </Box>
          </>
        )}
      </Stack>
    </Card>
  )
}

/** One item of the plan: done, under way, or still to do. */
function TodoRow({ todo }: { todo: AgentTodo }) {
  return (
    <Stack direction="row" alignItems="center" spacing={1}>
      {todo.status === 'in_progress' ? (
        <CircularProgress size={12} />
      ) : (
        <Iconify
          name={todo.status === 'completed' ? 'success' : 'clock'}
          width={14}
          sx={{ color: todo.status === 'completed' ? 'success.main' : 'text.disabled' }}
        />
      )}
      <Typography
        variant="body2"
        sx={{ color: todo.status === 'completed' ? 'text.secondary' : 'text.primary' }}
      >
        {todo.content}
      </Typography>
    </Stack>
  )
}

/** A plan item as the card reads it; a status it does not know reads as still to do. */
function asTodo(item: Record<string, string>): AgentTodo {
  const status = item.status
  return {
    content: item.content ?? '',
    status: status === 'completed' || status === 'in_progress' ? status : 'pending',
  }
}
