/**
 * PieChart — a whole split into its parts, as a donut with a legend.
 *
 * `data` is bound to rows that add up to one total - a rank tool's grouping
 * does, the rows with no value included - with
 * `nameKey` the part and `valueKey` its size. The slices take the theme's
 * tones in order, so the colours are the app's own in both modes. Past six
 * parts the smallest are one slice, `기타` (`folded`).
 *
 * The legend stands beside the donut where there is room and under it where
 * there is not: beside it on a 156px phone plot, the legend took the width and
 * left the donut 55px across.
 */

import { useTheme } from '@mui/material'
import { PieChart as MuiPieChart } from '@mui/x-charts/PieChart'
import { useTranslation } from 'react-i18next'
import type { ComponentRenderProps } from '@json-render/react'
import ChartFrame from '@/components/agent-ui/ChartFrame'
import { chartRows, folded, plotted } from '@/components/agent-ui/chart'
import { useAxisText } from '@/components/agent-ui/values'

/** The donut's hole, as a share of its radius: room for the eye, not a ring. */
const INNER_RADIUS = '45%'

/** The narrowest plot that keeps its legend beside the donut. */
const SIDE_LEGEND_MIN_WIDTH = 400

/** The theme tones the slices take, in order - the app's colours in both modes. */
const SLICE_TONES = ['primary', 'info', 'warning', 'error', 'success', 'secondary'] as const

export interface PieChartProps {
  title?: string
  data: unknown
  nameKey: string
  valueKey: string
  height?: number
}

export default function PieChart({ element }: ComponentRenderProps<PieChartProps>) {
  const theme = useTheme()
  const axisText = useAxisText()
  const { t } = useTranslation('chat')
  const { title, data, nameKey, valueKey, height } = element.props
  const rows = chartRows(data)
  return (
    <ChartFrame title={title} points={rows === null ? null : plotted(rows, nameKey, valueKey, axisText)} height={height}>
      {(points, plotHeight, width) => (
        <MuiPieChart
          series={[
            {
              innerRadius: INNER_RADIUS,
              data: folded(points, t('chart.other')).map((point, index) => ({
                id: index,
                label: point.label,
                value: point.value,
                color: theme.palette[SLICE_TONES[index % SLICE_TONES.length]].main,
              })),
            },
          ]}
          height={plotHeight}
          slotProps={
            width < SIDE_LEGEND_MIN_WIDTH
              ? { legend: { direction: 'horizontal', position: { vertical: 'bottom', horizontal: 'center' } } }
              : undefined
          }
        />
      )}
    </ChartFrame>
  )
}
