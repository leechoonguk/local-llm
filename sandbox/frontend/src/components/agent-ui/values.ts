/**
 * How the primitives read the values the model and the tools hand them.
 *
 * One place, because a table cell, a metric and a badge print the same kinds of
 * value - a number, a missing binding, a registry date - and three spellings of
 * "nothing" on one screen read as three different facts.
 */

import { useTranslation } from 'react-i18next'
import { formatDateTime, formatPortalDate } from '@/utils/formatTime'

/** The badge and alert tones a primitive may name — the seed's `TONES`. */
export type Tone = 'default' | 'info' | 'success' | 'warning' | 'error'

/** Numbers read with the separators a Korean reader expects. */
const NUMBER_FORMAT = new Intl.NumberFormat('ko-KR')

/**
 * A number on a chart's value axis, short enough for its tick: `9만`, `1.2억` in
 * Korean, `90K`, `1.2M` in English. On a ranking in the tens of thousands:
 * the axis's 45px printed `20,0…` and `100,…` at every width, so no tick said
 * a number. The tooltip and the chart's text alternative keep the full figure.
 */
const COMPACT_FORMATS = {
  ko: new Intl.NumberFormat('ko-KR', { notation: 'compact', maximumFractionDigits: 1 }),
  en: new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }),
} as const

/** What a value the binding has not delivered prints as. */
const MISSING_VALUE = '—'

export function isMissing(value: unknown): boolean {
  return value === null || value === undefined || value === ''
}

/** A value as text: numbers with separators, words as they are, nothing as a dash. */
export function shown(value: unknown): string {
  if (isMissing(value)) return MISSING_VALUE
  if (typeof value === 'number') return NUMBER_FORMAT.format(value)
  return typeof value === 'object' ? JSON.stringify(value) : String(value)
}

/**
 * A field's value as a reader wants it, by the field's own name: a `*_date` is a
 * registry's eight digits, a `*_at` a timestamp this database wrote - the same
 * two spellings the list screens use.
 */
export function fieldText(key: string, value: unknown): string {
  if (typeof value === 'string' && key.endsWith('_date')) return formatPortalDate(value)
  if (typeof value === 'string' && key.endsWith('_at')) return formatDateTime(value)
  return shown(value)
}

/**
 * A URL the model wrote, kept only when it goes somewhere safe: a path of this
 * app (`/…`, not the protocol-relative `//host`) or an `http(s)` page. A
 * `javascript:` or `data:` href runs or embeds what the model was talked into
 * writing, in the reader's session - so it is dropped, and the element falls
 * back to its text.
 */
export function safeUrl(value: string | undefined): string | null {
  const url = present(value)?.trim() ?? null
  if (url === null) return null
  if (url.startsWith('/') && !url.startsWith('//')) return url
  return /^https?:\/\//i.test(url) ? url : null
}

/**
 * A chart's value axis formatter: compact in the reader's language on a tick
 * (`COMPACT_FORMATS`), the whole figure with separators in the tooltip.
 */
export function useValueAxisText(): (value: number | null, context: { location: string }) => string {
  const { i18n } = useTranslation()
  const compact = i18n.language === 'en' ? COMPACT_FORMATS.en : COMPACT_FORMATS.ko
  return (value, context) => (value === null ? '' : context.location === 'tick' ? compact.format(value) : shown(value))
}

/** A text prop that says something, or null — the model writes `""` for "none". */
export function present(value: string | undefined): string | null {
  return value === undefined || value.trim() === '' ? null : value
}

/**
 * A chart axis value as a reader wants it: a month `YYYYMM` as `YYYY-MM`, a
 * registry day as a date, a missing key as a dash, anything else as it came.
 *
 * A closed vocabulary's code reaches the chart already worded: the server's
 * glossary labels the values it groups by (`VALUE_LABELS`), so this side does
 * not keep a second copy of the words.
 */
export function useAxisText(): (value: unknown) => string {
  return (value) => {
    if (isMissing(value)) return MISSING_VALUE
    const text = String(value)
    const month = /^(\d{4})(\d{2})$/.exec(text)
    if (month !== null) return `${month[1]}-${month[2]}`
    if (/^\d{8}$/.test(text)) return formatPortalDate(text)
    return text
  }
}

/**
 * A field's value as a reader wants it, the vocabulary included: a `*_date` and
 * a `*_at` by the field's name (`fieldText`), and a string by what it says
 * (`useAxisText`) - so a table cell, a KeyValue pair and a list item print
 * a month as `2026-09` where the row holds `202609`.
 */
export function useFieldText(): (key: string, value: unknown) => string {
  const axis = useAxisText()
  return (key, value) => {
    if (typeof value === 'string' && !key.endsWith('_date') && !key.endsWith('_at')) return axis(value)
    return fieldText(key, value)
  }
}
