import { contentBox, roleSizes } from './geometry'
import type { Box, Layout, LayoutProblem, Role, ScoreTerms } from './types'

export const WEIGHTS: ScoreTerms = { imageShare: 0.25, alignment: 0.2, readingOrder: 0.2, balance: 0.15, metaEdge: 0.1, titleScale: 0.1 }

const ROLES: Role[] = ['photo', 'head', 'body', 'meta']

export function scoreLayout(p: LayoutProblem, layout: Layout): { total: number; terms: ScoreTerms } {
  const c = contentBox(p)
  const boxes = ROLES.filter((role) => layout.boxes[role]).map((role) => ({ role, box: layout.boxes[role]! }))
  const photo = layout.boxes.photo
  const share = photo ? (photo.w * photo.h) / (c.w * c.h) : 0
  // Fixed art has the size it has: no term to win.
  const imageShare = p.art ? 1 : Math.max(0, 1 - Math.abs(share - p.imageShare) / p.imageShare)

  // Each box edge counts as aligned when it lies within 1 px of a content edge or another box's edge.
  // Plain loops: this runs for every candidate, tens of thousands per solve at 12 × 16.
  const xs = [c.x, c.x + c.w]
  const ys = [c.y, c.y + c.h]
  const ex: number[] = []
  const ey: number[] = []
  for (const { box } of boxes) {
    ex.push(box.x, box.x + box.w)
    ey.push(box.y, box.y + box.h)
  }
  const hit = (v: number, lines: number[], own: number[], i: number) => {
    if (Math.abs(lines[0] - v) <= 1 || Math.abs(lines[1] - v) <= 1) return true
    for (let k = 0; k < own.length; k += 1) if (k >> 1 !== i && Math.abs(own[k] - v) <= 1) return true
    return false
  }
  let aligned = 0
  const total = boxes.length * 4
  for (let i = 0; i < boxes.length; i += 1) {
    for (let e = 0; e < 2; e += 1) {
      if (hit(ex[2 * i + e], xs, ex, i)) aligned += 1
      if (hit(ey[2 * i + e], ys, ey, i)) aligned += 1
    }
  }
  const alignment = total ? aligned / total : 1

  let weight = 0
  let cx = 0
  let cy = 0
  for (const { role, box } of boxes) {
    const w = box.w * box.h * (role === 'photo' ? 1 : 0.5)
    weight += w
    cx += w * (box.x + box.w / 2)
    cy += w * (box.y + box.h / 2)
  }
  const halfDiag = Math.hypot(c.w, c.h) / 2
  const balance = weight
    ? Math.max(0, 1 - Math.hypot(cx / weight - (c.x + c.w / 2), cy / weight - (c.y + c.h / 2)) / halfDiag)
    : 1

  const readingOrder = order(layout.boxes.head, layout.boxes.body, Math.round(0.02 * Math.min(p.width, p.height)))

  const meta = layout.boxes.meta
  const metaEdge = !meta || Math.abs(meta.y - c.y) <= 1 || Math.abs(meta.y + meta.h - (c.y + c.h)) <= 1 ? 1 : 0

  // No title: nothing to scale, full marks.
  const titleScale = p.text.title ? Math.min(1, layout.titleSize / roleSizes(p).titleMax) : 1

  const terms: ScoreTerms = { imageShare, alignment, readingOrder, balance, metaEdge, titleScale }
  const sum = (Object.keys(WEIGHTS) as (keyof ScoreTerms)[]).reduce((acc, k) => acc + WEIGHTS[k] * terms[k], 0)
  return { total: sum, terms }
}

function order(head: Box | undefined, body: Box | undefined, gutter: number): number {
  if (!head || !body) return 1
  if (head.y <= body.y - gutter + 0.5) return 1
  if (head.y < body.y + body.h && body.y < head.y + head.h) return 0.5
  return 0
}
