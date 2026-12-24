import type { Rect } from '../image-stretch/engine'
import { toolRng, type SeedBlend } from '../seed'

export interface SignCell extends Rect {
  /** Share of the reference cell covered by the subject (0 when there is no subject coverage). */
  coverage: number
  /** Node id in the cut tree (root 1, children 2n and 2n + 1): a stable key for this board's own draws. */
  node: number
  /**
   * The same board in the reference layout (see `splitArea`). Discrete choices (whether it is
   * drawn, how its name sits, which boards it touches) read this rect, so they hold still while
   * the drawn rect moves.
   */
  ref: Rect
}

/** Mixes a seed with a tree node id into an rng salt. Node ids can pass 2^32, so both halves count. */
function nodeSalt(seed: number, node: number, lane: number) {
  let h = Math.imul(seed | 0, 0x9e3779b1) ^ Math.imul(lane + 1, 0x27d4eb2f)
  h = Math.imul(h ^ (node >>> 0), 0x85ebca77)
  h = Math.imul(h ^ Math.floor(node / 4294967296), 0xc2b2ae3d)
  return (h ^ (h >>> 16)) >>> 0
}

/** The random values of one tree node. Draws belong to the node, not to the order of cuts. */
export function nodeDraws(seed: number, blend: SeedBlend | undefined, node: number, lane: number, count: number) {
  const rng = toolRng(seed, blend, (s) => nodeSalt(s, node, lane))
  return Array.from({ length: count }, () => rng.next())
}

export interface SplitSettings {
  /** Signs to show. */
  count: number
  /** 0..1: how uneven each cut is. */
  skew: number
  /** Smallest cell side in px. */
  minSide: number
  /**
   * Optional subject coverage of a rect (0..1). With it, cuts concentrate along the silhouette
   * and `visible` decides which leaves count as signs.
   */
  coverage?: (rect: Rect) => number
  visible?: (coverage: number) => boolean
  /** Weight of a leaf when choosing the next one to cut (default: 1). */
  weight?: (coverage: number) => number
  /** Seed of the tree itself: which leaves are cut, which way, and their jitter. */
  structureSeed: number
  /** Point on the seed axis the cut ratios glide along. */
  seed: number
  seedBlend?: SeedBlend
}

const MAX_LEAVES = 420

/** Skew the reference layout is cut at, whatever the drawn skew, so animating skew never re-cuts. */
const REFERENCE_SKEW = 0.5

function cutRatio(draw: number, skew: number, span: number, minSide: number) {
  const ratio = 0.5 + (draw - 0.5) * (0.12 + 0.72 * skew)
  const lo = Math.min(0.45, minSide / Math.max(1, span))
  return Math.min(1 - lo, Math.max(lo, ratio))
}

function cutRect(rect: Rect, cut: 'v' | 'h', ratio: number): [Rect, Rect] {
  if (cut === 'v') {
    const w = rect.w * ratio
    return [
      { x: rect.x, y: rect.y, w, h: rect.h },
      { x: rect.x + w, y: rect.y, w: rect.w - w, h: rect.h },
    ]
  }
  const h = rect.h * ratio
  return [
    { x: rect.x, y: rect.y, w: rect.w, h },
    { x: rect.x, y: rect.y + h, w: rect.w, h: rect.h - h },
  ]
}

/**
 * Guillotine partition that fills `area` edge to edge, in two passes.
 *
 * 1. The reference layout decides the tree: the largest leaf (by area times a per-leaf jitter
 *    and an optional coverage weight) is cut next, across its longer side as a rule. It uses
 *    the structure seed's draws, unblended, at a fixed skew, so neither a seed glide nor an
 *    animated skew changes the tree.
 * 2. The drawn layout replays that tree into `drawArea` (the wall itself, or the part of it
 *    the wall keeps during a seed transition) with each node's ratio draw on the seed axis at
 *    the drawn skew, so the boards slide and squeeze smoothly.
 *
 * Deciding the tree from the moving geometry instead makes cut order, cut direction and board
 * count flip back and forth around their thresholds from frame to frame: that is flicker.
 */
export function splitArea(area: Rect, settings: SplitSettings, drawArea: Rect = area): SignCell[] {
  const skew = Math.min(1, Math.max(0, settings.skew))
  const coverage = settings.coverage ?? (() => 0)
  const visible = settings.visible ?? (() => true)
  const weight = settings.weight ?? (() => 1)
  const { structureSeed, seed, seedBlend, minSide } = settings

  // Pass 1: the reference tree.
  type Leaf = Rect & { node: number; jitter: number; coverage: number }
  const make = (rect: Rect, node: number, jitter: number): Leaf => ({ ...rect, coverage: coverage(rect), node, jitter })
  const leaves: Leaf[] = [make(area, 1, 1)]
  const cuts = new Map<number, 'v' | 'h'>()
  const target = Math.max(1, Math.round(settings.count))
  const shown = () => leaves.reduce((sum, leaf) => sum + (visible(leaf.coverage) ? 1 : 0), 0)
  while (shown() < target && leaves.length < MAX_LEAVES) {
    let best = -1
    let bestScore = 0
    leaves.forEach((leaf, index) => {
      if (Math.max(leaf.w, leaf.h) < minSide * 2) return
      const score = leaf.w * leaf.h * leaf.jitter * weight(leaf.coverage)
      if (score > bestScore) {
        bestScore = score
        best = index
      }
    })
    if (best < 0) break
    const leaf = leaves[best]
    const [ratioDraw, orientDraw, jitterDraw] = nodeDraws(structureSeed, undefined, leaf.node, 0, 3)
    const aspect = leaf.w / leaf.h
    // Across the longer side as a rule; near-square leaves go either way.
    const longer = aspect >= 1 ? 'v' : 'h'
    const keep = Math.abs(Math.log(aspect)) > 0.25 ? 0.82 : 0.5
    let cut: 'v' | 'h' = orientDraw < keep ? longer : longer === 'v' ? 'h' : 'v'
    if ((cut === 'v' ? leaf.w : leaf.h) < minSide * 2) cut = cut === 'v' ? 'h' : 'v'
    cuts.set(leaf.node, cut)
    const [a, b] = cutRect(leaf, cut, cutRatio(ratioDraw, REFERENCE_SKEW, cut === 'v' ? leaf.w : leaf.h, minSide))
    // The two children get opposite jitter, so big boards and clusters of small ones both happen.
    leaves.splice(best, 1, make(a, leaf.node * 2, 0.45 + jitterDraw * 1.1), make(b, leaf.node * 2 + 1, 0.45 + (1 - jitterDraw) * 1.1))
  }

  // Pass 2: the drawn layout, same tree, continuous ratios at the drawn skew.
  const drawn = new Map<number, Rect>()
  const place = (rect: Rect, node: number) => {
    const cut = cuts.get(node)
    if (!cut) {
      drawn.set(node, rect)
      return
    }
    const [ratioDraw] = nodeDraws(seed, seedBlend, node, 0, 1)
    const [a, b] = cutRect(rect, cut, cutRatio(ratioDraw, skew, cut === 'v' ? rect.w : rect.h, minSide))
    place(a, node * 2)
    place(b, node * 2 + 1)
  }
  place(drawArea, 1)

  return leaves.map((leaf) => {
    const rect = drawn.get(leaf.node) ?? leaf
    return { x: rect.x, y: rect.y, w: rect.w, h: rect.h, coverage: leaf.coverage, node: leaf.node, ref: { x: leaf.x, y: leaf.y, w: leaf.w, h: leaf.h } }
  })
}
