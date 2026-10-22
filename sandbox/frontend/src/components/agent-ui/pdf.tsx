/**
 * The agent's primitives drawn as a PDF — the second renderer of the catalog.
 *
 * A report is one json-render spec: the chat draws it with `PRIMITIVES` and a
 * reader takes it away as a file drawn from the same spec, through
 * `@json-render/react-pdf`. So each primitive exists twice, as the screen's
 * MUI component and as the page's react-pdf one, with one set of props
 * (`<Code>Props`, imported from the screen's file): `PrimitiveCode` makes this
 * registry cover every code, so a primitive the page cannot draw fails to
 * compile rather than printing a blank.
 *
 * A page is not a screen: nothing is pending (the report is settled), nothing
 * hovers (a chart prints its values beside its marks), and the colours are the
 * light palette whatever mode the reader has on.
 */

import { Children } from 'react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import {
  Circle,
  Document,
  Font,
  Line,
  Page,
  Path,
  Polyline,
  Svg,
  Text as PdfText,
  View,
  pdf,
} from '@react-pdf/renderer'
import { JSONUIProvider, Renderer } from '@json-render/react-pdf'
import type { ComponentRegistry, ComponentRenderProps, Spec } from '@json-render/react-pdf'
import { chartRows, folded, plotted } from '@/components/agent-ui/chart'
import type { ChartPoint } from '@/components/agent-ui/chart'
import { fieldText, present, shown, useAxisText } from '@/components/agent-ui/values'
import type { Tone } from '@/components/agent-ui/values'
import { drawnTree } from '@/components/agent-ui/stored'
import type { PrimitiveCode } from '@/components/agent-ui/registry'
import type { AlertProps } from '@/components/agent-ui/primitives/Alert'
import type { AccordionProps } from '@/components/agent-ui/primitives/Accordion'
import type { AvatarProps } from '@/components/agent-ui/primitives/Avatar'
import type { CarouselProps } from '@/components/agent-ui/primitives/Carousel'
import type { CollapsibleProps } from '@/components/agent-ui/primitives/Collapsible'
import type { GridProps } from '@/components/agent-ui/primitives/Grid'
import type { ImageProps } from '@/components/agent-ui/primitives/Image'
import type { LinkProps } from '@/components/agent-ui/primitives/Link'
import type { PopoverProps } from '@/components/agent-ui/primitives/Popover'
import type { SkeletonProps } from '@/components/agent-ui/primitives/Skeleton'
import type { SpinnerProps } from '@/components/agent-ui/primitives/Spinner'
import type { TabsProps } from '@/components/agent-ui/primitives/Tabs'
import type { TooltipProps } from '@/components/agent-ui/primitives/Tooltip'
import type { BadgeProps } from '@/components/agent-ui/primitives/Badge'
import type { BarChartProps } from '@/components/agent-ui/primitives/BarChart'
import type { CardProps } from '@/components/agent-ui/primitives/Card'
import type { DividerProps } from '@/components/agent-ui/primitives/Divider'
import type { HeadingProps } from '@/components/agent-ui/primitives/Heading'
import type { KeyValueProps } from '@/components/agent-ui/primitives/KeyValue'
import type { LineChartProps } from '@/components/agent-ui/primitives/LineChart'
import type { ListProps } from '@/components/agent-ui/primitives/List'
import type { MetricProps } from '@/components/agent-ui/primitives/Metric'
import type { PieChartProps } from '@/components/agent-ui/primitives/PieChart'
import type { ProgressProps } from '@/components/agent-ui/primitives/Progress'
import { share, shareText } from '@/components/agent-ui/primitives/Progress'
import type { StackProps } from '@/components/agent-ui/primitives/Stack'
import type { TableProps } from '@/components/agent-ui/primitives/Table'
import type { TextProps } from '@/components/agent-ui/primitives/Text'
import { GREY, palette } from '@/theme/palette'
import { PRINT_TYPE } from '@/theme/print'
import type { AgentSpec } from '@/types/component'
import { saveFile } from '@/utils/saveFile'

