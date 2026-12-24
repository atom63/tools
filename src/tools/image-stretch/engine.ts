import { toolRng, type SeedBlend } from '../seed'
import type { ResolvedSubject } from '../mask'

export type StretchAxis = 'h' | 'v'

export interface StretchSettings {
  /** Cuts: maximum BSP depth (2..9). */
  depth: number
  /** Share of subject cells that get pulled (0..1). */
  share: number
  /** Reach: share of a pulled cell the smear covers (0.1..1). */
  reach: number
  /** Direction: probability a pulled cell smears horizontally (0 = all vertical, 1 = all horizontal). */
  direction: number
  seed: number
  /** Point between `seed` and another seed on the continuous seed axis. */
  seedBlend?: SeedBlend
}

export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

export interface StretchCell extends Rect {
  /** Subject coverage 0..1. */
  coverage: number
  smear?: {
    axis: StretchAxis
    /** +1 smears toward right/bottom, -1 toward left/top. */
    direction: 1 | -1
    /** Region the smear paints, inside the cell (canvas px). */
    region: Rect
    /** Canvas coordinate of the sampled slit (x for 'h', y for 'v'). */
    slit: number
    /** Sequential label for the annotation overlay. */
    index: number
  }
}

export interface Placement {
  /** Canvas position of image pixel (0,0). */
  x: number
  y: number
  /** Canvas px per image (href) px. */
  s: number
}

/**
 * Places the image so the subject's bounding box fits the content box (contain),
 * which keeps the subject large whatever the framing of the photo.
 */
export function placeSubject(subject: ResolvedSubject, content: Rect, padding = 0.04): Placement {
  const { bbox } = subject.mask
  const k = subject.scale
  const bw = bbox.w * k
  const bh = bbox.h * k
  const pad = Math.min(content.w, content.h) * padding
  const s = Math.min((content.w - pad * 2) / bw, (content.h - pad * 2) / bh)
  const cx = content.x + content.w / 2
  const cy = content.y + content.h / 2
  return { s, x: cx - (bbox.x * k + bw / 2) * s, y: cy - (bbox.y * k + bh / 2) * s }
}

/**
 * Recursive binary space partition over the subject's bounds. The tree depends only on
 * seed + depth; every leaf then draws its random values in a fixed order, so
 * share / reach / direction sliders change the picture smoothly instead of reshuffling it.
 */
export function computeStretch(subject: ResolvedSubject, placement: Placement, settings: StretchSettings) {
  const rng = toolRng(settings.seed, settings.seedBlend, (s) => s * 7919 + 17)
  const { bbox } = subject.mask
  const k = subject.scale
  const toMask = (x: number, y: number) => [((x - placement.x) / placement.s) / k, ((y - placement.y) / placement.s) / k] as const
  const coverageOf = (rect: Rect) => {
    const [x0, y0] = toMask(rect.x, rect.y)
    const [x1, y1] = toMask(rect.x + rect.w, rect.y + rect.h)
    return subject.coverage(x0, y0, x1, y1)
  }

  const bx = placement.x + bbox.x * k * placement.s
  const by = placement.y + bbox.y * k * placement.s
  const bw = bbox.w * k * placement.s
  const bh = bbox.h * k * placement.s
  const grow = Math.max(bw, bh) * 0.015
  const root: Rect = { x: Math.round(bx - grow), y: Math.round(by - grow), w: Math.round(bw + grow * 2), h: Math.round(bh + grow * 2) }

  const maxDepth = Math.round(Math.min(9, Math.max(2, settings.depth)))
  const minSide = Math.max(28, Math.min(root.w, root.h) / 2 ** (maxDepth / 1.6))
  const leaves: Rect[] = []

  const split = (rect: Rect, depth: number) => {
    // Draw every random value up front so the tree shape is stable across branches.
    const stopRoll = rng.next()
    const axisRoll = rng.next()
    const at = rng.float(0.3, 0.7)
    if (coverageOf(rect) < 0.004) return
    const canSplitV = rect.w >= minSide * 2
    const canSplitH = rect.h >= minSide * 2
    if (depth >= maxDepth || (!canSplitV && !canSplitH) || (depth >= 2 && stopRoll < 0.16)) {
      leaves.push(rect)
      return
    }
    const ratio = rect.w / rect.h
    const vertical = !canSplitH || (canSplitV && (ratio > 1.35 ? true : ratio < 0.74 ? false : axisRoll < 0.5))
    if (vertical) {
      const cut = Math.round(rect.w * at)
      split({ x: rect.x, y: rect.y, w: cut, h: rect.h }, depth + 1)
      split({ x: rect.x + cut, y: rect.y, w: rect.w - cut, h: rect.h }, depth + 1)
    } else {
      const cut = Math.round(rect.h * at)
      split({ x: rect.x, y: rect.y, w: rect.w, h: cut }, depth + 1)
      split({ x: rect.x, y: rect.y + cut, w: rect.w, h: rect.h - cut }, depth + 1)
    }
  }
  split(root, 0)

  const strength = Math.min(1, Math.max(0.05, settings.reach))
  let index = 0
  const cells: StretchCell[] = leaves.map((rect) => {
    const pickRoll = rng.next()
    const axisRoll = rng.next()
    const dirRoll = rng.next()
    const jitter = rng.float(0.85, 1.15)
    const coverage = coverageOf(rect)
    const cell: StretchCell = { ...rect, coverage }
    // Cells that are mostly empty are left alone: stretching transparent slits only erases.
    if (coverage < 0.08 || pickRoll >= settings.share) return cell
    const axis: StretchAxis = axisRoll < settings.direction ? 'h' : 'v'
    const span = axis === 'h' ? rect.w : rect.h
    const length = Math.max(4, Math.min(span, Math.round(span * Math.min(1, strength * jitter))))
    const layout = (direction: 1 | -1) => {
      if (axis === 'h') {
        const x0 = direction === 1 ? rect.x + rect.w - length : rect.x
        const slit = direction === 1 ? x0 : x0 + length
        const strip = { x: slit + (direction === 1 ? 0 : -2), y: rect.y, w: 2, h: rect.h }
        return { region: { x: x0, y: rect.y, w: length, h: rect.h }, slit, strip }
      }
      const y0 = direction === 1 ? rect.y + rect.h - length : rect.y
      const slit = direction === 1 ? y0 : y0 + length
      const strip = { x: rect.x, y: slit + (direction === 1 ? 0 : -2), w: rect.w, h: 2 }
      return { region: { x: rect.x, y: y0, w: rect.w, h: length }, slit, strip }
    }
    // A slit that mostly misses the subject would only erase the cell, so try the other
    // side, and leave the cell alone if both slits are empty.
    const preferred: 1 | -1 = dirRoll < 0.5 ? 1 : -1
    let direction = preferred
    let chosen = layout(direction)
    if (coverageOf(chosen.strip) < 0.35) {
      direction = preferred === 1 ? -1 : 1
      chosen = layout(direction)
      if (coverageOf(chosen.strip) < 0.35) return cell
    }
    const { region, slit } = chosen
    index += 1
    cell.smear = { axis, direction, region, slit, index }
    return cell
  })

  return { root, cells, stretched: index }
}
