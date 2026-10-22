/**
 * The other editions under this title's author string - candidates, not one person.
 *
 * The catalogue writes the author as a string and keys it to no authority
 * record, so a shared string is a shared spelling and nothing more.
 *
 * A tab is a pure presenter: it takes the rows it was handed and queries nothing.
 */

import { TableCell } from '@mui/material'
import { useTranslation } from 'react-i18next'
import ClippedText from '@/components/detail/ClippedText'
import PagedTableSection from '@/components/detail/PagedTableSection'
import type { TableColumn } from '@/components/detail/PagedTableSection'
import type { ActionIcon } from '@/components/iconify/icons'
import type { TablePaging } from '@/hooks/useTablePage'
import type { LibraryTitle } from '@/types/library'

export default function LibraryTitleRelatedTab({
  icon,
  title,
  paging,
}: {
  icon: ActionIcon
  title: string
  /** The page is the dialog's state: switching tabs unmounts this body. */
  paging: TablePaging<LibraryTitle>
}) {
  const { t } = useTranslation('library')

  const columns: TableColumn[] = [
    { key: 'isbn', label: t('title.table.isbn'), width: '24%' },
    { key: 'title', label: t('title.table.title'), width: '40%' },
    { key: 'publisher', label: t('title.table.publisher'), width: '24%' },
    { key: 'published_year', label: t('title.field.published_year'), width: '12%' },
  ]

  return (
    <PagedTableSection
      icon={icon}
      title={title}
      columns={columns}
      paging={paging}
      rowKey={(row) => row.id}
      renderCells={(row) => (
        <>
          <TableCell>
            <ClippedText text={row.isbn} />
          </TableCell>
          <TableCell>
            <ClippedText text={row.title ?? '—'} />
          </TableCell>
          <TableCell>
            <ClippedText text={row.publisher ?? '—'} />
          </TableCell>
          <TableCell>
            <ClippedText text={row.published_year ?? '—'} />
          </TableCell>
        </>
      )}
    />
  )
}
