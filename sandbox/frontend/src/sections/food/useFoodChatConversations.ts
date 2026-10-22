/**
 * The conversations accessor.
 *
 * The throw is the contract: a component rendered outside the provider would
 * otherwise read `null` and quietly behave as if there were no conversation.
 */

import { useContext } from 'react'
import { FoodChatConversationsContext } from '@/sections/food/FoodChatConversationsProvider'
import type { FoodChatConversationsValue } from '@/sections/food/FoodChatConversationsProvider'

export function useFoodChatConversations(): FoodChatConversationsValue {
  const context = useContext(FoodChatConversationsContext)
  if (context === null) {
    throw new Error('useFoodChatConversations must be used inside FoodChatConversationsProvider')
  }
  return context
}
