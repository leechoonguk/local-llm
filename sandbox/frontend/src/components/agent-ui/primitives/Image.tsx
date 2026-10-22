/**
 * Image — a picture by URL, or a labelled placeholder when there is none.
 *
 * The catalogued data carries no pictures, so the placeholder is the usual face:
 * a neutral box the size asked for, saying what it would show. A source that
 * is no page or path of this app (`data:`, `javascript:`) gets the same box.
 */

import { Box, Typography } from '@mui/material'
import type { ComponentRenderProps } from '@json-render/react'
import { safeUrl } from '@/components/agent-ui/values'

const DEFAULT_HEIGHT = 160

export interface ImageProps {
  src?: string
  alt: string
  width?: number
  height?: number
}

export default function Image({ element }: ComponentRenderProps<ImageProps>) {
  const { alt, width, height } = element.props
  const src = safeUrl(element.props.src)
  if (src !== null) {
    return (
      <Box
        component="img"
        src={src}
        alt={alt}
        sx={{ width: width ?? '100%', height: height ?? 'auto', maxWidth: '100%', borderRadius: 1.5 }}
      />
    )
  }
  return (
    <Box
      sx={{
        width: width ?? '100%',
        height: height ?? DEFAULT_HEIGHT,
        maxWidth: '100%',
        borderRadius: 1.5,
        bgcolor: 'background.neutral',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Typography variant="caption" sx={{ color: 'text.secondary' }}>
        {alt}
      </Typography>
    </Box>
  )
}
