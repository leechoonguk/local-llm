/**
 * Agent create dialog — files one wording of an agent's rules.
 *
 * A wording is added, not rewritten: a new row, previewed and activated when
 * it reads right, and the old one stays to go back to. So the dialog opens
 * empty, or filled from an existing wording (`source`) to start from its text —
 * the rules are paragraphs, which no grid cell can hold. `code` is chosen once;
 * the server checks the rules against the declared tools and answers a
 * vocabulary refusal on the rules field.
 */

import { useEffect, useMemo } from 'react'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { yupResolver } from '@hookform/resolvers/yup'
import * as yup from 'yup'
import { Button, Dialog, DialogActions, DialogContent, MenuItem, Stack } from '@mui/material'
import FormProvider from '@/components/hook-form/FormProvider'
import FormDialogHeader from '@/components/dialog/FormDialogHeader'
import RHFSwitch from '@/components/hook-form/RHFSwitch'
import RHFTextField from '@/components/hook-form/RHFTextField'
import { useCreateAgent } from '@/lib/api/hooks/useAgent'
import { useToast } from '@/hooks/useToast'
import { applyServerError } from '@/lib/api/formErrors'
import type { Agent, AgentCode } from '@/types/agent'

/** Lengths mirror `AgentCreateRequest` on the server. */
export const TITLE_MAX_LENGTH = 120

export const RULES_MAX_LENGTH = 20000

export const AGENT_CODES: readonly AgentCode[] = [
  'AGENT',
  'CHAT',
  'REPORT',
  'COLLECTOR',
  'SUMMARY',
]

/**
 * The rules box's rows: it opens at the first and scrolls past the second. The
 * chat's rules are about thirty lines; grown to all of them the box pushed the
 * dialog's save under the paper's edge, and at sixteen rows a 1365x768 window
 * still cut the button in half - a click there landed on the backdrop and
 * closed the dialog unsaved (measured on a copy).
 */
const RULES_MIN_ROWS = 6

const RULES_MAX_ROWS = 10

interface AgentFormValues {
  code: AgentCode
  title: string
  rules: string
  active: boolean
}

const EMPTY_VALUES: AgentFormValues = { code: 'CHAT', title: '', rules: '', active: false }

interface AgentFormDialogProps {
  open: boolean
  /** The wording to start from, or null for an empty form. */
  source: Agent | null
  onClose: () => void
}

export default function AgentFormDialog({ open, source, onClose }: AgentFormDialogProps) {
  const { t } = useTranslation('agent')
  const { t: tCommon } = useTranslation('common')
  const toast = useToast()

  const createMutation = useCreateAgent()

  const schema = useMemo(
    () =>
      yup.object({
        code: yup.mixed<AgentCode>().oneOf(AGENT_CODES).required(tCommon('validation.required')),
        title: yup
          .string()
          .required(tCommon('validation.required'))
          .max(TITLE_MAX_LENGTH, tCommon('validation.max_length', { count: TITLE_MAX_LENGTH })),
        rules: yup
          .string()
          .required(tCommon('validation.required'))
          .max(RULES_MAX_LENGTH, tCommon('validation.max_length', { count: RULES_MAX_LENGTH })),
        active: yup.boolean().defined(),
      }),
    [tCommon],
  )

  const methods = useForm<AgentFormValues>({
    resolver: yupResolver(schema),
    defaultValues: EMPTY_VALUES,
  })

  // The caret starts in the first field once the dialog has entered (an
  // `autoFocus` lost to the dialog's own focus trap): on a copy the agent is fixed, so the title.
  const focusFirstField = () => methods.setFocus(source === null ? 'code' : 'title')

  useEffect(() => {
    if (!open) return
    methods.reset(
      source === null
        ? EMPTY_VALUES
        : { code: source.code, title: '', rules: source.rules, active: false },
    )
  }, [open, source, methods])

  const onSubmit = async (values: AgentFormValues) => {
    try {
      await createMutation.mutateAsync(values)
      toast.success(tCommon('messages.created'))
      onClose()
    } catch (error) {
      applyServerError(error, {
        t: tCommon,
        setError: methods.setError,
        toastError: toast.error,
        // A vocabulary refusal is about the rules the operator typed.
        fieldByCode: {
          agent_prompt_unknown_tool: 'rules',
          agent_prompt_state_path: 'rules',
          agent_prompt_chart_key: 'rules',
        },
      })
    }
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      maxWidth="md"
      fullWidth
      slotProps={{ transition: { onEntered: focusFirstField } }}
    >
      <FormProvider methods={methods} onSubmit={methods.handleSubmit(onSubmit)}>
        <FormDialogHeader name="layers" title={t('create_title')} onClose={onClose} />

        <DialogContent sx={{ p: 2 }}>
          <Stack spacing={2} sx={{ pt: 1 }}>
            {/* Read-only, not disabled, when copying: a disabled field is left out of
                the submitted values, and the copy was refused as missing its agent. */}
            <RHFTextField
              select
              name="code"
              label={t('form.code')}
              slotProps={{ input: { readOnly: source !== null } }}
            >
              {AGENT_CODES.map((code) => (
                <MenuItem key={code} value={code}>
                  {t(`code.${code}`)}
                </MenuItem>
              ))}
            </RHFTextField>
            <RHFTextField name="title" label={t('form.title')} helperText={t('form.title_helper')} />
            <RHFTextField
              name="rules"
              label={t('form.rules')}
              helperText={t('form.rules_helper')}
              multiline
              minRows={RULES_MIN_ROWS}
              maxRows={RULES_MAX_ROWS}
              slotProps={{ htmlInput: { style: { fontFamily: 'monospace' } } }}
            />
            <RHFSwitch name="active" label={t('form.active')} />
          </Stack>
        </DialogContent>

        <DialogActions sx={{ py: 1.5, px: 2 }}>
          <Button color="inherit" onClick={onClose}>
            {tCommon('actions.cancel')}
          </Button>
          <Button type="submit" variant="contained" disabled={createMutation.isPending}>
            {tCommon('actions.save')}
          </Button>
        </DialogActions>
      </FormProvider>
    </Dialog>
  )
}