/**
 * The page's face. Helvetica, react-pdf's default, has no Hangul - every
 * Korean word printed as nothing - so a Korean TrueType face is registered
 * (NanumGothic, OFL, `public/assets/fonts/`); react-pdf embeds only the
 * glyphs the report uses.
 */
const FONT_FAMILY = PRINT_TYPE.family

const FONT_ROOT = `${import.meta.env.BASE_URL}assets/fonts`

Font.register({
  family: FONT_FAMILY,
  fonts: [
    { src: `${FONT_ROOT}/NanumGothic-Regular.ttf` },
    { src: `${FONT_ROOT}/NanumGothic-Bold.ttf`, fontWeight: PRINT_TYPE.bold },
  ],
})

// A Korean word is not hyphenated: the default English hyphenation broke
// `부적합` into syllables joined by hyphens.
Font.registerHyphenationCallback((word) => [word])

/** A4's content width at `PAGE_PADDING` - what a chart spans. */
const CONTENT_WIDTH = 515

const PAGE_PADDING = 40

/** A chart's height when the model names none - the screen's 280, scaled to the page. */
const CHART_DEFAULT_HEIGHT = 160

/** A donut's legend: a part's name, then its number and share, close enough to read across. */
const LEGEND_WIDTH = 220

/** Room under a line chart for its period labels, and above for its values. */
const AXIS_ROOM = 14

const BODY_SIZE = PRINT_TYPE.body

/**
 * The page's leading. react-pdf's default (1) set a two-line Alert's title into
 * its text - NanumGothic's ascenders meet the line above - and 1.5 read as
 * double-spaced; measured on the first downloaded report.
 */
const LINE_HEIGHT = 1.35
const SMALL_SIZE = PRINT_TYPE.small
const HEADING_SIZES = PRINT_TYPE.heading

/** The avatar circle's diameter per size, and the characters of a name it shows. */
const AVATAR_SIZES = { sm: 16, md: 20, lg: 28 } as const
const AVATAR_INITIALS = 2

/** A carousel card's width on the page: three across A4's content width. */
const CAROUSEL_CARD_WIDTH = 160

/** The columns a Grid keeps when the model names none - the screen's default. */
const GRID_COLUMNS = 2

/** Percent points a grid cell leaves for the gap, so `columns` cells fit one row. */
const GRID_CELL_SLACK = 2

/**
 * The page space a heading must have after it before a page break may
 * follow - a drawn chart's height with its title and axis room, so a heading
 * is never alone at a page's foot with its chart on the next (measured on the
 * first downloaded 제품 report: half a page blank under a heading).
 */
const HEADING_KEEP_WITH_NEXT = 200

/**
 * The page space a labeled divider must have after it: it opens a section, and
 * what follows is a heading and then a chart - the heading's own room plus its
 * line. Measured: with a heading's 200, a "분포" section stood alone at a page's
 * foot with 214pt left, its heading and donut on the next page.
 */
const SECTION_KEEP_WITH_NEXT = HEADING_KEEP_WITH_NEXT + 60

const IMAGE_HEIGHT = 80

const SKELETON_HEIGHT = 12

/** The pairs a KeyValue lays across when the model names no column count - the screen's default. */
const KEY_VALUE_COLUMNS = 2

/** The marker column of a list: room for `10.`. */
const LIST_MARKER_WIDTH = 14

const PROGRESS_HEIGHT = 5

/** Stack gaps are the seed's 0–6 scale; a unit is four points on the page. */
const GAP_UNIT = 4
const DEFAULT_GAP = 2

const TEXT_PRIMARY = palette.text.primary
const TEXT_SECONDARY = palette.text.secondary
const RULE = GREY[300]

/** A tone as the colour it prints in - `default` is the neutral grey. */
const TONE_COLORS: Record<Tone, string> = {
  default: GREY[600],
  info: palette.info.main,
  success: palette.success.main,
  warning: palette.warning.main,
  error: palette.error.main,
}

