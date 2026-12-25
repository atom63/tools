import { useSyncExternalStore } from 'react'
import type { LoopRange } from '../hooks/usePlayhead'

/**
 * The frame the editor shows. Kept outside React's state, so that playing draws only what follows it (the
 * canvas, the timeline, the numbers of what is chosen) and not the whole editor thirty times a second.
 */
export interface Playhead {
  get: () => number
  seek: (frame: number) => void
  subscribe: (listener: () => void) => () => void
  /** The stretch that is played over and over, or undefined for the whole loop. */
  range: () => LoopRange | undefined
  keepTo: (range: LoopRange | undefined) => void
}

export function createPlayhead(): Playhead {
  let frame = 0
  let kept: LoopRange | undefined
  const listeners = new Set<() => void>()
  return {
    get: () => frame,
    seek(next) {
      if (next === frame) return
      frame = next
      for (const listener of listeners) listener()
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    range: () => kept,
    keepTo(range) {
      if (range?.start === kept?.start && range?.end === kept?.end) return
      kept = range
      for (const listener of listeners) listener()
    },
  }
}

export const useFrame = (playhead: Playhead) => useSyncExternalStore(playhead.subscribe, playhead.get)
export const useRange = (playhead: Playhead) => useSyncExternalStore(playhead.subscribe, playhead.range)

const none = () => undefined
/** The frame for what only sometimes follows it: undefined, and no drawing as it plays, while `follows` is off. */
export const useFrameWhile = (playhead: Playhead, follows: boolean) => useSyncExternalStore<number | undefined>(playhead.subscribe, follows ? playhead.get : none)
