/**
 * A stored json-render screen read back into the spec the renderer takes,
 * and a screen of one sentence for a turn that has no stored screen.
 *
 * Two stores keep one: a report's `report_spec` and a chat answer's saved
 * `spec`. The server types both columns as a JSON object; the shape is checked
 * here once rather than trusted twice.
 */

import type { AgentElement, AgentSpec } from '@/types/component'

/** The id of the one element a server-made or client-made sentence screen holds. */
const SENTENCE_ID = '_turn'

/**
 * The stored screen as a spec, or null when it is not one.
 *
 * Each element comes back with `props` and `children` present: a model may
 * leave either out (a root Stack with no props), and the screen draws that,
 * but react-pdf reads `element.props` and threw - measured: two of five
 * stored reports could not be downloaded as a PDF.
 */
export function storedSpec(value: Record<string, unknown> | null): AgentSpec | null {
  if (value === null) return null
  const { root, elements, state } = value
  const isObject = (candidate: unknown) =>
    typeof candidate === 'object' && candidate !== null && !Array.isArray(candidate)
  if (typeof root !== 'string' || !isObject(elements) || !isObject(state)) return null
  const whole = Object.fromEntries(
    Object.entries(elements as Record<string, unknown>)
      .filter(([, element]) => isObject(element))
      .map(([id, element]) => {
        const { props, children, ...rest } = element as Record<string, unknown>
        return [
          id,
          { ...rest, props: isObject(props) ? props : {}, children: Array.isArray(children) ? children : [] },
        ]
      }),
  )
  return { root, elements: whole as AgentSpec['elements'], state: state as AgentSpec['state'] }
}

/**
 * A screen of one sentence: a Text for words that were stored before answers
 * were screens, an Alert for a turn that failed. The chat draws every
 * assistant turn as a screen, so these two cases are screens too.
 */
export function sentenceSpec(text: string, kind: 'text' | 'error'): AgentSpec {
  const element: AgentElement =
    kind === 'error'
      ? { type: 'Alert', props: { tone: 'error', text }, children: [] }
      : { type: 'Text', props: { text }, children: [] }
  return { root: SENTENCE_ID, elements: { [SENTENCE_ID]: element }, state: {} }
}

/** How deep a screen is drawn: no answer nests this far, and past it the walk stops. */
const DRAWN_DEPTH_MAX = 32

let tangleWarned = false

/**
 * The spec as the tree its root heads: a child already on its own path, one
 * already drawn under another parent, or one past `DRAWN_DEPTH_MAX` is left
 * out of its parent's children, and what the root does not reach is dropped.
 *
 * The renderer draws each element's children as it finds them, so a loop is
 * drawn forever. Measured: a stored answer whose Stack listed itself froze
 * the reader's tab for good - React rendering the same Stack down without
 * end. The server places and stores trees only (`tangled`, backend
 * `screen/place.py`); this is what keeps a spec stored before that, or any
 * other, from freezing a reader. Logged once in development.
 */
export function drawnTree(spec: AgentSpec): AgentSpec {
  const elements: AgentSpec['elements'] = {}
  const drawn = new Set<string>([spec.root])
  let cut = false
  const visit = (id: string, path: string[]) => {
    const element = spec.elements[id]
    if (element === undefined) return
    const children: string[] = []
    for (const child of element.children ?? []) {
      if (path.includes(child) || drawn.has(child) || path.length >= DRAWN_DEPTH_MAX) {
        cut = true
        continue
      }
      drawn.add(child)
      children.push(child)
    }
    elements[id] = { ...element, children }
    for (const child of children) visit(child, [...path, child])
  }
  visit(spec.root, [spec.root])
  if (cut && import.meta.env.DEV && !tangleWarned) {
    tangleWarned = true
    console.warn(`agent-ui: spec rooted at ${spec.root} is no tree - its looping or shared children are not drawn`)
  }
  return { ...spec, elements }
}
