import { useEffect, useLayoutEffect, useRef } from 'react'

/** A stretch of the loop to play over and over: first and last frame, inclusive. */
export interface LoopRange {
  start: number
  end: number
}

/**
 * Drives the playhead from the wall clock while playing: the frame shown is the one due at
 * `now`, whatever the renderer managed before. A frame that takes longer than 1 / fps is
 * dropped rather than slowing the loop, so a 4 s timeline plays in 4 s, as the export does.
 *
 * With a loop range (first and last frame, inclusive) playback cycles inside it; it only
 * shapes the preview, the export always covers the whole loop.
 */
export function usePlayhead(playing: boolean, frame: number, count: number, fps: number, setFrame: (frame: number) => void, range?: LoopRange) {
  const frameRef = useRef(frame)
  const setRef = useRef(setFrame)
  useLayoutEffect(() => {
    frameRef.current = frame
    setRef.current = setFrame
  })

  const rangeStart = range?.start
  const rangeEnd = range?.end
  useEffect(() => {
    if (!playing) return
    const first = rangeStart !== undefined ? Math.min(rangeStart, count - 1) : 0
    const span = rangeEnd !== undefined ? Math.max(1, Math.min(rangeEnd, count - 1) - first + 1) : count
    // Outside the range, playback starts at its first frame.
    const offset = frameRef.current >= first && frameRef.current < first + span ? frameRef.current - first : 0
    let start: number | undefined
    let raf = requestAnimationFrame(function tick(now) {
      start ??= now
      const due = first + ((offset + Math.floor(((now - start) * fps) / 1000)) % span)
      if (due !== frameRef.current) setRef.current(due)
      raf = requestAnimationFrame(tick)
    })
    return () => cancelAnimationFrame(raf)
  }, [playing, count, fps, rangeStart, rangeEnd])
}
