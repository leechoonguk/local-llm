/**
 * Accordion — titled sections a reader opens one at a time.
 *
 * For text that is long and optional - a standard's clauses, a label's
 * cautions - the titles read as a list and a section opens on its own line.
 * `multiple` lets several stay open.
 */

import { Accordion as MuiAccordion, AccordionDetails, AccordionSummary, Typography } from '@mui/material'
import type { ComponentRenderProps } from '@json-render/react'
import Iconify from '@/components/iconify/Iconify'

export interface AccordionItem {
  title: string
  content: string
}

export interface AccordionProps {
  items: AccordionItem[]
  type?: 'single' | 'multiple'
}

export default function Accordion({ element }: ComponentRenderProps<AccordionProps>) {
  return (
    <div>
      {element.props.items.map((item, index) => (
        <MuiAccordion key={`${item.title}-${index}`} disableGutters>
          <AccordionSummary expandIcon={<Iconify name="expand" />}>
            <Typography variant="subtitle2" component="span" sx={{ overflowWrap: 'anywhere' }}>
              {item.title}
            </Typography>
          </AccordionSummary>
          <AccordionDetails>
            <Typography variant="body2" sx={{ whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}>
              {item.content}
            </Typography>
          </AccordionDetails>
        </MuiAccordion>
      ))}
    </div>
  )
}
