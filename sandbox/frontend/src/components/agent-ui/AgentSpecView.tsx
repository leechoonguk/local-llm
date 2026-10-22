/**
 * A json-render screen the chat agent composed — drawn with the app's own
 * primitives (`registry.ts`).
 *
 * Shared, not a screen's: the chat draws each answer with it and the component
 * admin draws a preview with it, so what an operator previews is what a reader
 * is shown. Composites never reach here — the server expands them into
 * primitives before the stream.
 *
 * State is the spec's own: a bound tool's result lands at `/state/<ref>`, and a
 * `{"$state": ...}` prop reads it. The provider is keyed on the state, so a
 * result that arrives after the layout re-mounts it with the rows in place of
 * the loading placeholder.
 *
 * A type the registry does not know renders nothing (`fallback`), never the
 * raw element: the server already drops types the catalog lacks, and a
 * disabled-but-still-stored primitive is the one case that could reach here.
 *
 * What is drawn is the tree the root heads (`drawnTree`): a child that loops
 * back up, or that a second parent lists, is not followed - a stored Stack
 * that listed itself froze the reader's tab for good.
 */

import { JSONUIProvider, Renderer } from '@json-render/react'
import type { Spec } from '@json-render/core'
import { PRIMITIVES } from '@/components/agent-ui/registry'
import { SettledContext } from '@/components/agent-ui/settled'
import { drawnTree } from '@/components/agent-ui/stored'
import type { AgentSpec } from '@/types/component'

interface AgentSpecViewProps {
  spec: AgentSpec
  /** Whether the turn has ended; a missing bound value is then final, not pending. */
  settled: boolean
}

export default function AgentSpecView({ spec, settled }: AgentSpecViewProps) {
  if (spec.root === '' || spec.elements[spec.root] === undefined) return null
  const renderable: Spec = { root: spec.root, elements: drawnTree(spec).elements } as Spec
  return (
    <SettledContext.Provider value={settled}>
      {/*
       * Keyed on the state: `initialState` is read once, and a bind's result
       * arrives after the layout - re-mounting is what puts the rows in.
       */}
      <JSONUIProvider key={JSON.stringify(spec.state)} registry={PRIMITIVES} initialState={spec.state}>
        <Renderer spec={renderable} registry={PRIMITIVES} fallback={() => null} />
      </JSONUIProvider>
    </SettledContext.Provider>
  )
}
