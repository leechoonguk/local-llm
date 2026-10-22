/**
 * A dialog addressed by the URL: `?<param>=<id>` opens it, its close drops the
 * parameter.
 *
 * A dialog opened from component state cannot be linked to, reloaded or left
 * by back; one the URL names can - the same reason `BatchList` opens its run
 * log from `?runs=`. The record behind it comes from its own read, because the
 * row the link names may sit on a page the grid is not showing.
 */

import { useCallback } from 'react'
import { useSearchParams } from 'react-router-dom'

export function useUrlDialog(param: string) {
  const [searchParams, setSearchParams] = useSearchParams()
  const value = searchParams.get(param)
  const open = useCallback(
    (id: string) =>
      setSearchParams((previous) => {
        const next = new URLSearchParams(previous)
        next.set(param, id)
        return next
      }),
    [param, setSearchParams],
  )
  const close = useCallback(
    () =>
      setSearchParams((previous) => {
        const next = new URLSearchParams(previous)
        next.delete(param)
        return next
      }),
    [param, setSearchParams],
  )
  return { value, open, close }
}
