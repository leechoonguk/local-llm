/**
 * The conversation ids this tab made for new conversations ("새 대화", the
 * screen entered with none), kept while the tab lives.
 *
 * An id nobody has asked in yet is no row on the server, so a link to one is
 * looked up and, unknown, drawn as not found. Its own tab's id is not a link:
 * it is a new conversation, empty until its first question - and still so
 * after a reload (measured: a new chat reloaded before anything was sent
 * opened as "대화를 찾을 수 없습니다" with the composer disabled). Kept in this
 * tab's sessionStorage, as the drafts are; storage that throws leaves them in
 * this module's memory alone. An id is forgotten once a question is sent
 * under it: from then on it is the server's, found like any other link.
 */

const STORAGE_KEY = 'chat-minted'

/** The ids while storage is out of reach - this module's copy. */
let fallback: string[] = []

function readAll(): string[] {
  try {
    const stored = window.sessionStorage.getItem(STORAGE_KEY)
    if (stored === null) return fallback
    const parsed: unknown = JSON.parse(stored)
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : fallback
  } catch {
    return fallback
  }
}

/** Whether this tab made the id for a new conversation. */
export function isMinted(conversationId: string): boolean {
  return readAll().includes(conversationId)
}

/** Remembers an id this tab made (`made`), or forgets it once it was asked in. */
export function writeMinted(conversationId: string, made = true): void {
  const kept = readAll().filter((id) => id !== conversationId)
  const next = made ? [...kept, conversationId] : kept
  fallback = next
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(next))
  } catch {
    // Storage refused: the module's copy holds them for this tab.
  }
}
