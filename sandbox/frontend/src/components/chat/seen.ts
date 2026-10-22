/**
 * When each conversation was last seen settled - the baseline the "answer
 * ended" dot is drawn against.
 *
 * Kept in this browser's localStorage, keyed by conversation id and holding
 * the `settled_at` the reader last saw open on the chat screen: a server
 * column would make a read request write, and a dot is this device's
 * reading of the history, not a fact of the conversation.
 */

const STORAGE_KEY = 'chat-seen'

export type Seen = Record<string, string>

/** The stored baselines, or none - a stored value of another shape is ignored. */
export function readSeen(): Seen {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY)
    if (stored === null) return {}
    const parsed: unknown = JSON.parse(stored)
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {}
    return Object.fromEntries(
      Object.entries(parsed as Record<string, unknown>).filter(
        (entry): entry is [string, string] => typeof entry[1] === 'string',
      ),
    )
  } catch {
    return {}
  }
}

export function writeSeen(seen: Seen): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(seen))
  } catch {
    /* storage unavailable — the baseline holds for this session only */
  }
}
