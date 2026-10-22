/**
 * LLM token dialog — replaces the API token of one registered model.
 *
 * The token is write-only: the server answers `api_token_set` and never the
 * token, so no cell can show it and the row editor cannot hold it. The input
 * starts empty, its placeholder is the mask when a token is stored, and saving
 * sends the typed value as the row's new token (`PATCH` with `api_token` alone).
 */

import { useEffect, useMemo } from 'react'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { yupResolver } from '@hookform/resolvers/yup'
import * as yup from 'yup'
import { Button, Dialog, DialogActions, DialogContent, Stack } from '@mui/material'
import FormProvider from '@/components/hook-form/FormProvider'
import FormDialogHeader from '@/components/dialog/FormDialogHeader'
import RHFTextField from '@/components/hook-form/RHFTextField'
import { useUpdateLlm } from '@/lib/api/hooks/useLlm'
import { useToast } from '@/hooks/useToast'
import { applyServerError } from '@/lib/api/formErrors'
import { API_TOKEN_MAX_LENGTH } from '@/sections/llm/LlmFormDialog'
import type { Llm } from '@/types/llm'

/** What the input's placeholder shows over a stored token: never the token. */
const TOKEN_MASK = '••••••••'

interface LlmTokenValues {
  api_token: string
}

const EMPTY_VALUES: LlmTokenValues = { api_token: '' }

interface LlmTokenDialogProps {
  open: boolean
  llm: Llm | null
  onClose: () => void
}

export default function LlmTokenDialog({ open, llm, onClose }: LlmTokenDialogProps) {
  const { t } = useTranslation('llm')
  const { t: tCommon } = useTranslation('common')
  const toast = useToast()

  const updateMutation = useUpdateLlm()

  const schema = useMemo(
    () =>
      yup.object({
        // Required: the server refuses an empty string, and saving nothing is no change.
        api_token: yup
          .string()
          .required(tCommon('validation.required'))
          .max(API_TOKEN_MAX_LENGTH, tCommon('validation.max_length', { count: API_TOKEN_MAX_LENGTH })),
      }),
    [tCommon],
  )

  const methods = useForm<LlmTokenValues>({
    resolver: yupResolver(schema),
    defaultValues: EMPTY_VALUES,
  })

  useEffect(() => {
    if (!open) return
    methods.reset(EMPTY_VALUES)
  }, [open, methods])

  const onSubmit = async (values: LlmTokenValues) => {
    if (llm === null) return
    try {
      await updateMutation.mutateAsync({ id: llm.id, data: { api_token: values.api_token } })
      toast.success(tCommon('messages.saved'))
      onClose()
    } catch (error) {
      applyServerError(error, { t: tCommon, setError: methods.setError, toastError: toast.error })
    }
  }

  // The caret starts in the token box once the dialog has entered (an
  // `autoFocus` lost to the dialog's own focus trap).
  return (
    <Dialog
      open={open}
      onClose={onClose}
      slotProps={{ transition: { onEntered: () => methods.setFocus('api_token') } }}
    >
      <FormProvider methods={methods} onSubmit={methods.handleSubmit(onSubmit)}>
        <FormDialogHeader name="lock" title={t('token_title')} caption={llm?.code} onClose={onClose} />

        <DialogContent sx={{ p: 2 }}>
          <Stack spacing={2} sx={{ pt: 1 }}>
            <RHFTextField
              name="api_token"
              type="password"
              autoComplete="new-password"
              label={t('form.api_token')}
              placeholder={llm?.api_token_set === true ? TOKEN_MASK : undefined}
              helperText={llm?.api_token_set === true ? t('token.stored') : t('token.unset')}
            />
          </Stack>
        </DialogContent>

        <DialogActions sx={{ py: 1.5, px: 2 }}>
          <Button color="inherit" onClick={onClose}>
            {tCommon('actions.cancel')}
          </Button>
          <Button type="submit" variant="contained" disabled={updateMutation.isPending}>
            {tCommon('actions.save')}
          </Button>
        </DialogActions>
      </FormProvider>
    </Dialog>
  )
}
