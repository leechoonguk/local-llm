/**
 * Route component for the food chat.
 */

import { useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import PageHeader from '@/components/page-header/PageHeader'
import FoodChatConversation from '@/sections/food/FoodChatConversation'
import FoodChatConversationsProvider from '@/sections/food/FoodChatConversationsProvider'
import { serverErrorMessage } from '@/lib/api/formErrors'
import { PATHS } from '@/routes/paths'

export default function FoodChatPage() {
  const { t } = useTranslation('food')
  const { t: tNav } = useTranslation('nav')
  const { t: tCommon } = useTranslation('common')
  const failureSentence = useCallback((code: string) => serverErrorMessage(code, tCommon), [tCommon])

  return (
    <FoodChatConversationsProvider failureSentence={failureSentence}>
      <PageHeader
        heading={t('chat.title')}
        description={t('chat.description')}
        links={[
          { label: tNav('dashboard'), href: PATHS.dashboard },
          { label: tNav('group.food') },
          { label: t('chat.title') },
        ]}
      />
      <FoodChatConversation />
    </FoodChatConversationsProvider>
  )
}
