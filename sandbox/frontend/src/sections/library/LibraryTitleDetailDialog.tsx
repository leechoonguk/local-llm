/**
 * One catalogued edition, read and never edited - the 업소 dialog's shape.
 *
 * The dialog owns the query and the paging; the tabs are pure presenters.
 * Two tabs: the record (the columns the grid does not carry) and the other
 * editions under the same author string. The author list claims no person -
 * the catalogue writes the string, nothing keys it to an authority record - so
 * the record tab carries that sentence rather than leaving the table to imply
 * otherwise.
 */

import { useState } from 'react'
import {
  Box,
  CircularProgress,
  Dialog,
  DialogContent,
  Grid,
  IconButton,
  Stack,
  Tab,
  Tabs,
  Typography,
} from '@mui/material'
import { useTranslation } from 'react-i18next'
import DetailField from '@/components/detail/DetailField'
import DetailSection from '@/components/detail/DetailSection'
import Iconify from '@/components/iconify/Iconify'
import type { ActionIcon } from '@/components/iconify/icons'
import Label from '@/components/label/Label'
import { RECORD_SURFACE } from '@/config'
import { useQueryErrorToast } from '@/hooks/useQueryErrorToast'
import { useTablePage } from '@/hooks/useTablePage'
import { useLibraryTitle } from '@/lib/api/hooks/useLibrary'
import LibraryTitleRelatedTab from '@/sections/library/detail/LibraryTitleRelatedTab'
import { formatDateTime } from '@/utils/formatTime'
import type { LibraryTitle } from '@/types/library'

type DetailTab = 'record' | 'same_author'

const TAB_ICONS: Record<DetailTab, ActionIcon> = {
  record: 'info',
  same_author: 'layers',
}

const TAB_ORDER: DetailTab[] = ['record', 'same_author']

/** The dialog body's floor lives with the other record-surface metrics. */
const BODY_MIN_HEIGHT = RECORD_SURFACE.BODY_MIN_HEIGHT

/**
 * Stable identity: paging memoises on the row array, and `[]` written inline
 * would be a new array on every render while the title is still loading.
 */
const EMPTY_RELATED: LibraryTitle[] = []

/** The columns the grid does not carry, in the order the record tab lists them. */
const RECORD_FIELDS = [
  'publisher',
  'published_year',
  'language_code',
  'branch_count',
  'available_count',
  'latest_reservation_count',
] as const

interface LibraryTitleDetailDialogProps {
  open: boolean
  onClose: () => void
  titleId: string | null
}

export default function LibraryTitleDetailDialog({
  open,
  onClose,
  titleId,
}: LibraryTitleDetailDialogProps) {
  const { t } = useTranslation('library')
  const { t: tCommon } = useTranslation('common')
  const [tab, setTab] = useState<DetailTab>('record')
  const query = useLibraryTitle(open ? titleId : null)
  const title = query.data

  const authorPaging = useTablePage(title?.same_author ?? EMPTY_RELATED)

  useQueryErrorToast(query, tCommon('messages.load_failed'))

  /** Reset once the close transition has finished, so the body does not snap while fading out. */
  const resetBody = () => {
    setTab('record')
    authorPaging.reset()
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      maxWidth={RECORD_SURFACE.DIALOG_MAX_WIDTH}
      fullWidth
      slotProps={{ transition: { onExited: resetBody } }}
    >
      <Stack direction="row" alignItems="flex-start" sx={{ p: 3, pb: 2 }}>
        <Stack spacing={1} sx={{ flexGrow: 1 }}>
          <Box>
            <Typography variant="h6">{title?.title ?? t('title.record_title')}</Typography>
            <Typography variant="caption" color="text.secondary">
              {title?.isbn ?? ''}
            </Typography>
          </Box>

          {title !== undefined && (
            <>
              <Stack direction="row" spacing={1}>
                <Label variant="soft" color={title.branch_count > 0 ? 'success' : 'default'}>
                  {t('title.held', { copies: String(title.copy_count) })}
                </Label>
                {title.subject_code !== null && (
                  <Label variant="soft" color="info">
                    {title.subject_code}
                  </Label>
                )}
              </Stack>

              <Typography variant="caption" color="text.secondary">
                {t('title.detail_audit', { derived: formatDateTime(title.updated_at) })}
              </Typography>
            </>
          )}
        </Stack>

        <IconButton onClick={onClose} size="small">
          <Iconify name="close" />
        </IconButton>
      </Stack>

      <Tabs
        value={tab}
        onChange={(_event, value: DetailTab) => setTab(value)}
        sx={{ px: 3, borderBottom: 1, borderColor: 'divider' }}
      >
        {TAB_ORDER.map((name) => (
          <Tab
            key={name}
            value={name}
            label={t(`title.tabs.${name}`)}
            icon={<Iconify name={TAB_ICONS[name]} />}
          />
        ))}
      </Tabs>

      <DialogContent sx={{ minHeight: BODY_MIN_HEIGHT, bgcolor: 'background.neutral', p: 3 }}>
        <Stack spacing={RECORD_SURFACE.SECTION_GAP}>
          {query.isLoading && (
            <Stack alignItems="center" sx={{ py: 6 }}>
              <CircularProgress />
            </Stack>
          )}

          {title !== undefined && tab === 'record' && (
            <DetailSection name="info" title={t('title.tabs.record')}>
              <Grid container spacing={2}>
                {RECORD_FIELDS.map((field) => (
                  <Grid key={field} size={{ xs: 12, sm: 6 }}>
                    <DetailField label={t(`title.field.${field}`)}>
                      {title[field] === null ? null : String(title[field])}
                    </DetailField>
                  </Grid>
                ))}
              </Grid>
              <Typography variant="caption" color="text.secondary" sx={{ mt: 2, display: 'block' }}>
                {t('title.relation_caveat')}
              </Typography>
            </DetailSection>
          )}
          {title !== undefined && tab === 'same_author' && (
            <LibraryTitleRelatedTab
              icon="layers"
              title={t('title.tabs.same_author')}
              paging={authorPaging}
            />
          )}
        </Stack>
      </DialogContent>
    </Dialog>
  )
}
