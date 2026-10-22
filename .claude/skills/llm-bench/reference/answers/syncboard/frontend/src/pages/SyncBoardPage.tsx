/**
 * Route component for the ledger sync board — a read-only view of the batch
 * domain, so its strings live in the `batch` namespace.
 */

import { useTranslation } from 'react-i18next'
import BatchSyncBoard from '@/sections/batch/BatchSyncBoard'
import PageHeader from '@/components/page-header/PageHeader'
import { PATHS } from '@/routes/paths'

export default function SyncBoardPage() {
  const { t } = useTranslation('batch')
  const { t: tNav } = useTranslation('nav')

  return (
    <>
      <PageHeader
        heading={t('syncboard.title')}
        description={t('syncboard.description')}
        links={[{ label: tNav('dashboard'), href: PATHS.dashboard }, { label: t('syncboard.title') }]}
      />
      <BatchSyncBoard />
    </>
  )
}
