/**
 * Component create dialog — adds one composite to the chat agent's json-render catalog.
 *
 * Composites only: a primitive is a React component under
 * `components/agent-ui/primitives/`, added with its file and a seed revision
 * (rule://frontend-agent-ui) — a row made here would be a type the agent could
 * place and nothing could draw, so the server refuses one and this dialog does
 * not offer it.
 *
 * It creates and never edits: a row's scalars (`description`, `enabled`) are
 * edited in the row, and its `code` is fixed once. The two JSON fields are text
 * areas parsed on submit — a props schema and the template of primitives the
 * composite expands into. The server checks both again (a schema that is no
 * object schema, a template naming a type the catalog lacks) and answers with a
 * code this dialog words.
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
import { useCreateComponent } from '@/lib/api/hooks/useComponent'
import { useToast } from '@/hooks/useToast'
import { applyServerError } from '@/lib/api/formErrors'

/** Lengths mirror `ComponentCreateRequest` on the server. */
export const CODE_MAX_LENGTH = 64

export const DESCRIPTION_MAX_LENGTH = 1024

export const ACCEPTS_MAX_LENGTH = 128

/** A json-render type name: it starts like a React component. */
const CODE_PATTERN = /^[A-Z][A-Za-z0-9-]*$/

interface ComponentFormValues {
  code: string
  description: string
  props_schema: string
  spec: string
  accepts: string
}

const EMPTY_VALUES: ComponentFormValues = {
  code: '',
  description: '',
  props_schema: '{\n  "type": "object",\n  "properties": {},\n  "required": []\n}',
  spec: '{\n  "root": "root",\n  "elements": {\n    "root": {"type": "Card", "props": {}}\n  }\n}',
  accepts: '',
}

interface ComponentFormDialogProps {
  open: boolean
  onClose: () => void
}

export default function ComponentFormDialog({ open, onClose }: ComponentFormDialogProps) {
  const { t } = useTranslation('component')
  const { t: tCommon } = useTranslation('common')
  const toast = useToast()

  const createMutation = useCreateComponent()

  const schema = useMemo(
    () =>
      yup.object({
        code: yup
          .string()
          .required(tCommon('validation.required'))
          .max(CODE_MAX_LENGTH, tCommon('validation.max_length', { count: CODE_MAX_LENGTH }))
          .matches(CODE_PATTERN, t('validation.code_invalid')),
        description: yup
          .string()
          .required(tCommon('validation.required'))
          .max(DESCRIPTION_MAX_LENGTH, tCommon('validation.max_length', { count: DESCRIPTION_MAX_LENGTH })),
        props_schema: yup
          .string()
          .required(tCommon('validation.required'))
          .test('json', t('validation.json_invalid'), (value) => isJsonObject(value)),
        // Not `.required()`: the schema gives `spec` a default and refuses a
        // composite without one in its model validator - the JSON test is
        // what refuses an empty template here.
        spec: yup
          .string()
          .defined()
          .test('json', t('validation.json_invalid'), (value) => isJsonObject(value)),
        accepts: yup
          .string()
          .defined()
          .max(ACCEPTS_MAX_LENGTH, tCommon('validation.max_length', { count: ACCEPTS_MAX_LENGTH })),
      }),
    [t, tCommon],
  )

  const methods = useForm<ComponentFormValues>({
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

  const onSubmit = async (values: ComponentFormValues) => {
    const payload = {
      code: values.code,
      kind: 'COMPOSITE' as const,
      description: values.description,
      props_schema: JSON.parse(values.props_schema) as Record<string, unknown>,
      spec: JSON.parse(values.spec) as Record<string, unknown>,
      accepts: values.accepts === '' ? null : values.accepts,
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
        // Each refusal belongs to the field that caused it.
        fieldByCode: {
          conflict: 'code',
          component_unknown_type: 'spec',
        },
      })
    }
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      fullWidth
      maxWidth="md"
      slotProps={{ transition: { onEntered: focusFirstField } }}
    >
      <FormProvider methods={methods} onSubmit={methods.handleSubmit(onSubmit)}>
        <FormDialogHeader name="layers" title={t('create_title')} onClose={onClose} />

        <DialogContent sx={{ p: 2 }}>
          <Stack spacing={2} sx={{ pt: 1 }}>
            <RHFTextField name="code" label={t('form.code')} helperText={t('form.code_helper')} />
            <RHFTextField
              name="description"
              label={t('form.description')}
              helperText={t('form.description_helper')}
              multiline
              minRows={2}
            />
            <RHFTextField
              name="props_schema"
              label={t('form.props_schema')}
              helperText={t('form.props_schema_helper')}
              multiline
              minRows={5}
              slotProps={{ htmlInput: { style: { fontFamily: 'monospace' } } }}
            />
            <RHFTextField
              name="spec"
              label={t('form.spec')}
              helperText={t('form.spec_helper')}
              multiline
              minRows={6}
              slotProps={{ htmlInput: { style: { fontFamily: 'monospace' } } }}
            />
            <RHFTextField name="accepts" label={t('form.accepts')} helperText={t('form.accepts_helper')} />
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

/** Whether a text area holds one JSON object — what both JSON fields must be. */
export function isJsonObject(value: string | undefined): boolean {
  try {
    const parsed: unknown = JSON.parse(value ?? '')
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
  } catch {
    return false
  }
}
