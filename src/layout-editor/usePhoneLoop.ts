import { useEffect, useRef, useState } from 'react'
import type { LoopRange } from '../hooks/usePlayhead'
import type { ResolvedPage } from '../page/types'
import { frameCount, type Timeline } from '../tools/timeline'
import { restFrame, travelOf, type End } from './phoneMotion'
import type { Playhead } from './playhead'

/** The end of whose travel is in hand. */
export interface Posing {
  id: string
  end: End
}

export interface PhoneLoop {
  playing: boolean
  /** The stretch that is played once. */
  once?: LoopRange
  /** All of it, over and over. */
  play: () => void
  /** Frames a to b once, with a little before and after; then the page is whole again. Not for who wants less motion. */
  look: (a: number, b: number) => void
  /** The same, once a value has stopped changing. */
  lookSoon: (a: number, b: number) => void
  /** Back to where the page is whole. */
  pause: () => void
  /** Stays at a frame, until something is changed or chosen. */
  hold: (frame: number) => void
}

/** Seconds a look starts before the move, stays after it, and waits for a value that is still changing. */
const LEAD = 0.1
const REST = 0.4
const SETTLED = 0.35

/** The loop on a phone: it stands where the page is whole, unless it plays, or a hand holds it somewhere. */
export function usePhoneLoop({ resolved, playhead, playing, onPlaying, posing, selected }: { resolved?: ResolvedPage; selected?: string; playhead: Playhead; playing: boolean; onPlaying: (playing: boolean) => void; posing?: Posing }): PhoneLoop {
  const [once, setOnce] = useState<LoopRange>()
  const [held, setHeld] = useState<{ timeline: Timeline; selected?: string }>()
  const waiting = useRef<number>(undefined)
  useEffect(() => () => window.clearTimeout(waiting.current), [])
  const timeline = resolved?.timeline
  const travel = timeline && posing && travelOf(timeline, posing.id)
  const end = travel && (posing.end === 'from' ? travel.segment.a : travel.segment.b % frameCount(timeline))
  const rest = !resolved ? 0 : (end ?? restFrame(resolved))
  const holding = !!held && held.timeline === timeline && held.selected === selected
  useEffect(() => {
    if (!playing && !holding) playhead.seek(rest)
  }, [playing, holding, rest, playhead])

  const pause = () => {
    window.clearTimeout(waiting.current)
    setHeld(undefined)
    onPlaying(false)
  }
  function start(range?: LoopRange) {
    window.clearTimeout(waiting.current)
    setHeld(undefined)
    setOnce(range)
    playhead.seek(range?.start ?? 0)
    onPlaying(true)
  }
  function look(a: number, b: number) {
    if (!timeline || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return pause()
    const last = frameCount(timeline) - 1
    const from = Math.min(last - 1, Math.max(0, Math.round(a - LEAD * timeline.fps)))
    start({ start: from, end: Math.min(last, Math.max(from + 1, Math.round(b + REST * timeline.fps))) })
  }
  return {
    playing,
    once,
    play: () => start(),
    look,
    lookSoon(a, b) {
      pause()
      waiting.current = window.setTimeout(() => look(a, b), SETTLED * 1000)
    },
    pause,
    hold(frame) {
      pause()
      setHeld(timeline && { timeline, selected })
      playhead.seek(frame)
    },
  }
}
