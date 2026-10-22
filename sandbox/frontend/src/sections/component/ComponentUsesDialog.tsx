/**
 * Component uses — one catalog entry's expansions, and a preview that adds one.
 *
 * The execution-log leg of the operations pattern (rule://product-areas): every
 * time the chat places the component, the server expands it on a traced span
 * stamped with the row's id, so the log is read back from Phoenix with no table
 * behind it. The preview is the same expansion run now with the props typed
 * here, drawn by the chat's own renderer (`components/agent-ui`) — what an operator
 * sees is what a reader would.
 *
 * A Phoenix that is down or unset is the load toast's 503; props that do not
 * fit the component's schema are the preview's own refusal, worded from its code.
 *
 * The props start as an example built from the component's own schema, not
 * `{}`: measured, `{}` was refused for six of the eight seeded primitives
 * (each has a required prop), so the first press of the button always failed.
 */

import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  Box,
  Button,
  Dialog,
  DialogContent,
  DialogTitle,
  Stack,
  TableCell,
  TextField,
  Typography,
} from '@mui/material'
import type { ComponentProps } from 'react'
import ClippedText from '@/components/detail/ClippedText'
import { isJsonObject } from '@/sections/component/ComponentFormDialog'
import { RECORD_SURFACE } from '@/config'
import Label from '@/components/label/Label'
import ServerPagedTable from '@/components/detail/ServerPagedTable'
import type { TableColumn } from '@/components/detail/PagedTableSection'
import { useQueryErrorToast } from '@/hooks/useQueryErrorToast'
import { useServerTablePage } from '@/hooks/useServerTablePage'
import { useToast } from '@/hooks/useToast'
import { useComponentUseList, usePreviewComponent } from '@/lib/api/hooks/useComponent'
import { toApiError } from '@/lib/api/errors'
import { serverErrorMessage } from '@/lib/api/formErrors'
import AgentSpecView from '@/components/agent-ui/AgentSpecView'
import { formatDateTime } from '@/utils/formatTime'
import type { AgentSpec, Component, ComponentUseResponse, ComponentUseStatus } from '@/types/component'

type LabelColor = NonNullable<ComponentProps<typeof Label>['color']>

/** Phoenix's span status, the whole vocabulary. */
const STATUS_COLORS: Record<ComponentUseStatus, LabelColor> = {
  OK: 'success',
  ERROR: 'error',
  UNSET: 'default',
}

const USE_WIDTHS = ['20%', '50%', '30%'] as const

/** The part of a JSON Schema an example is built from. */
interface JsonSchema {
  type?: string
  enum?: unknown[]
  minimum?: number
  items?: JsonSchema
  properties?: Record<string, JsonSchema>
  required?: string[]
}

interface ComponentUsesDialogProps {
  open: boolean
  component: Component | null
  onClose: () => void
}

