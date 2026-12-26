import { useEffect, useRef } from 'react'
import { usePlayhead, type LoopRange } from '../hooks/usePlayhead'
import { frameCount, type Timeline } from '../tools/timeline'
import { placeAt } from './place'
import { useFrame, type Playhead } from './playhead'

/* What follows the playhead, each on its own, so that a frame draws nothing else again. */

/** Runs the playhead: over and over, or up to the end of the range, when there is something to do there. */
export function Player({ playhead, playing, count, fps, range, onEnd }: { playhead: Playhead; playing: boolean; count: number; fps: number; range?: LoopRange; onEnd?: () => void }) {
  usePlayhead(playing, Math.min(useFrame(playhead), count - 1), count, fps, playhead.seek, range)
  useEffect(() => playhead.keepTo(range), [playhead, range])
  const ended = useRef(onEnd)
  useEffect(() => {
    ended.current = onEnd
  })
  const last = range?.end
  useEffect(() => {
    if (!playing || last === undefined) return
    // A frame that was dropped can be the last one: then the playhead has gone back to the start.
    let before = playhead.get()
    return playhead.subscribe(() => {
      const now = playhead.get()
      if (now >= last || now < before) ended.current?.()
      before = now
    })
  }, [playing, last, playhead])
  return null
}

export function Head({ playhead, count, className }: { playhead: Playhead; count: number; className: string }) {
  // eslint-disable-next-line atom63/no-inline-style -- runtime playhead position as a custom property
  return <span className={className} style={placeAt(Math.min(useFrame(playhead), count - 1) / count)} aria-hidden />
}

export function Clock({ playhead, timeline, className = 'page-timeline__clock' }: { playhead: Playhead; timeline: Timeline; className?: string }) {
  return <span className={className}>{(Math.min(useFrame(playhead), frameCount(timeline) - 1) / timeline.fps).toFixed(2)}</span>
}
