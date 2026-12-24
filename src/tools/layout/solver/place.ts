import { bodyHeight, bodyMeasure, headOptions, metaHeight, photoAspectRange, roleSizes } from './geometry'
import type { Box, HeadShape, LayoutProblem } from './types'

/** Photo box inside an area, top-left, as large as fits the allowed aspects (photoAspectRange). */
export function fitPhoto(p: LayoutProblem, area: Box): Box {
  const [lo, hi] = photoAspectRange(p)
  let { w, h } = area
  if (w / h > hi) w = hi * h
  if (w / h < lo) h = w / lo
  return { x: area.x, y: area.y, w, h }
}

/** Head boxes at the top-left of an area of this width, one per head shape whose title reaches titleMin. */
export function placeHeads(p: LayoutProblem, x: number, y: number, w: number): { box: Box; titleSize: number; shape: HeadShape }[] {
  return headOptions(p, w).map(({ shape, titleSize, h }) => ({ box: { x, y, w, h }, titleSize, shape }))
}

/** Body box from the left of an area this wide, no wider than the measure. */
export function placeBody(p: LayoutProblem, x: number, y: number, w: number): Box {
  const bw = Math.min(w, bodyMeasure(p))
  return { x, y, w: bw, h: bodyHeight(p, bw) }
}

export function placeMeta(p: LayoutProblem, x: number, y: number, w: number): Box {
  return { x, y, w, h: metaHeight(p) }
}

export function metaWidth(p: LayoutProblem): number {
  return p.measure.width(p.text.meta, roleSizes(p).meta, false)
}

/** Deterministic rng (mulberry32) from a fixed salt: never the picture's seed. */
export function saltedRng(salt: number) {
  let a = salt >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