export default function ComponentUsesDialog({ open, component, onClose }: ComponentUsesDialogProps) {
  const { t } = useTranslation('component')
  const { t: tCommon } = useTranslation('common')
  const toast = useToast()
  /** What the operator typed; null until they type, when the schema's example stands. */
  const [edited, setEdited] = useState<string | null>(null)
  const [preview, setPreview] = useState<AgentSpec | null>(null)

  const usesPage = useServerTablePage<ComponentUseResponse>()
  const componentId = open && component !== null ? component.id : null
  const usesQuery = useComponentUseList(componentId, usesPage.params)
  const uses = usesPage.resolve(usesQuery.data)
  const previewMutation = usePreviewComponent()
  const schema = (component?.props_schema ?? {}) as JsonSchema
  const props = edited ?? JSON.stringify(exampleProps(schema, t('preview.sample')), null, 2)
  const required = schema.required ?? []

  useQueryErrorToast(usesQuery, tCommon('messages.load_failed'))

  const handleClose = () => {
    usesPage.reset()
    setEdited(null)
    setPreview(null)
    onClose()
  }

  const handlePreview = async () => {
    if (component === null) return
    if (!isJsonObject(props)) {
      toast.error(t('validation.json_invalid'))
      return
    }
    try {
      const spec = await previewMutation.mutateAsync({
        id: component.id,
        data: { props: JSON.parse(props) as Record<string, unknown> },
      })
      // The wire types an element as a bare object; the server built each one
      // from the component's own type and validated props, so it is an element.
      const elements = spec.elements as unknown as AgentSpec['elements']
      setPreview({ root: spec.root, elements, state: {} })
    } catch (error) {
      toast.error(serverErrorMessage(toApiError(error).code, tCommon))
    }
  }

  const columns: TableColumn[] = [
    { key: 'status', width: USE_WIDTHS[0], label: t('uses.table.status') },
    { key: 'started_at', width: USE_WIDTHS[1], label: t('uses.table.started_at') },
    { key: 'duration', width: USE_WIDTHS[2], label: t('uses.table.duration'), align: 'right' },
  ]

  return (
    <Dialog open={open} onClose={handleClose} maxWidth={RECORD_SURFACE.DIALOG_MAX_WIDTH} fullWidth>
      <DialogTitle>{t('uses.title', { code: component?.code ?? '' })}</DialogTitle>
      <DialogContent>
        <Stack spacing={1.5} sx={{ mb: 3 }}>
          <Typography variant="subtitle2">{t('preview.title')}</Typography>
          <TextField
            multiline
            minRows={3}
            label={t('preview.props')}
            value={props}
            onChange={(event) => setEdited(event.target.value)}
            helperText={required.length > 0 ? t('preview.required', { fields: required.join(', ') }) : undefined}
            slotProps={{ htmlInput: { style: { fontFamily: 'monospace' } } }}
          />
          <Box>
            <Button
              variant="outlined"
              onClick={() => void handlePreview()}
              disabled={previewMutation.isPending}
            >
              {t('actions.preview')}
            </Button>
          </Box>
          {preview !== null && (
            // The chat's own surface - white, not the neutral the tile and the
            // table header are drawn on - so the preview is what a reader sees.
            <Box sx={{ p: 2, borderRadius: 1.5, border: 1, borderColor: 'divider', borderStyle: 'dashed' }}>
              <AgentSpecView spec={preview} settled />
            </Box>
          )}
        </Stack>

        <Typography variant="subtitle2" sx={{ mb: 1 }}>
          {t('uses.subtitle')}
        </Typography>
        <ServerPagedTable
          columns={columns}
          rows={uses.rows}
          rowKey={(use) => use.id}
          pagination={uses.pagination}
          empty={t('uses.empty')}
          loading={usesQuery.isFetching}
          renderCells={(use) => (
            <>
              <TableCell>
                <Label color={STATUS_COLORS[use.status]}>{t(`uses.status.${use.status}`)}</Label>
              </TableCell>
              <TableCell>
                <ClippedText text={formatDateTime(use.started_at)} />
              </TableCell>
              <TableCell align="right">
                <ClippedText text={`${use.duration_ms}ms`} />
              </TableCell>
            </>
          )}
        />
      </DialogContent>
    </Dialog>
  )
}

/** Every prop the schema declares, each with a value it accepts - optional ones too, so they show. */
function exampleProps(schema: JsonSchema, sample: string): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(schema.properties ?? {}).map(([name, prop]) => [name, exampleOf(prop, sample)]),
  )
}

/** One value a property schema accepts: its first choice, its floor, or the sample word. */
function exampleOf(schema: JsonSchema | undefined, sample: string): unknown {
  if (schema?.enum !== undefined && schema.enum.length > 0) return schema.enum[0]
  switch (schema?.type) {
    case 'integer':
    case 'number':
      return schema.minimum ?? 0
    case 'boolean':
      return false
    case 'array':
      return [exampleOf(schema.items, sample)]
    case 'object':
      return exampleProps(schema, sample)
    default:
      return sample
  }
}
