/**
 * Route component for the catalogued title list.
 */

import { useTranslation } from 'react-i18next'
import PageHeader from '@/components/page-header/PageHeader'
import LibraryTitleDerivedList from '@/sections/library/LibraryTitleDerivedList'
import { PATHS } from '@/routes/paths'

export default function LibraryTitlePage() {
  const { t } = useTranslation('library')
  const { t: tNav } = useTranslation('nav')

  return (
    <>
      <PageHeader
        heading={t('title.title')}
        description={t('title.description')}
        links={[
          { label: tNav('dashboard'), href: PATHS.dashboard },
          { label: tNav('group.library') },
          { label: t('title.title') },
        ]}
      />
      <LibraryTitleDerivedList />
    </>
  )
}
