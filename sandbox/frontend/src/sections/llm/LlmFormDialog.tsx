/**
 * LLM create dialog — registers one model the chat agent can speak to.
 *
 * It creates and never edits: the row's scalars are columns the row types into
 * (rule://frontend-screens, Editing In Place). The dialog stays for the two
 * fields a row cannot hold — `code`, chosen once, and `api_token`, which the
 * server never sends back, so no cell could show what it would be editing.
 *
 * The limits are exported: the row editor judges the same values, and a second
 * copy of a number is how a cell starts accepting what the dialog refuses.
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
import { useCreateLlm } from '@/lib/api/hooks/useLlm'
import { useToast } from '@/hooks/useToast'
import { applyServerError } from '@/lib/api/formErrors'
import type { LlmReasoningEffort, LlmThinkingMode, LlmWireFormat } from '@/types/llm'

/** Lengths and bounds mirror `LlmCreateRequest` on the server. */
export const CODE_MAX_LENGTH = 64

export const BASE_URL_MAX_LENGTH = 512

export const MODEL_MAX_LENGTH = 128

export const API_TOKEN_MAX_LENGTH = 2048

export const TIMEOUT_MS_MAX = 600000

export const MAX_OUTPUT_TOKENS_MAX = 128000

/** `^[a-z0-9][a-z0-9-]*$` — the server's own pattern for a code. */
const CODE_PATTERN = /^[a-z0-9][a-z0-9-]*$/