/** The slices' colours in order - the screen's `SLICE_TONES`, light mode. */
const SLICE_COLORS = [
  palette.primary.main,
  palette.info.main,
  palette.warning.main,
  palette.error.main,
  palette.success.main,
  palette.secondary.main,
]

// ============================================================
// Primitives
// ============================================================

/** The sections one under another, every one open - a page cannot fold. */
function Accordion({ element }: ComponentRenderProps<AccordionProps>) {
  return (
    <View style={{ gap: 6 }}>
      {element.props.items.map((item, index) => (
        <View key={`${item.title}-${index}`} style={{ gap: 2 }}>
          <PdfText style={{ fontWeight: PRINT_TYPE.bold }}>{item.title}</PdfText>
          <PdfText>{item.content}</PdfText>
        </View>
      ))}
    </View>
  )
}

function Avatar({ element }: ComponentRenderProps<AvatarProps>) {
  const side = AVATAR_SIZES[element.props.size ?? 'md']
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      <View
        style={{
          width: side,
          height: side,
          borderRadius: side / 2,
          backgroundColor: GREY[300],
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <PdfText style={{ fontSize: SMALL_SIZE }}>{element.props.name.trim().slice(0, AVATAR_INITIALS)}</PdfText>
      </View>
      <PdfText>{element.props.name}</PdfText>
    </View>
  )
}

/** The cards across the page, wrapping where the screen would scroll. */
function Carousel({ element }: ComponentRenderProps<CarouselProps>) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      {element.props.items.map((item, index) => {
        const title = present(item.title)
        const description = present(item.description)
        return (
          <View key={index} style={{ width: CAROUSEL_CARD_WIDTH, borderWidth: 1, borderColor: RULE, borderRadius: 4, padding: 8, gap: 2 }}>
            {title !== null && <PdfText style={{ fontWeight: PRINT_TYPE.bold }}>{title}</PdfText>}
            {description !== null && <PdfText style={{ color: TEXT_SECONDARY }}>{description}</PdfText>}
          </View>
        )
      })}
    </View>
  )
}

/** The section open, its title over it - a page cannot fold. */
function Collapsible({ element, children }: ComponentRenderProps<CollapsibleProps>) {
  return (
    <View style={{ gap: 6 }}>
      <PdfText style={{ fontWeight: PRINT_TYPE.bold }}>{element.props.title}</PdfText>
      {children}
    </View>
  )
}

/**
 * Each child in its share of the width, `columns` to a row.
 *
 * A cell is a flex basis, never `flex: 0` with a width: in a wrapping row
 * Yoga shrank such a cell to its content's narrowest, the label broke a
 * syllable per line and the two Metrics of a report printed over each other
 * (measured on the first downloaded 업체 report).
 */
function Grid({ element, children }: ComponentRenderProps<GridProps>) {
  const columns = element.props.columns ?? GRID_COLUMNS
  const gap = (element.props.gap ?? DEFAULT_GAP) * GAP_UNIT
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap }}>
      {wrapEach(children, { flexGrow: 1, flexShrink: 1, flexBasis: `${100 / columns - GRID_CELL_SLACK}%` })}
    </View>
  )
}

