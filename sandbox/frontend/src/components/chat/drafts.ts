/**
 * What the reader was typing in each conversation, kept while the tab lives.
 *
 * A draft is the conversation's, not the screen's: measured before, a
 * question half-typed in one conversation was still in the box after
 * opening another, and sent there. Kept in this tab's sessionStorage, keyed
 * by conversation id, so leaving the screen or reloading the tab gives it
 * back; another tab, or tomorrow, starts empty. Storage that throws (a
 * private window, blocked site data) leaves the drafts in this module's
 * memory alone.
 */

const STORAGE_KEY = 'chat-drafts'

type Drafts = Record<string, string>

/** The drafts while storage is out of reach - this module's copy. */
let fallback: Drafts = {}

function readAll(): Drafts {
  try {
    const stored = window.sessionStorage.getItem(STORAGE_KEY)
    if (stored === null) return fallback
    const parsed: unknown = JSON.parse(stored)
    return typeof parsed === 'object' && parsed !== null ? (parsed as Drafts) : fallback
  } catch {
    return fallback
  }
}

/** The words left in a conversation's box, or none. */
export function readDraft(conversationId: string): string {
  const draft = readAll()[conversationId]
  return typeof draft === 'string' ? draft : ''
}

/** Keeps a conversation's words; an empty box keeps nothing. */
export function writeDraft(conversationId: string, text: string): void {
  const next = { ...readAll() }
  if (text === '') delete next[conversationId]
  else next[conversationId] = text
  fallback = next
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(next))
  } catch {
    // Storage refused: the module's copy holds them for this tab.
  }
}
