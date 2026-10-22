/**
 * Whether the turn that drew a spec has ended.
 *
 * A bound value is missing while its tool runs and missing for good when the
 * binding named nothing; the two used to draw the same dash and the same "no
 * data". Until the turn ends a missing value is a skeleton, after it a dash.
 * The preview is always settled - its state is empty by construction.
 */

import { createContext } from 'react'

export const SettledContext = createContext(true)
