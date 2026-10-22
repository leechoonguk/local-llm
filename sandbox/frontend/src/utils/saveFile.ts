/**
 * Handing a file to the browser as a download.
 *
 * Two files the reader asks for leave the same way - a report's PDF, made in
 * the page, and a table's whole result as a workbook the server makes: an
 * object URL, a link clicked once, the URL released.
 */

export function saveFile(file: Blob, name: string): void {
  const url = URL.createObjectURL(file)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  URL.revokeObjectURL(url)
}
