/**
 * Route component for the agent domain — the agents' written rules.
 */

import { useTranslation } from 'react-i18next'
import AgentList from '@/sections/agent/AgentList'
import PageHeader from '@/components/page-header/PageHeader'
import { PATHS } from '@/routes/paths'

export default function AgentPage() {
  const { t } = useTranslation('agent')
  const { t: tNav } = useTranslation('nav')

  return (
    <>
      <PageHeader
        heading={t('title')}
        description={t('description')}
        links={[{ label: tNav('dashboard'), href: PATHS.dashboard }, { label: t('title') }]}
      />
      <AgentList />
    </>
  )
}
