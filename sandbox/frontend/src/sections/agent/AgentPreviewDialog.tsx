/**
 * Agent preview — the whole system prompt a wording's agent would be given now.
 *
 * The exercise verb of the row (rule://product-areas): the rules as saved,
 * then what the code appends after them — today's date, the catalog, the
 * tools' result models — read where the model reads them. The server checks
 * the rules as a save would; a refusal is the toast's sentence.
 */

import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { Box, CircularProgress, Dialog, DialogContent, Typography } from '@mui/material'
import FormDialogHeader from '@/components/dialog/FormDialogHeader'
import { useToast } from '@/hooks/useToast'
import { toApiError } from '@/lib/api/errors'
import { serverErrorMessage } from '@/lib/api/formErrors'
import { usePreviewAgent } from '@/lib/api/hooks/useAgent'
import type { Agent } from '@/types/agent'

interface AgentPreviewDialogProps {
  agent: Agent | null
  onClose: () => void
}

export default function AgentPreviewDialog({ agent, onClose }: AgentPreviewDialogProps) {
  const { t } = useTranslation('agent')
  const { t: tCommon } = useTranslation('common')
  const toast = useToast()
  const preview = usePreviewAgent()
  const { mutate } = preview
  // The answer is shown only for the row it was asked for: the dialog reopened
  // on another row keeps the last answer until the new one lands.
  const text =
    agent !== null && preview.variables?.id === agent.id
      ? (preview.data?.system_prompt ?? null)
      : null

  useEffect(() => {
    if (agent === null) return
    mutate(
      { id: agent.id, data: {} },
      { onError: (error) => toast.error(serverErrorMessage(toApiError(error).code, tCommon)) },
    )
  }, [agent, mutate, toast, tCommon])

  return (
    <Dialog open={agent !== null} onClose={onClose} maxWidth="md" fullWidth>
      <FormDialogHeader name="view" title={t('preview.title', { title: agent?.title ?? '' })} onClose={onClose} />
      <DialogContent>
        {text === null ? (
          <CircularProgress size={20} />
        ) : (
          <Box sx={{ p: 2, borderRadius: 1.5, bgcolor: 'background.neutral' }}>
            <Typography
              component="pre"
              variant="body2"
              sx={{ m: 0, whiteSpace: 'pre-wrap', wordBreak: 'break-word', fontFamily: 'monospace' }}
            >
              {text}
            </Typography>
          </Box>
        )}
      </DialogContent>
    </Dialog>
  )
}
