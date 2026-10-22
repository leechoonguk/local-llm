/**
 * The navigation model — grouped under subheaders, as in the reference
 * application.
 *
 * A subheader is not decoration: it is how a sidebar stays readable past four
 * entries, and it names the part of the product each screen belongs to. A route
 * that exists but is not listed is a screen nobody can reach, so
 * `check-frontend-routing` compares this list against the path registry in both
 * directions.
 */

import type { ParseKeys } from 'i18next'
import { PATHS } from '@/routes/paths'
import type { NavIcon } from '@/components/iconify/icons'

/**
 * A key the `nav` namespace really has.
 *
 * Typed rather than `string` because these keys are read at a distance: the
 * sidebar renders `t(item.titleKey)`, so a key that exists nowhere renders as
 * itself in the navigation and no test looks at a label.
 */
type NavKey = ParseKeys<'nav'>

export interface NavItem {
  /** Key inside the `nav` namespace. */
  titleKey: NavKey
  path: string
  /** Key into `NAV_ICONS` — a local SVG drawn through `SvgColor`. */
  icon: NavIcon
  /**
   * The child collection an **operations** domain's executions are logged into
   * (`GET /{id}/<collection>`) — the one word per domain the area pattern cannot
   * derive (rule://product-areas). The query hook that reads it follows from it:
   * `use<Domain><Row>List` (`runs` → `useBatchRunList`). Absent outside the
   * operations area.
   */
  executionLog?: 'runs' | 'calls' | 'uses'
}

/**
 * The screen pattern an area's domains carry (rule://product-areas): `record` —
 * the row is the record; `operations` — the row is configuration and the work
 * happens elsewhere; `derived` — rebuilt from the ledgers, nothing is written.
 */
export type AreaPattern = 'record' | 'operations' | 'derived'

export interface NavGroup {
  /**
   * Key inside the `nav` namespace, rendered as the group's subheader — and the
   * **area** the group's screens answer to (rule://product-areas).
   *
   * `null` for the ungrouped head, which is the dashboard: an overview of every
   * area is in none of them, and a subheader over a single item is a label for a
   * group that does not exist.
   */
  subheaderKey: NavKey | null
  /**
   * The pattern every domain under this group must carry — declared here, beside
   * the membership it governs, so a new group cannot exist without one.
   * `check-product-areas` reads it; a named group with no pattern fails. `null`
   * only for the ungrouped head.
   */
  pattern: AreaPattern | null
  items: NavItem[]
}

export const NAV_GROUPS: NavGroup[] = [
  {
    subheaderKey: null,
    pattern: null,
    items: [{ titleKey: 'dashboard', path: PATHS.dashboard, icon: 'dashboard' }],
  },
  {
    subheaderKey: 'group.user',
    pattern: 'record',
    items: [{ titleKey: 'user', path: PATHS.user, icon: 'user' }],
  },
  {
    /**
     * 배치 — configuration whose work happens elsewhere. 외부 연동 stands here
     * rather than beside the dashboard because it *is* this pattern: a provider
     * row is configuration, its operations are exercised on demand, and the
     * calls are logged the way a schedule's runs are (rule://product-areas).
     *
     * 원장 동기화 is not a domain of its own: it is a read-only board over the
     * batch domain's schedules and their run log (`sections/batch/`), so it has
     * no list, no configuration and no exercise verb — and therefore no
     * `executionLog:` of its own. The log it summarises is batch's `runs`.
     */
    subheaderKey: 'group.batch',
    pattern: 'operations',
    items: [
      { titleKey: 'batch', path: PATHS.batch, icon: 'batch', executionLog: 'runs' },
      { titleKey: 'syncboard', path: PATHS.syncboard, icon: 'syncboard' },
      { titleKey: 'integration', path: PATHS.integration, icon: 'integration', executionLog: 'calls' },
    ],
  },
  {
    /**
     * 에이전트 — the chat agent's configuration, the operations pattern like
     * 배치: a model row is configuration, the connection test exercises it now,
     * and its calls are read back from Phoenix as its log (rule://product-areas).
     * 프롬프트 is the agents' written rules, the same pattern: a wording is
     * configuration, the preview shows what the agent is given, and its calls
     * are the log. 컴포넌트 is the catalog the agent draws its screens from: a
     * row is configuration, the preview draws it now, and its uses are the log.
     */
    subheaderKey: 'group.agent',
    pattern: 'operations',
    items: [
      { titleKey: 'llm', path: PATHS.llm, icon: 'llm', executionLog: 'calls' },
      { titleKey: 'component', path: PATHS.component, icon: 'component', executionLog: 'uses' },
      { titleKey: 'agent', path: PATHS.agent, icon: 'agent', executionLog: 'calls' },
    ],
  },
  {
    subheaderKey: 'group.library',
    pattern: 'derived',
    items: [
      { titleKey: 'library_chat', path: PATHS.library.chat, icon: 'library_chat' },
      { titleKey: 'library_title', path: PATHS.library.title, icon: 'library_title' },
    ],
  },
]
