/**
 * Library domain types — mirror of `backend/app/schemas/library/title.py` and
 * `holding.py`.
 *
 * Read side only. The `library_*` tables the API serves are derived: the derive
 * job rebuilds them whole off the ledgers every night, so there is no create or
 * update request type here - a row typed on this side would be gone by morning,
 * and the router has no verb to accept it (rule://backend-domain).
 */

import type { AuditedResource, LibraryTitleFilterParams, PageParams } from '@/types/api'

/** One catalogued edition with what the union holds of it and its newest loan month. */
export interface LibraryTitle extends AuditedResource {
  isbn: string
  title: string | null
  author: string | null
  publisher: string | null
  published_year: string | null
  subject_code: string | null
  language_code: string | null
  branch_count: number
  copy_count: number
  available_count: number
  latest_period: string | null
  latest_loan_count: number | null
  latest_reservation_count: number | null
}

/**
 * The title with the other editions under the same author string - candidates,
 * never a claim about one person.
 */
export interface LibraryTitleDetail extends LibraryTitle {
  same_author: LibraryTitle[]
}

/**
 * One branch's copies of one edition - the agent API's holding row
 * (the holding entity). No screen lists it yet; the chat's tables bind it.
 */
export interface LibraryHolding extends AuditedResource {
  isbn: string
  branch_code: string
  branch_name: string | null
  call_number: string | null
  title: string | null
  copy_count: number
  available_count: number
}

/**
 * One edition's lending state - the agent API's title detail: the row, every
 * branch holding it (lendable first), and the two counts no single row holds.
 * No screen reads it; the chat's tool does.
 */
export interface LibraryTitleAvailability extends LibraryTitle {
  available_branch_count: number
  unavailable_count: number
  holdings: LibraryHolding[]
}

export type LibraryTitleListParams = PageParams & LibraryTitleFilterParams

/** The subject and language selects' options: the table's own distinct values. */
export interface LibraryTitleFacets {
  subject_code: string[]
  language_code: string[]
}
