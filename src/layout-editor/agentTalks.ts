import { useSyncExternalStore } from 'react'
import type { AxisPage } from '../page/types'
import type { Turn, Work } from './useAgentTalk'

interface Shown {
  turns: Turn[]
  /** The turn whose versions stand side by side over the canvas. */
  board?: number
  work?: Work
}

/** The editor a poster is open in. */
interface Stand {
  setGuest: (page?: AxisPage) => void
  /** The page as it is there, and how many changes came to it from outside. */
  kept: () => { root: AxisPage; outside: number }
}

/** What a conversation goes by, and nobody sees change. */
interface Run {
  /** Where the poster is open; missing while it is not. */
  stand?: Stand
  /** What the agent has so far of the page itself. */
  guest?: AxisPage
  session?: string
  /** What is typed and not sent yet. */
  draft?: string
  running?: AbortController
  /** The running requests make versions, files of their own, which a change by hand does not disturb. */
  apart: boolean
  /** How many requests about versions are out: the three at once, and any made again. */
  making: number
  /** The page before a change that is written and has not come in yet. */
  awaited?: { id: number; before: AxisPage }
}

/** The conversation about one poster. It is kept, and the agent works on, while another poster is open. */
export function createTalk() {
  let shown: Shown = { turns: [] }
  const run: Run = { apart: false, making: 0 }
  const listeners = new Set<() => void>()
  return {
    get: () => shown,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    set(change: (now: Shown) => Partial<Shown>) {
      shown = { ...shown, ...change(shown) }
      for (const listener of listeners) listener()
    },
    run: run as Readonly<Run>,
    note: (change: Partial<Run>) => void Object.assign(run, change),
  }
}

export type Talk = ReturnType<typeof createTalk>

const talks = new Map<string, Talk>()

/** The conversation about the file at `path`. */
export function talkOf(path: string): Talk {
  const talk = talks.get(path) ?? createTalk()
  talks.set(path, talk)
  return talk
}

/** How a poster stands with the agent, in a list of posters. */
export type TalkState = 'working' | 'asks' | 'choose' | 'failed'

export function stateOf(turn: Turn | undefined): TalkState | undefined {
  if (turn?.state === 'running') return 'working'
  if (turn?.state === 'failed') return 'failed'
  if (turn?.state !== 'done') return undefined
  if (turn.done?.kept.length && !turn.answer) return 'asks'
  if (turn.versions?.some(({ state }) => state === 'done') && turn.picked === undefined) return 'choose'
  return undefined
}

export function useTalkState(path: string): TalkState | undefined {
  const { subscribe, get } = talkOf(path)
  return useSyncExternalStore(subscribe, () => stateOf(get().turns.at(-1)))
}
