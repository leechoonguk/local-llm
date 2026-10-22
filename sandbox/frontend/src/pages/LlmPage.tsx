/**
 * Route component for the llm domain.
 */

import { useTranslation } from 'react-i18next'
import LlmList from '@/sections/llm/LlmList'
import PageHeader from '@/components/page-header/PageHeader'
import { PATHS } from '@/routes/paths'

export default function LlmPage() {
  const { t } = useTranslation('llm')
  const { t: tNav } = useTranslation('nav')

  return (
    <>
      <PageHeader
        heading={t('title')}
        description={t('description')}
        links={[{ label: tNav('dashboard'), href: PATHS.dashboard }, { label: t('title') }]}
      />
      <LlmList />
    </>
  )
}
