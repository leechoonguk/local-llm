/**
 * Collapsible — a titled section whose children fold away.
 *
 * The part of an answer most readers skip (the full row list under a
 * summary) is folded by default; `defaultOpen` shows it at once.
 */

import { useState } from 'react'
import { Box, ButtonBase, Collapse, Stack, Typography } from '@mui/material'
import type { ComponentRenderProps } from '@json-render/react'
import Iconify from '@/components/iconify/Iconify'

export interface CollapsibleProps {
  title: string
  defaultOpen?: boolean
}

export default function Collapsible({ element, children }: ComponentRenderProps<CollapsibleProps>) {
  const [open, setOpen] = useState(element.props.defaultOpen ?? false)
  return (
    <Box>
      <ButtonBase onClick={() => setOpen((was) => !was)} sx={{ width: '100%', justifyContent: 'flex-start' }}>
        <Stack direction="row" alignItems="center" spacing={1} sx={{ py: 1 }}>
          <Iconify name={open ? 'collapse' : 'expand'} />
          <Typography variant="subtitle2" component="span" sx={{ textAlign: 'left', overflowWrap: 'anywhere' }}>
            {element.props.title}
          </Typography>
        </Stack>
      </ButtonBase>
      <Collapse in={open} unmountOnExit>
        <Stack spacing={2} sx={{ pt: 1 }}>
          {children}
        </Stack>
      </Collapse>
    </Box>
  )
}
