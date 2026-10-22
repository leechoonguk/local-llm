/**
 * The primitives the browser draws — the frontend half of the `component`
 * catalog, one entry per PRIMITIVE row.
 *
 * Each key is a `primitives/<Code>.tsx` file and a seeded row of the same code,
 * and the file's `<Code>Props` is that row's `props_schema`: the names, which of
 * them are required, the enum values and the slots. `check-frontend-agent-ui`
 * holds the three together (rule://frontend-agent-ui) — a row with no file was
 * a type the agent could place and nothing could draw, and a file with no row
 * a component the agent is never told about.
 *
 * The PDF draws the same codes (`pdf.tsx`): `PrimitiveCode` is what its
 * registry must cover, so a new primitive the PDF cannot draw fails to compile.
 *
 * Every primitive says how it reads on a phone (`PHONE_FORMS`): an answer is
 * drawn as often in a phone's 230px as in a desktop's 738px, and a primitive
 * written for the desktop alone was a figure, a badge or a tab strip running
 * past the phone's edge.
 */

import type { ComponentRegistry } from '@json-render/react'
import Accordion from '@/components/agent-ui/primitives/Accordion'
import Alert from '@/components/agent-ui/primitives/Alert'
import Avatar from '@/components/agent-ui/primitives/Avatar'
import Badge from '@/components/agent-ui/primitives/Badge'
import BarChart from '@/components/agent-ui/primitives/BarChart'
import Card from '@/components/agent-ui/primitives/Card'
import Carousel from '@/components/agent-ui/primitives/Carousel'
import Collapsible from '@/components/agent-ui/primitives/Collapsible'
import Divider from '@/components/agent-ui/primitives/Divider'
import Grid from '@/components/agent-ui/primitives/Grid'
import Heading from '@/components/agent-ui/primitives/Heading'
import Image from '@/components/agent-ui/primitives/Image'
import KeyValue from '@/components/agent-ui/primitives/KeyValue'
import LineChart from '@/components/agent-ui/primitives/LineChart'
import Link from '@/components/agent-ui/primitives/Link'
import List from '@/components/agent-ui/primitives/List'
import Metric from '@/components/agent-ui/primitives/Metric'
import PieChart from '@/components/agent-ui/primitives/PieChart'
import Popover from '@/components/agent-ui/primitives/Popover'
import Progress from '@/components/agent-ui/primitives/Progress'
import Skeleton from '@/components/agent-ui/primitives/Skeleton'
import Spinner from '@/components/agent-ui/primitives/Spinner'
import Stack from '@/components/agent-ui/primitives/Stack'
import Table from '@/components/agent-ui/primitives/Table'
import Tabs from '@/components/agent-ui/primitives/Tabs'
import Text from '@/components/agent-ui/primitives/Text'
import Tooltip from '@/components/agent-ui/primitives/Tooltip'

export const PRIMITIVES = {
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
} satisfies ComponentRegistry

/** Every primitive's code - the keys any other renderer of the catalog must cover. */
export type PrimitiveCode = keyof typeof PRIMITIVES

/**
 * How a primitive reads on a phone.
 *
 * - `measured`: the file measures the width the answer gives it (`useAnswerWidth`,
 *   or `ChartFrame`, which measures for the charts) and draws a phone form of
 *   its own below a width it names - row cards for a table, a swipe for a carousel.
 * - `fluid`: the one form reflows to the phone's answer (`PHONE_ANSWER_WIDTH`),
 *   and the entry's line says why: `// phone-ok: <reason>`.
 */
export type PhoneForm = 'measured' | 'fluid'

/**
 * Each primitive's phone form - one entry per `PRIMITIVES` key, held to its
 * file by `check-frontend-agent-ui` (rule://frontend-agent-ui).
 */
export const PHONE_FORMS = {
  Accordion: 'fluid', // phone-ok: one column of titles and bodies, a long word broken; each title a 48px row
  Alert: 'fluid', // phone-ok: the message wraps a word it cannot fit instead of scrolling it
  Avatar: 'fluid', // phone-ok: a 56px circle at most, the name wrapping beside it
  Badge: 'fluid', // phone-ok: the label wraps past the answer's width
  BarChart: 'measured',
  Card: 'fluid', // phone-ok: a column of its children; a table inside reaches its edges
  Carousel: 'measured',
  Collapsible: 'fluid', // phone-ok: a full-width title row over a column of children
  Divider: 'fluid', // phone-ok: the label wraps between two stub rules
  Grid: 'fluid', // phone-ok: tracks never under TRACK_MIN_WIDTH, so the box drops columns - one on a phone
  Heading: 'fluid', // phone-ok: wraps, a long word broken
  Image: 'fluid', // phone-ok: never wider than the answer (maxWidth 100%)
  KeyValue: 'fluid', // phone-ok: caption above value, columns dropped by the box's width
  LineChart: 'fluid', // phone-ok: MUI fits the plot to ChartFrame's width; the axes print compact numbers
  Link: 'fluid', // phone-ok: a line of its own with a finger's 44px reach, a long label wrapped
  List: 'fluid', // phone-ok: a 24px marker column and the item wrapping beside it
  Metric: 'measured',
  PieChart: 'measured',
  Popover: 'fluid', // phone-ok: the trigger is a button with a 44px reach; MUI keeps the note 16px inside the screen
  Progress: 'fluid', // phone-ok: the figure wraps under the label where both do not fit
  Skeleton: 'fluid', // phone-ok: never wider than the answer, whatever length the model wrote
  Spinner: 'fluid', // phone-ok: a ring and a wrapping line beside it
  Stack: 'fluid', // phone-ok: a row wraps each child under ROW_CHILD_MIN_WIDTH
  Table: 'measured',
  Tabs: 'fluid', // phone-ok: the strip wraps onto lines, every tab in view and 48px tall
  Text: 'fluid', // phone-ok: wraps, a long word broken
  Tooltip: 'fluid', // phone-ok: a tap opens it at once (enterTouchDelay 0)
} as const satisfies Record<PrimitiveCode, PhoneForm>