/** An http(s) origin and path — the server refuses the rest with the same rule. */
export const BASE_URL_PATTERN = /^https?:\/\/[^\s/?#]+(\/[^\s?#]*)?$/

export const THINKING_MODES: readonly LlmThinkingMode[] = ['DEFAULT', 'ON', 'OFF']

export const PROVIDERS: readonly LlmWireFormat[] = ['OPENAI_COMPATIBLE', 'GEMINI', 'ANTHROPIC']

export const REASONING_EFFORTS: readonly LlmReasoningEffort[] = ['DEFAULT', 'LOW', 'MEDIUM', 'HIGH']

/** An empty box is the model's default; otherwise a whole number the server accepts. */
export function isMaxOutputTokens(value: string | undefined): boolean {
  const trimmed = (value ?? '').trim()
  if (trimmed === '') return true
  const tokens = Number(trimmed)
  return Number.isInteger(tokens) && tokens >= 1 && tokens <= MAX_OUTPUT_TOKENS_MAX
}

interface LlmFormValues {
  code: string
  provider: LlmWireFormat
  base_url: string
  model: string
  api_token: string
  timeout_ms: number
  thinking_mode: LlmThinkingMode
  reasoning_effort: LlmReasoningEffort
  max_output_tokens: string
  active: boolean
}

const EMPTY_VALUES: LlmFormValues = {
  code: '',
  provider: 'OPENAI_COMPATIBLE',
  base_url: '',
  model: '',
  api_token: '',
  timeout_ms: 180000,
  thinking_mode: 'OFF',
  reasoning_effort: 'DEFAULT',
  max_output_tokens: '',
  active: false,
}

interface LlmFormDialogProps {
  open: boolean
  onClose: () => void
}

export default function LlmFormDialog({ open, onClose }: LlmFormDialogProps) {
  const { t } = useTranslation('llm')
  const { t: tCommon } = useTranslation('common')
  const toast = useToast()

  const createMutation = useCreateLlm()

  const schema = useMemo(
    () =>
      yup.object({
        code: yup
          .string()
          .required(tCommon('validation.required'))
          .max(CODE_MAX_LENGTH, tCommon('validation.max_length', { count: CODE_MAX_LENGTH }))
          .matches(CODE_PATTERN, t('validation.code_invalid')),
        provider: yup.mixed<LlmWireFormat>().oneOf(PROVIDERS).defined(),
        base_url: yup
          .string()
          .required(tCommon('validation.required'))
          .max(BASE_URL_MAX_LENGTH, tCommon('validation.max_length', { count: BASE_URL_MAX_LENGTH }))
          .matches(BASE_URL_PATTERN, t('validation.base_url_invalid')),
        model: yup
          .string()
          .required(tCommon('validation.required'))
          .max(MODEL_MAX_LENGTH, tCommon('validation.max_length', { count: MODEL_MAX_LENGTH })),
        api_token: yup
          .string()
          .defined()
          .max(API_TOKEN_MAX_LENGTH, tCommon('validation.max_length', { count: API_TOKEN_MAX_LENGTH })),
        timeout_ms: yup
          .number()
          .typeError(t('validation.timeout_invalid'))
          .defined()
          .integer(t('validation.timeout_invalid'))
          .min(1, t('validation.timeout_invalid'))
          .max(TIMEOUT_MS_MAX, t('validation.timeout_invalid')),
        thinking_mode: yup.mixed<LlmThinkingMode>().oneOf(THINKING_MODES).defined(),
        reasoning_effort: yup.mixed<LlmReasoningEffort>().oneOf(REASONING_EFFORTS).defined(),
        max_output_tokens: yup
          .string()
          .defined()
          .test('max_output_tokens', t('validation.max_output_tokens_invalid'), isMaxOutputTokens),
        active: yup.boolean().defined(),
      }),
    [t, tCommon],
  )

  const methods = useForm<LlmFormValues>({
    resolver: yupResolver(schema),
    defaultValues: EMPTY_VALUES,
  })

  // The caret starts in the first field once the dialog has entered (an
  // `autoFocus` lost to the dialog's own focus trap).
  const focusFirstField = () => methods.setFocus('code')

  useEffect(() => {
    if (!open) return
    methods.reset(EMPTY_VALUES)
  }, [open, methods])

  const onSubmit = async (values: LlmFormValues) => {
    const payload = {
      code: values.code,
      provider: values.provider,
      base_url: values.base_url,
      model: values.model,
      // An empty box is "no token" — the server refuses an empty string.
      api_token: values.api_token === '' ? null : values.api_token,
      timeout_ms: values.timeout_ms,
      thinking_mode: values.thinking_mode,
      reasoning_effort: values.reasoning_effort,
      // An empty box is the model's own limit.
      max_output_tokens: values.max_output_tokens.trim() === '' ? null : Number(values.max_output_tokens),
      active: values.active,
    }
    try {
      await createMutation.mutateAsync(payload)
      toast.success(tCommon('messages.created'))
      onClose()
    } catch (error) {
      applyServerError(error, {
        t: tCommon,
        setError: methods.setError,
        toastError: toast.error,
        // A taken code, a code not derived from the model, a hosted model
        // switched on without its key - each lands on the field that owns it.
        fieldByCode: {
          conflict: 'code',
          llm_code_not_derived: 'code',
          llm_token_required: 'api_token',
        },
      })
    }
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      slotProps={{ transition: { onEntered: focusFirstField } }}
    >
      <FormProvider methods={methods} onSubmit={methods.handleSubmit(onSubmit)}>
        <FormDialogHeader name="layers" title={t('create_title')} onClose={onClose} />

        <DialogContent sx={{ p: 2 }}>
          <Stack spacing={2} sx={{ pt: 1 }}>
            <RHFTextField name="code" label={t('form.code')} helperText={t('form.code_helper')} />
            <RHFTextField select name="provider" label={t('form.provider')}>
              {PROVIDERS.map((provider) => (
                <MenuItem key={provider} value={provider}>
                  {t(`provider.${provider}`)}
                </MenuItem>
              ))}
            </RHFTextField>
            <RHFTextField
              name="base_url"
              label={t('form.base_url')}
              helperText={t('form.base_url_helper')}
            />
            <RHFTextField name="model" label={t('form.model')} helperText={t('form.model_helper')} />
            <RHFTextField
              name="api_token"
              type="password"
              label={t('form.api_token')}
              helperText={t('form.api_token_helper')}
            />
            <RHFTextField name="timeout_ms" type="number" label={t('form.timeout_ms')} />
            <RHFTextField select name="thinking_mode" label={t('form.thinking_mode')}>
              {THINKING_MODES.map((mode) => (
                <MenuItem key={mode} value={mode}>
                  {t(`thinking_mode.${mode}`)}
                </MenuItem>
              ))}
            </RHFTextField>
            <RHFTextField select name="reasoning_effort" label={t('form.reasoning_effort')}>
              {REASONING_EFFORTS.map((effort) => (
                <MenuItem key={effort} value={effort}>
                  {t(`reasoning_effort.${effort}`)}
                </MenuItem>
              ))}
            </RHFTextField>
            <RHFTextField
              name="max_output_tokens"
              type="number"
              label={t('form.max_output_tokens')}
              helperText={t('form.max_output_tokens_helper')}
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
