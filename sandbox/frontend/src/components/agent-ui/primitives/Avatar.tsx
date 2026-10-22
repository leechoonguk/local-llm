/** Avatar — a name as its initials in a circle, or the picture when one is given. */

import { Avatar as MuiAvatar, Stack, Typography } from '@mui/material'
import type { ComponentRenderProps } from '@json-render/react'
import { safeUrl } from '@/components/agent-ui/values'

/** The circle's diameter per size, in pixels. */
const SIZES = { sm: 32, md: 40, lg: 56 } as const

/** How many characters of a name the circle shows. */
const INITIALS = 2

export interface AvatarProps {
  src?: string
  name: string
  size?: 'sm' | 'md' | 'lg'
}

export default function Avatar({ element }: ComponentRenderProps<AvatarProps>) {
  const { name, size } = element.props
  const side = SIZES[size ?? 'md']
  return (
    <Stack direction="row" alignItems="center" spacing={1.5}>
      <MuiAvatar src={safeUrl(element.props.src) ?? undefined} alt={name} sx={{ width: side, height: side }}>
        {name.trim().slice(0, INITIALS)}
      </MuiAvatar>
      <Typography variant="body2" sx={{ minWidth: 0, overflowWrap: 'anywhere' }}>
        {name}
      </Typography>
    </Stack>
  )
}
