/**
 * A random RFC 4122 version-4 UUID.
 *
 * `crypto.randomUUID` exists only in a secure context (HTTPS or localhost).
 * QA is served over plain http on its host's IP, where it is undefined: measured
 * 2026-10-06, the dashboard died on `crypto.randomUUID is not a function` the
 * moment a login landed on it. `crypto.getRandomValues` is available in every
 * context, so the id is built from it - one path, the same shape everywhere.
 */

const UUID_BYTES = 16

export function randomId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(UUID_BYTES))
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}
