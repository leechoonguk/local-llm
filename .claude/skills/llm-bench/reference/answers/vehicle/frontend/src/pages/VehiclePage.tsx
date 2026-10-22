/**
 * Route component for the vehicle domain.
 */

import { useTranslation } from 'react-i18next'
import VehicleList from '@/sections/vehicle/VehicleList'
import PageHeader from '@/components/page-header/PageHeader'
import { PATHS } from '@/routes/paths'

export default function VehiclePage() {
  const { t } = useTranslation('vehicle')
  const { t: tNav } = useTranslation('nav')

  return (
    <>
      <PageHeader
        heading={t('title')}
        description={t('description')}
        links={[{ label: tNav('dashboard'), href: PATHS.dashboard }, { label: t('title') }]}
      />
      <VehicleList />
    </>
  )
}