/** The picture's place: a page fetches nothing, so the alt text stands in a box. */
function Image({ element }: ComponentRenderProps<ImageProps>) {
  return (
    <View
      style={{
        height: element.props.height ?? IMAGE_HEIGHT,
        borderRadius: 4,
        backgroundColor: GREY[100],
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <PdfText style={{ fontSize: SMALL_SIZE, color: TEXT_SECONDARY }}>{element.props.alt}</PdfText>
    </View>
  )
}

function Link({ element }: ComponentRenderProps<LinkProps>) {
  return <PdfText style={{ color: palette.primary.main }}>{element.props.label}</PdfText>
}

/** The trigger and the note it opened, printed together. */
function Popover({ element }: ComponentRenderProps<PopoverProps>) {
  return (
    <View style={{ gap: 2 }}>
      <PdfText style={{ fontWeight: PRINT_TYPE.bold }}>{element.props.trigger}</PdfText>
      <PdfText style={{ color: TEXT_SECONDARY }}>{element.props.content}</PdfText>
    </View>
  )
}

/** A placeholder is a grey box on the page too. */
function Skeleton({ element }: ComponentRenderProps<SkeletonProps>) {
  return (
    <View
      style={{
        height: Number.parseInt(element.props.height ?? '', 10) || SKELETON_HEIGHT,
        borderRadius: element.props.rounded === true ? 4 : 0,
        backgroundColor: GREY[200],
      }}
    />
  )
}

/** A page does not turn: the label says what was still loading. */
function Spinner({ element }: ComponentRenderProps<SpinnerProps>) {
  const label = present(element.props.label)
  return <PdfText style={{ color: TEXT_SECONDARY }}>{label ?? '…'}</PdfText>
}

/** Every tab's content in order, each under its label - a page shows all of them. */
function Tabs({ element, children }: ComponentRenderProps<TabsProps>) {
  const panels = toArray(children)
  return (
    <View style={{ gap: 8 }}>
      {element.props.tabs.map((tab, index) => (
        <View key={tab.value} style={{ gap: 4 }}>
          <PdfText style={{ fontWeight: PRINT_TYPE.bold }}>{tab.label}</PdfText>
          {panels[index] ?? null}
        </View>
      ))}
    </View>
  )
}

/** The phrase and what hovering would have said, in brackets. */
function Tooltip({ element }: ComponentRenderProps<TooltipProps>) {
  return (
    <PdfText>
      {element.props.text}
      <PdfText style={{ color: TEXT_SECONDARY }}> ({element.props.content})</PdfText>
    </PdfText>
  )
}

function Alert({ element }: ComponentRenderProps<AlertProps>) {
  const title = present(element.props.title)
  const color = TONE_COLORS[element.props.tone ?? 'info']
  return (
    <View style={{ borderLeftWidth: 3, borderLeftColor: color, paddingLeft: 8, paddingVertical: 4, gap: 2 }}>
      {title !== null && <PdfText style={{ fontWeight: PRINT_TYPE.bold, color }}>{title}</PdfText>}
      <PdfText>{element.props.text}</PdfText>
    </View>
  )
}

function Badge({ element }: ComponentRenderProps<BadgeProps>) {
  const color = TONE_COLORS[element.props.tone ?? 'default']
  return (
    <View style={{ flexDirection: 'row' }}>
      <View style={{ borderWidth: 1, borderColor: color, borderRadius: 3, paddingHorizontal: 4, paddingVertical: 2 }}>
        <PdfText style={{ fontSize: SMALL_SIZE, fontWeight: PRINT_TYPE.bold, color }}>
          {shown(element.props.text)}
        </PdfText>
      </View>
    </View>
  )
}

function Card({ element, children }: ComponentRenderProps<CardProps>) {
  const title = present(element.props.title)
  const description = present(element.props.description)
  const filled = (element.children?.length ?? 0) > 0
  return (
    <View style={{ borderWidth: 1, borderColor: RULE, borderRadius: 4 }}>
      {title !== null && (
        <View style={{ padding: 10, gap: 2 }}>
          <PdfText style={{ fontSize: HEADING_SIZES[3], fontWeight: PRINT_TYPE.bold }}>{title}</PdfText>
          {description !== null && <PdfText style={{ color: TEXT_SECONDARY }}>{description}</PdfText>}
        </View>
      )}
      {title !== null && filled && <View style={{ borderBottomWidth: 1, borderBottomColor: RULE }} />}
      {filled && <View style={{ padding: 10, gap: 8 }}>{children}</View>}
    </View>
  )
}

function Heading({ element }: ComponentRenderProps<HeadingProps>) {
  return (
    <PdfText
      minPresenceAhead={HEADING_KEEP_WITH_NEXT}
      style={{ fontSize: HEADING_SIZES[element.props.level ?? 2], fontWeight: PRINT_TYPE.bold }}
    >
      {element.props.text}
    </PdfText>
  )
}

/** A rule, and the section's name in it - kept with what follows, never alone at a page's foot. */
function Divider({ element }: ComponentRenderProps<DividerProps>) {
  const label = present(element.props.label)
  return (
    <View
      minPresenceAhead={label === null ? undefined : SECTION_KEEP_WITH_NEXT}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}
    >
      <View style={{ flex: 1, borderBottomWidth: 1, borderBottomColor: RULE }} />
      {label !== null && <PdfText style={{ fontSize: SMALL_SIZE, color: TEXT_SECONDARY }}>{label}</PdfText>}
      {label !== null && <View style={{ flex: 1, borderBottomWidth: 1, borderBottomColor: RULE }} />}
    </View>
  )
}

/** The pairs in the model's columns; each a caption over its value, as the screen draws them. */
function KeyValue({ element }: ComponentRenderProps<KeyValueProps>) {
  const columns = element.props.columns ?? KEY_VALUE_COLUMNS
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      {element.props.items.map((item, index) => (
        <View key={`${item.label}-${index}`} style={{ width: `${100 / columns - 2}%`, gap: 1 }}>
          <PdfText style={{ fontSize: SMALL_SIZE, color: TEXT_SECONDARY }}>{item.label}</PdfText>
          <PdfText>{fieldText(item.key ?? '', item.value)}</PdfText>
        </View>
      ))}
    </View>
  )
}

