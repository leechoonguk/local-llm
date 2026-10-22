/**
 * What a bound table's row opens, and how the table's whole is taken away.
 *
 * Records are a page's to know, not a primitive's: a bound table names the
 * entity its rows are (`query.record`), and the screen that draws the answer
 * says what opening such a row does - a record dialog over the conversation.
 * The default - the component preview - opens no row.
 *
 * The export is the same: the request a page is one page of belongs to a chat
 * route (`POST /<domain>/chat/exports`), so the chat screen hands the table the
 * one that reads it again, and a screen with no chat behind it - the preview -
 * offers no download.
 */

import { createContext } from 'react'
import type { AgentChatBoundQuery, AgentChatExportRequest } from '@/types/agent'

/** What opening a row does, or null when the row is no record the screen opens. */
export type RecordAt = (query: AgentChatBoundQuery, row: Record<string, unknown>) => (() => void) | null

export const RecordScreensContext = createContext<RecordAt>(() => null)

/** The file a table's whole becomes, with the name the server gave it. */
export interface ExportedFile {
  file: Blob
  name: string | null
}

/** Reads a table's whole again as a workbook; null where no route serves one. */
export interface ResultExport {
  run: (request: AgentChatExportRequest) => Promise<ExportedFile>
  pending: boolean
}

export const ResultExportContext = createContext<ResultExport | null>(null)
