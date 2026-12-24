import { contentBox } from './geometry'
import type { Box, Layout, LayoutProblem, Role } from './types'

/** Two photo boxes closer than this read as the same picture, whatever the text does. */
export const PHOTO_DIVERSITY_MIN = 0.15

/** Two layouts closer than this read as the same layout. */
export const DIVERSITY_MIN = 0.18

const ROLES: Role[] = ['photo', 'head', 'body', 'meta']
/** How much each element's move counts: the photo carries the picture, meta barely shows. */
const WEIGHT: Record<Role, number> = { photo: 0.5, head: 0.25, body: 0.15, meta: 0.1 }

function iou(a: Box, b: Box): number {
  const w = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x))
  const h = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y))
  const inter = w * h
  const union = a.w * a.h + b.w * b.h - inter
  return union > 0 ? inter / union : 1
}

/** 0..1: mean over shared roles, weighted by WEIGHT, of (centre distance ÷ content diagonal + 1 − IoU) / 2. */
export function layoutDistance(a: Layout, b: Layout, p: LayoutProblem): number {
  const c = contentBox(p)
  const diag = Math.hypot(c.w, c.h)
  let sum = 0
  let n = 0
  for (const role of ROLES) {
    const x = a.boxes[role]
    const y = b.boxes[role]
    if (!x || !y) continue
    const d = Math.hypot(x.x + x.w / 2 - (y.x + y.w / 2), x.y + x.h / 2 - (y.y + y.h / 2)) / diag
    sum += (WEIGHT[role] * (Math.min(1, d) + 1 - iou(x, y))) / 2
    n += WEIGHT[role]
  }
  return n ? sum / n : 0
}

/** Different in the photo box itself, and as a whole or in how the title is set. */
export function distinct(a: Layout, b: Layout, p: LayoutProblem): boolean {
  // Fixed art is one box for every layout: only the text can differ.
  if (!p.art && photoDistance(a, b, p) < PHOTO_DIVERSITY_MIN) return false
  return (a.head ?? 'line') !== (b.head ?? 'line') || layoutDistance(a, b, p) >= DIVERSITY_MIN
}

/**
 * Round by round, one layout per structure, and within a round the head shapes take turns: the shapes in
 * the order of their best layout, each giving the best layout of its next structure that is distinct from
 * every kept one. Seed 1 stays the best layout, and the first seeds show every shape and every structure
 * before one repeats.
 */
export function pickDiverse(ranked: Layout[], p: LayoutProblem, size: number): Layout[] {
  const byShape = new Map<string, Map<string, Layout[]>>()
  for (const l of ranked) {
    const shape = l.head ?? 'line'
    let groups = byShape.get(shape)
    if (!groups) byShape.set(shape, (groups = new Map()))
    const key = structure(l)
    const group = groups.get(key)
    if (group) group.push(l)
    else groups.set(key, [l])
  }
  const shapes = [...byShape.values()].map((groups) => ({ queues: [...groups.values()], next: 0 }))
  const kept: Layout[] = []
  const take = (q: Layout[]) => {
    while (q.length) {
      const l = q.shift()!
      if (kept.every((k) => distinct(k, l, p))) {
        kept.push(l)
        return true
      }
    }
    return false
  }
  while (kept.length < size && shapes.some((s) => s.queues.some((q) => q.length))) {
    for (const s of shapes) {
      if (kept.length >= size) break
      // The shape's structures in turn: the next one that still gives a distinct layout.
      for (let tries = 0; tries < s.queues.length; tries += 1) {
        const q = s.queues[s.next % s.queues.length]
        s.next += 1
        if (take(q)) break
      }
    }
  }
  return kept
}

/** layoutDistance of the photo boxes alone. */
export function photoDistance(a: Layout, b: Layout, p: LayoutProblem): number {
  return layoutDistance({ ...a, boxes: { photo: a.boxes.photo } }, { ...b, boxes: { photo: b.boxes.photo } }, p)
}

/** Where the photo sits against the text, which edge meta takes and how the title is set: 'left|bottom|line', … */
export function structure(l: Layout): string {
  const ph = l.boxes.photo
  const text = l.boxes.head ?? l.boxes.body
  let side = 'alone'
  if (ph && text) {
    if (text.y >= ph.y + ph.h - 0.5) side = 'above'
    else if (text.y + text.h <= ph.y + 0.5) side = 'below'
    else side = text.x >= ph.x + ph.w - 0.5 ? 'left' : 'right'
  }
  const meta = l.boxes.meta
  const edge = !meta ? 'none' : ph && meta.y < ph.y ? 'top' : 'bottom'
  return `${side}|${edge}|${l.head ?? 'line'}`
}
