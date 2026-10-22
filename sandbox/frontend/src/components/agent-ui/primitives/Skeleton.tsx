/**
 * Skeleton — a placeholder block the size of what is still to come; never wider
 * than the answer, whatever CSS length the model wrote (measured: `600px` ran
 * 370px past a phone's answer).
 */

import { Skeleton as MuiSkeleton } from '@mui/material'
import type { ComponentRenderProps } from '@json-render/react'

const DEFAULT_HEIGHT = 24

export interface SkeletonProps {
  width?: string
  height?: string
  rounded?: boolean
}

export default function Skeleton({ element }: ComponentRenderProps<SkeletonProps>) {
  const { width, height, rounded } = element.props
  return (
    <MuiSkeleton
      variant={rounded === true ? 'rounded' : 'rectangular'}
      width={width ?? '100%'}
      height={height ?? DEFAULT_HEIGHT}
      sx={{ maxWidth: '100%' }}
    />
  )
}