function List({ element }: ComponentRenderProps<ListProps>) {
  const { items, textKey, ordered } = element.props
  if (!Array.isArray(items)) return null
  return (
    <View style={{ gap: 2 }}>
      {items.map((row, index) => {
        const value =
          textKey !== undefined && row !== null && typeof row === 'object'
            ? (row as Record<string, unknown>)[textKey]
            : row
        return (
          <View key={index} style={{ flexDirection: 'row', gap: 4 }}>
            <PdfText style={{ width: LIST_MARKER_WIDTH, color: TEXT_SECONDARY }}>
              {ordered === true ? `${index + 1}.` : '•'}
            </PdfText>
            <PdfText style={{ flex: 1 }}>{shown(value)}</PdfText>
          </View>
        )
      })}
    </View>
  )
}

function Metric({ element }: ComponentRenderProps<MetricProps>) {
  const hint = present(element.props.hint)
  const tone = element.props.tone ?? 'default'
  // A toned tile is the tone's light on the page; the number takes the tone itself.
  const tint = tone === 'default' ? GREY[100] : palette[tone].lighter
  const color = tone === 'default' ? TEXT_PRIMARY : palette[tone].dark
  return (
    <View style={{ padding: 10, borderRadius: 4, backgroundColor: tint, gap: 2 }}>
      <PdfText style={{ color: TEXT_SECONDARY, fontWeight: PRINT_TYPE.bold }}>{element.props.label}</PdfText>
      <PdfText style={{ fontSize: PRINT_TYPE.metric, fontWeight: PRINT_TYPE.bold, color }}>{shown(element.props.value)}</PdfText>
      {hint !== null && <PdfText style={{ fontSize: SMALL_SIZE, color: TEXT_SECONDARY }}>{hint}</PdfText>}
    </View>
  )
}

