import { createContext } from 'react'

/**
 * On a phone the kinds of a tool and what the chosen one can be set to are two layers, one at a time: the kinds, with
 * the one setting that matters most under the page, and a second tap on the chosen kind opens all of them.
 */
export interface KindLayer {
  at: 'kinds' | 'settings'
  /** Goes to the settings, and back from them. */
  open: () => void
  close: () => void
  /** Where the main setting stands. */
  slot: HTMLElement | null
}

/** Undefined where there is room for both, one under the other. */
export const KindLayerContext = createContext<KindLayer | undefined>(undefined)
