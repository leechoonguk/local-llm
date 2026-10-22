/**
 * Route component for the library chat.
 *
 * The header is the heading and the trail; the description says again what
 * the empty conversation's hint says, so it is left out.
 */

import { useTranslation } from 'react-i18next'
import PageHeader from '@/components/page-header/PageHeader'
import LibraryChatConversation from '@/sections/library/LibraryChatConversation'
import { PATHS } from '@/routes/paths'

export default function LibraryChatPage() {
  const { t } = useTranslation('chat')
  const { t: tNav } = useTranslation('nav')

  return (
    <>
      <PageHeader
        heading={t('title')}
        links={[
          { label: tNav('dashboard'), href: PATHS.dashboard },
          { label: tNav('group.library') },
          { label: t('title') },
        ]}
      />
      <LibraryChatConversation />
    </>
  )
}
