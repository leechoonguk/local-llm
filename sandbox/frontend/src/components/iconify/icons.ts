/**
 * The icon registry — every icon this app draws, named by what it means.
 *
 * Two systems, split by role, exactly as the reference application splits them:
 *
 *   `ACTION_ICONS`  inline UI icons from Iconify's **eva** set, filled variants.
 *                   One family and one weight, because an `eva:edit-fill` beside
 *                   an `eva:edit-outline` beside a `solar:pen-bold` is three
 *                   different drawings of one idea.
 *   `NAV_ICONS`     local SVGs under `public/assets/icons/navbar/`, drawn through
 *                   `SvgColor` so they inherit the nav item's colour and turn
 *                   primary when it is active.
 *
 * Screens reference these names, never an icon string: a raw string is how a
 * fifth family arrives, and `check-frontend-design` rejects one.
 */

export const ACTION_ICONS = {
  add: 'eva:plus-fill',
  edit: 'eva:edit-fill',
  delete: 'eva:trash-2-fill',
  view: 'eva:eye-fill',
  close: 'eva:close-fill',
  search: 'eva:search-fill',
  refresh: 'eva:refresh-fill',
  run: 'eva:play-circle-fill',
  back: 'eva:arrow-back-fill',
  density: 'eva:menu-2-fill',
  menu: 'eva:menu-fill',
  logout: 'eva:log-out-fill',
  expand: 'eva:arrow-ios-downward-fill',
  collapse: 'eva:arrow-ios-upward-fill',
  info: 'eva:info-fill',
  lock: 'eva:lock-fill',
  shield: 'eva:shield-fill',
  empty: 'eva:inbox-fill',
  check: 'eva:checkmark-fill',
  success: 'eva:checkmark-circle-2-fill',
  alert: 'eva:alert-triangle-fill',
  link: 'eva:link-2-fill',
  layers: 'eva:layers-fill',
  people: 'eva:people-fill',
  clock: 'eva:clock-fill',
  server: 'eva:hard-drive-fill',
  stop: 'eva:stop-circle-fill',
  bell: 'eva:bell-fill',
  fold: 'eva:arrow-ios-back-fill',
  unfold: 'eva:arrow-ios-forward-fill',
  settings: 'eva:settings-2-fill',
  moon: 'eva:moon-fill',
  sun: 'eva:sun-fill',
  contrast: 'eva:color-palette-fill',
  download: 'eva:download-fill',
} as const

const NAV_ICON_ROOT = '/assets/icons/navbar'

export const NAV_ICONS = {
  dashboard: `${NAV_ICON_ROOT}/ic_dashboard.svg`,
  user: `${NAV_ICON_ROOT}/ic_user.svg`,
  batch: `${NAV_ICON_ROOT}/ic_kanban.svg`,
  integration: `${NAV_ICON_ROOT}/ic_external.svg`,
  llm: `${NAV_ICON_ROOT}/ic_llm.svg`,
  component: `${NAV_ICON_ROOT}/ic_component.svg`,
  agent: `${NAV_ICON_ROOT}/ic_agent.svg`,
  // One glyph per destination. Four food screens shared `ic_food.svg`, so half
  // the sidebar was the same drawing and the icon column said nothing about
  // which row it was; the name stays with the screen it means.
  food_chat: `${NAV_ICON_ROOT}/ic_chat.svg`,
  food_item_report: `${NAV_ICON_ROOT}/ic_item_report.svg`,
  food_event: `${NAV_ICON_ROOT}/ic_event.svg`,
  food_raw_material: `${NAV_ICON_ROOT}/ic_food.svg`,
  food_business: `${NAV_ICON_ROOT}/ic_business.svg`,
  library_chat: `${NAV_ICON_ROOT}/ic_chat.svg`,
  library_title: `${NAV_ICON_ROOT}/ic_library.svg`,
} as const

/** The brand mark, drawn like a nav glyph so it inherits the primary colour. */
export const BRAND_MARK = '/logo/logo_single.svg'

/** The empty-state illustration, drawn as an image (it is multi-colour). */
export const EMPTY_CONTENT_ILLUSTRATION = '/assets/illustrations/illustration_empty_content.svg'

/** Login pane artwork, both multi-colour images. */
export const LOGIN_ILLUSTRATION = '/assets/illustrations/illustration_dashboard.png'

export const LOGIN_BACKGROUND = '/assets/background/overlay_2.jpg'

/**
 * Language flags, one per supported language. Images, not masks: a flag is
 * multi-colour, so it cannot inherit `currentColor` the way a nav glyph does.
 */
export const FLAG_ICONS: Record<string, string> = {
  ko: '/assets/icons/flags/ic_flag_kr.svg',
  en: '/assets/icons/flags/ic_flag_en.svg',
}

export type ActionIcon = keyof typeof ACTION_ICONS

export type NavIcon = keyof typeof NAV_ICONS