/** The share as a bar against the whole, its numbers printed on the label line. */
function Progress({ element }: ComponentRenderProps<ProgressProps>) {
  const { label, value, max, tone } = element.props
  const percent = share(value, max)
  const color = TONE_COLORS[tone ?? 'default']
  const figure = max === undefined || max === null ? '' : `${shown(value)} / ${shown(max)} · `
  return (
    <View style={{ gap: 3 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <PdfText style={{ fontWeight: PRINT_TYPE.bold }}>{label}</PdfText>
        <PdfText style={{ color: TEXT_SECONDARY }}>
          {figure}
          {shareText(percent)}
        </PdfText>
      </View>
      <View style={{ height: PROGRESS_HEIGHT, borderRadius: 2, backgroundColor: GREY[200] }}>
        <View style={{ width: `${percent ?? 0}%`, height: PROGRESS_HEIGHT, borderRadius: 2, backgroundColor: color }} />
      </View>
    </View>
  )
}

function Stack({ element, children }: ComponentRenderProps<StackProps>) {
  const row = element.props.direction === 'row'
  const gap = (element.props.gap ?? DEFAULT_GAP) * GAP_UNIT
  return (
    <View style={{ flexDirection: row ? 'row' : 'column', gap }}>
      {row ? wrapEach(children, { flex: 1 }) : children}
    </View>
  )
}

function Table({ element }: ComponentRenderProps<TableProps>) {
  const { t } = useTranslation('chat')
  const { columns, rows, total } = element.props
  const items = Array.isArray(rows) ? (rows as Record<string, unknown>[]) : []
  const partial = typeof total === 'number' && total > items.length
  const numeric = new Set(
    columns.filter((column) => typeof items[0]?.[column.key] === 'number').map((column) => column.key),
  )
  const cell = (key: string) => ({
    flex: 1,
    paddingHorizontal: 4,
    paddingVertical: 3,
    textAlign: numeric.has(key) ? ('right' as const) : ('left' as const),
  })
  return (
    <View style={{ borderWidth: 1, borderColor: RULE, borderRadius: 4, fontSize: SMALL_SIZE }}>
      <View style={{ flexDirection: 'row', backgroundColor: GREY[100] }} fixed>
        {columns.map((column) => (
          <PdfText key={column.key} style={{ ...cell(column.key), fontWeight: PRINT_TYPE.bold }}>
            {column.label}
          </PdfText>
        ))}
      </View>
      {items.length === 0 && (
        <PdfText style={{ padding: 4, color: TEXT_SECONDARY }}>{present(element.props.empty) ?? '—'}</PdfText>
      )}
      {items.map((row, index) => (
        <View
          key={String(row.id ?? index)}
          wrap={false}
          style={{ flexDirection: 'row', borderTopWidth: 1, borderTopColor: GREY[200] }}
        >
          {columns.map((column) => (
            <PdfText key={column.key} style={cell(column.key)}>
              {fieldText(column.key, row[column.key])}
            </PdfText>
          ))}
        </View>
      ))}
      {partial && (
        <PdfText style={{ padding: 4, color: TEXT_SECONDARY, borderTopWidth: 1, borderTopColor: GREY[200] }}>
          {t('table.partial', { shown: shown(items.length), total: shown(total) })}
        </PdfText>
      )}
    </View>
  )
}

function Text({ element }: ComponentRenderProps<TextProps>) {
  const color = element.props.tone === 'secondary' ? TEXT_SECONDARY : TEXT_PRIMARY
  return <PdfText style={{ color }}>{element.props.text}</PdfText>
}

/** One bar per row, laid across: the category, its bar against the largest, its number. */
function BarChart({ element }: ComponentRenderProps<BarChartProps>) {
  const axisText = useAxisText()
  const { title, data, xKey, yKey } = element.props
  const points = plotted(chartRows(data) ?? [], xKey, yKey, axisText)
  const largest = Math.max(1, ...points.map((point) => point.value))
  return (
    <ChartFrame title={title} points={points} wrap>
      <View style={{ gap: 3 }}>
        {points.map((point) => (
          <View key={point.label} wrap={false} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <PdfText style={{ width: '28%', fontSize: SMALL_SIZE }}>{point.label}</PdfText>
            <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <View
                style={{
                  width: `${(point.value / largest) * 85}%`,
                  height: 9,
                  backgroundColor: palette.primary.main,
                }}
              />
              <PdfText style={{ fontSize: SMALL_SIZE }}>{shown(point.value)}</PdfText>
            </View>
          </View>
        ))}
      </View>
    </ChartFrame>
  )
}

/** The trend as straight segments from zero up, each period's value printed above its point. */
function LineChart({ element }: ComponentRenderProps<LineChartProps>) {
  const axisText = useAxisText()
  const { title, data, xKey, yKey, height } = element.props
  const points = plotted(chartRows(data) ?? [], xKey, yKey, axisText)
  const plotHeight = height === undefined ? CHART_DEFAULT_HEIGHT : Math.min(height, CHART_DEFAULT_HEIGHT)
  const largest = Math.max(1, ...points.map((point) => point.value))
  const step = points.length > 1 ? (CONTENT_WIDTH - 2 * AXIS_ROOM) / (points.length - 1) : 0
  const xOf = (index: number) => AXIS_ROOM + index * step
  const yOf = (value: number) => AXIS_ROOM + (1 - value / largest) * (plotHeight - 2 * AXIS_ROOM)
  const bottom = plotHeight - AXIS_ROOM
  return (
    <ChartFrame title={title} points={points}>
      <View style={{ width: CONTENT_WIDTH, height: plotHeight + AXIS_ROOM }}>
        <Svg width={CONTENT_WIDTH} height={plotHeight}>
          <Line x1={AXIS_ROOM} y1={bottom} x2={CONTENT_WIDTH - AXIS_ROOM} y2={bottom} stroke={RULE} />
          <Polyline
            points={points.map((point, index) => `${xOf(index)},${yOf(point.value)}`).join(' ')}
            stroke={palette.primary.main}
            strokeWidth={1.5}
            fill="none"
          />
          {points.map((point, index) => (
            <Circle key={point.label} cx={xOf(index)} cy={yOf(point.value)} r={2} fill={palette.primary.main} />
          ))}
        </Svg>
        {/* Positioned against this box, so each label is its direct child - a
            wrapper would be the box its offsets are measured from. */}
        {points.map((point, index) => (
          <AxisLabel key={`v${point.label}`} x={xOf(index)} y={yOf(point.value) - AXIS_ROOM} text={shown(point.value)} />
        ))}
        {points.map((point, index) => (
          <AxisLabel key={`l${point.label}`} x={xOf(index)} y={bottom + 2} text={point.label} muted />
        ))}
      </View>
    </ChartFrame>
  )
}

/** The whole as a donut, and a legend that prints each part's number and share - six parts at most. */
function PieChart({ element }: ComponentRenderProps<PieChartProps>) {
  const axisText = useAxisText()
  const { t } = useTranslation('chat')
  const { title, data, nameKey, valueKey } = element.props
  const points = folded(plotted(chartRows(data) ?? [], nameKey, valueKey, axisText), t('chart.other'))
  const total = points.reduce((sum, point) => sum + point.value, 0)
  const size = 120
  const radius = size / 2
  const shares = points.map((point) => (total === 0 ? 0 : point.value / total))
  /** Where each slice begins: the shares before it, summed. */
  const starts = shares.map((_, index) => shares.slice(0, index).reduce((sum, share) => sum + share, 0))
  return (
    <ChartFrame title={title} points={points}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16 }}>
        <Svg width={size} height={size}>
          {points.map((point, index) => (
            <Slice
              key={point.label}
              radius={radius}
              start={starts[index]}
              share={shares[index]}
              color={SLICE_COLORS[index % SLICE_COLORS.length]}
            />
          ))}
          <Circle cx={radius} cy={radius} r={radius * 0.45} fill={palette.common.white} />
        </Svg>
        <View style={{ width: LEGEND_WIDTH, gap: 3 }}>
          {points.map((point, index) => (
            <View key={point.label} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <View style={{ width: 8, height: 8, backgroundColor: SLICE_COLORS[index % SLICE_COLORS.length] }} />
              <PdfText style={{ flex: 1, fontSize: SMALL_SIZE }}>{point.label}</PdfText>
              <PdfText style={{ fontSize: SMALL_SIZE }}>
                {shown(point.value)} ({total === 0 ? 0 : Math.round((point.value / total) * 100)}%)
              </PdfText>
            </View>
          ))}
        </View>
      </View>
    </ChartFrame>
  )
}

