/**
 * Route component for the component domain.
 */

import { useTranslation } from 'react-i18next'
import ComponentList from '@/sections/component/ComponentList'
import PageHeader from '@/components/page-header/PageHeader'
import { PATHS } from '@/routes/paths'

export default function ComponentPage() {
  const { t } = useTranslation('component')
  const { t: tNav } = useTranslation('nav')

  return (
    <>
      <PageHeader
        heading={t('title')}
        description={t('description')}
        links={[{ label: tNav('dashboard'), href: PATHS.dashboard }, { label: t('title') }]}
      />
      <ComponentList />
    </>
  )
}
