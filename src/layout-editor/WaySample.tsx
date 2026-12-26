import { useEffect, useRef } from 'react'
import { applyEase, applyFade, type Ease } from '../motion/curves'
import { MOTION } from '../motion/tokens'
import { PRESETS, type Preset } from '../page/segments'
import type { Way } from './phoneMotion'

/** Px a sample travels, and how many poses its curve is drawn with. */
const FAR = 30
const POSES = 24

/** Letters that come in, or go out, the way a preset does, over and over, along the page's own curve. */
export function WaySample({ preset, way, ease }: { preset: Preset; way: Way; ease: Ease }) {
  const letters = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    const node = letters.current
    if (!node || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const { x = 0, y = 0, scale = 1, rotate = 0 }: { x?: number; y?: number; scale?: number; rotate?: number } = PRESETS[preset]
    const pose = (u: number): Keyframe => {
      const [moved, faded] = way === 'in' ? [1 - applyEase(ease, u), 1 - applyFade(ease, u)] : [applyEase(ease, u), applyFade(ease, u)]
      return { transform: `translate(${x * FAR * moved}px, ${y * FAR * moved}px) scale(${1 + (scale - 1) * moved}) rotate(${rotate * moved}deg)`, opacity: 1 - faded }
    }
    // The move takes the first half, and the letters stay as it leaves them for the other.
    const poses = Array.from({ length: POSES + 1 }, (_, i) => ({ ...pose(i / POSES), offset: i / POSES / 2 }))
    const running = node.animate([...poses, { ...pose(1), offset: 1 }], { duration: MOTION.enter.seconds * 2000, iterations: Infinity })
    return () => running.cancel()
  }, [preset, way, ease])
  return (
    <span className="way-sample" aria-hidden>
      <span ref={letters}>Aa</span>
    </span>
  )
}
