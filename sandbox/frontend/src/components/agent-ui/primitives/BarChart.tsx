/**
 * BarChart — a value per category, compared by length.
 *
 * `data` is bound to a rank tool's rows (`{key, label?, <number>}`), one
 * bar per row: `xKey` names the category, `yKey` the number. It aggregates
 * nothing itself - the json-render example grouped the rows it was handed, and
 * a bound page here is at most fifty of 1,267 failures, so counting it in the
 * browser would draw the page, not the answer. The server counts.
 *
 * **Bars stand up only when their names fit under them.** A ranking's names
 * are long (`즉석판매제조가공업`), and measured on eight of them the category axis
 * printed five at 1440 and two at 390 - MUI drops a label that would collide.
 * So the chart estimates its longest name against the band each bar gets and,
 * when it does not fit, lays the bars on their side: one name per row, read
 * left to right, as many rows as there are names. Where even that column
 * would cut the names (a phone: at 320 six of eight ended in `…`, and MUI's
 * tick text cannot wrap), each name is a line of its own with its figure, and
 * its bar runs under it the plot's full width. The value axis prints compact
 * numbers (`9만`, `90K`) - its full-width figures clipped to `20,0…`.
 */

import { Box, Stack, Typography, useTheme } from '@mui/material'
import { BarChart as MuiBarChart } from '@mui/x-charts/BarChart'
import type { ComponentRenderProps } from '@json-render/react'
import ChartFrame from '@/components/agent-ui/ChartFrame'
import { chartRows, plotted } from '@/components/agent-ui/chart'
import type { ChartPoint } from '@/components/agent-ui/chart'
import { shown, useAxisText, useValueAxisText } from '@/components/agent-ui/values'

/** The chart's own margin each side and the value axis's width - MUI's defaults. */
const PLOT_INSET = 20 * 2 + 45

/** A Hangul or Han glyph at the 12px tick font; a Latin letter or digit is about this. */
const WIDE_GLYPH = 12
const NARROW_GLYPH = 7

/** Air between two names on the category axis, and around a name on its side. */
const LABEL_GAP = 12

/** A lying bar's row: the name's line and the air between two bars. */
const BAR_ROW = 28

/** The value axis under lying bars: its ticks and their numbers. */
const VALUE_AXIS_HEIGHT = 32

/** The name column of lying bars: never narrower than four syllables; past this share of the width the names take lines of their own. */
const NAME_COLUMN_MIN = 56
const NAME_COLUMN_SHARE = 0.4

/** A bar under its name, when the names have a line each: its thickness. */
const LISTED_BAR = 10

export interface BarChartProps {
  title?: string
  data: unknown
  xKey: string
  yKey: string
  height?: number
}

export default function BarChart({ element }: ComponentRenderProps<BarChartProps>) {
  const theme = useTheme()
  const axisText = useAxisText()
  const valueText = useValueAxisText()
  const { title, data, xKey, yKey, height } = element.props
  const rows = chartRows(data)
  const valueAxis = { valueFormatter: valueText }
  const series = [
    { dataKey: 'value', color: theme.palette.primary.main, valueFormatter: (value: number | null) => shown(value) },
  ]
  return (
    <ChartFrame title={title} points={rows === null ? null : plotted(rows, xKey, yKey, axisText)} height={height}>
      {(points, plotHeight, width) => {
        const longest = Math.max(...points.map((point) => nameWidth(point.label)))
        const upright = (width - PLOT_INSET) / points.length >= longest + LABEL_GAP
        if (upright) {
          return (
            <MuiBarChart
              dataset={points}
              xAxis={[{ scaleType: 'band', dataKey: 'label' }]}
              yAxis={[valueAxis]}
              series={series}
              height={plotHeight}
              hideLegend
            />
          )
        }
        const column = Math.max(NAME_COLUMN_MIN, longest + LABEL_GAP)
        if (column <= width * NAME_COLUMN_SHARE) {
          return (
            <MuiBarChart
              dataset={points}
              layout="horizontal"
              yAxis={[{ scaleType: 'band', dataKey: 'label', width: column }]}
              xAxis={[valueAxis]}
              series={series}
              height={Math.max(plotHeight, points.length * BAR_ROW + VALUE_AXIS_HEIGHT)}
              hideLegend
            />
          )
        }
        return <BarChartPhone points={points} />
      }}
    </ChartFrame>
  )
}

/** The phone's form: each name a line of its own with its figure, its bar under it the plot's full width. */
function BarChartPhone({ points }: { points: ChartPoint[] }) {
  const top = Math.max(0, ...points.map((point) => point.value))
  return (
    <Stack component="ul" spacing={1.25} sx={{ listStyle: 'none', m: 0, p: 0 }}>
      {points.map((point, index) => (
        <Box component="li" key={index}>
          <Stack direction="row" spacing={1} justifyContent="space-between" alignItems="baseline">
            <Typography variant="caption" sx={{ overflowWrap: 'anywhere' }}>
              {point.label}
            </Typography>
            <Typography variant="caption" sx={{ flexShrink: 0, color: 'text.secondary' }}>
              {shown(point.value)}
            </Typography>
          </Stack>
          <Box
            sx={{
              mt: 0.5,
              height: LISTED_BAR,
              borderRadius: 0.5,
              bgcolor: 'primary.main',
              width: `${top > 0 ? (Math.max(0, point.value) / top) * 100 : 0}%`,
            }}
          />
        </Box>
      ))}
    </Stack>
  )
}

/** A name's width at the tick font, estimated from its glyphs. */
function nameWidth(name: string): number {
  return [...name].reduce((sum, glyph) => sum + (/[\u1100-\u11ff\u3130-\u318f\uac00-\ud7af\u4e00-\u9fff]/.test(glyph) ? WIDE_GLYPH : NARROW_GLYPH), 0)
}