export const PDF_PRIMITIVES: Record<PrimitiveCode, ComponentRegistry[string]> = {
  Accordion,
  Alert,
  Avatar,
  Badge,
  BarChart,
  Card,
  Carousel,
  Collapsible,
  Divider,
  Grid,
  Heading,
  Image,
  KeyValue,
  LineChart,
  Link,
  List,
  Metric,
  PieChart,
  Popover,
  Progress,
  Skeleton,
  Spinner,
  Stack,
  Table,
  Tabs,
  Text,
  Tooltip,
}

// ============================================================
// Document
// ============================================================

/**
 * The report as a PDF file: the spec drawn with the page's primitives, broken
 * across A4 pages where it runs long. The title is the file's metadata, not a
 * line: the report writes its own heading, and a second one printed it twice.
 */
export async function reportPdf(spec: AgentSpec, title: string): Promise<Blob> {
  const renderable = { root: spec.root, elements: drawnTree(spec).elements } as Spec
  return pdf(
    <Document title={title}>
      <Page
        size="A4"
        style={{
          padding: PAGE_PADDING,
          fontFamily: FONT_FAMILY,
          fontSize: BODY_SIZE,
          lineHeight: LINE_HEIGHT,
          color: TEXT_PRIMARY,
        }}
      >
        <JSONUIProvider initialState={spec.state}>
          <Renderer spec={renderable} registry={PDF_PRIMITIVES} includeStandard={false} />
        </JSONUIProvider>
      </Page>
    </Document>,
  ).toBlob()
}

