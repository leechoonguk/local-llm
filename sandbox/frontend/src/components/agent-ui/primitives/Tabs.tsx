/**
 * Tabs — one child per tab, the reader picks which is shown.
 *
 * A long answer with three views (a table, a chart, the facts) was three
 * screens to scroll; tabs keep them at one height. The children are the
 * tabs' contents in order: the first child under the first tab. A tab with
 * no child draws nothing under it.
 *
 * **Every tab is in view.** The theme's strip scrolls sideways with no arrows,
 * so a phone saw the tabs that fit and nothing said there were more: measured,
 * six tabs in a 300px answer showed three and a half, and at 1440 the last one
 * stood 64px past a 738px answer. The strip wraps instead - a line of tabs, then
 * the next - and the chosen tab is underlined in place, since MUI's sliding
 * indicator cannot follow a tab onto a second line.
 */

import { Children, useState } from 'react'
import { Box, Tab, Tabs as MuiTabs } from '@mui/material'
import type { ComponentRenderProps } from '@json-render/react'

/** The strip: tabs wrap onto lines, the chosen one underlined where it stands. */
const WRAPPED_STRIP = {
  '& .MuiTabs-flexContainer': { flexWrap: 'wrap' },
  '& .MuiTabs-indicator': { display: 'none' },
  '& .MuiTab-root': { borderBottom: 2, borderColor: 'transparent' },
  '& .MuiTab-root.Mui-selected': { borderColor: 'primary.main' },
} as const

export interface TabItem {
  label: string
  value: string
}

export interface TabsProps {
  tabs: TabItem[]
  defaultValue?: string
}

export default function Tabs({ element, children }: ComponentRenderProps<TabsProps>) {
  const { tabs, defaultValue } = element.props
  const [value, setValue] = useState(defaultValue ?? tabs[0]?.value ?? '')
  const index = Math.max(0, tabs.findIndex((tab) => tab.value === value))
  const panels = Children.toArray(children)
  return (
    <Box>
      <MuiTabs value={value} onChange={(_event, next: string) => setValue(next)} variant="standard" sx={WRAPPED_STRIP}>
        {tabs.map((tab) => (
          <Tab key={tab.value} value={tab.value} label={tab.label} />
        ))}
      </MuiTabs>
      <Box sx={{ pt: 2 }}>{panels[index] ?? null}</Box>
    </Box>
  )
}
