/**
 * LineChart — a value over time, read as a trend.
 *
 * `data` is bound to rows already in time order - a rank tool grouped by a
 * year or month returns them oldest first - with `xKey` the period and
 * `yKey` the number. A month `YYYYMM` reads as `YYYY-MM` on the axis.
 *
 * Measured on the preview: the last period's label sat on the plot's edge and
 * clipped to `2026…`, the axis started at the smallest count (2), which made 3
 * against 9 look like a tripling from nothing, and the default curve bent
 * between months that have no values between them. So the plot keeps a right
 * margin, counts from zero, and joins the points with straight segments. Its
 * value axis prints compact numbers (`12만`, `120K`), as the bar chart's does.
 */

import { useTheme } from '@mui/material'
import { LineChart as MuiLineChart } from '@mui/x-charts/LineChart'
import type { ComponentRenderProps } from '@json-render/react'
import ChartFrame from '@/components/agent-ui/ChartFrame'
import { chartRows, plotted } from '@/components/agent-ui/chart'
import { shown, useAxisText, useValueAxisText } from '@/components/agent-ui/values'

/** Room right of the last point for its label to print whole. */
const RIGHT_MARGIN = 32

export interface LineChartProps {
  title?: string
  data: unknown
  xKey: string
  yKey: string
  height?: number
}

export default function LineChart({ element }: ComponentRenderProps<LineChartProps>) {
  const theme = useTheme()
  const axisText = useAxisText()
  const valueText = useValueAxisText()
  const { title, data, xKey, yKey, height } = element.props
  const rows = chartRows(data)
  return (
    <ChartFrame title={title} points={rows === null ? null : plotted(rows, xKey, yKey, axisText)} height={height}>
      {(points, plotHeight) => (
        <MuiLineChart
          dataset={points}
          xAxis={[{ scaleType: 'point', dataKey: 'label' }]}
          yAxis={[
            {
              min: 0,
              valueFormatter: valueText,
            },
          ]}
          series={[
            {
              dataKey: 'value',
              color: theme.palette.primary.main,
              curve: 'linear',
              valueFormatter: (value: number | null) => shown(value),
            },
          ]}
          margin={{ right: RIGHT_MARGIN }}
          height={plotHeight}
          hideLegend
        />
      )}
    </ChartFrame>
  )
}