/** Draw the report and hand it to the browser as `<title>.pdf`. */
export async function downloadReportPdf(spec: AgentSpec, title: string): Promise<void> {
  saveFile(await reportPdf(spec, title), `${title}.pdf`)
}

// ============================================================
// Parts
// ============================================================

/**
 * A chart's title over its body; no rows is said, not drawn as an empty plot.
 * A drawn chart is one piece on one page; a chart of rows (`wrap`) breaks
 * between rows - twenty bars whole did not fit under their heading and
 * moved to the next page, leaving the heading alone over half a blank page.
 */
function ChartFrame({
  title,
  points,
  children,
  wrap = false,
}: {
  title?: string
  points: ChartPoint[]
  children: ReactNode
  wrap?: boolean
}) {
  const heading = present(title)
  return (
    <View style={{ gap: 6 }} wrap={wrap}>
      {heading !== null && <PdfText style={{ fontWeight: PRINT_TYPE.bold }}>{heading}</PdfText>}
      {points.length === 0 ? <PdfText style={{ color: TEXT_SECONDARY }}>—</PdfText> : children}
    </View>
  )
}

/** A label centred on `x` - a chart's value over its point, or a period under it. */
function AxisLabel({ x, y, text, muted }: { x: number; y: number; text: string; muted?: boolean }) {
  const width = 60
  return (
    <PdfText
      style={{
        position: 'absolute',
        left: x - width / 2,
        top: y,
        width,
        textAlign: 'center',
        fontSize: PRINT_TYPE.axis,
        color: muted === true ? TEXT_SECONDARY : TEXT_PRIMARY,
      }}
    >
      {text}
    </PdfText>
  )
}

/** One slice of the donut, from `start` to `start + share` of the turn, clockwise from the top. */
function Slice({ radius, start, share, color }: { radius: number; start: number; share: number; color: string }) {
  if (share <= 0) return null
  if (share >= 1) return <Circle cx={radius} cy={radius} r={radius} fill={color} />
  const at = (turn: number) => {
    const angle = turn * 2 * Math.PI - Math.PI / 2
    return `${radius + radius * Math.cos(angle)} ${radius + radius * Math.sin(angle)}`
  }
  const large = share > 0.5 ? 1 : 0
  return (
    <Path
      d={`M ${radius} ${radius} L ${at(start)} A ${radius} ${radius} 0 ${large} 1 ${at(start + share)} Z`}
      fill={color}
    />
  )
}

/** The children as a list, one per tab. */
function toArray(children: ReactNode): ReactNode[] {
  return Children.toArray(children)
}

/** Each child of a row in its own share of the width. */
function wrapEach(
  children: ReactNode,
  style: { flex?: number; flexGrow?: number; flexShrink?: number; flexBasis?: string },
): ReactNode {
  return Array.isArray(children)
    ? children.map((child, index) => (
        <View key={index} style={style}>
          {child}
        </View>
      ))
    : children
}
