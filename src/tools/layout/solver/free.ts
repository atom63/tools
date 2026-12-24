import { contentBox, hitsPhoto, overlaps, photoAspectRange, presentRoles, roleSizes } from './geometry'
import { metaWidth, placeBody, placeHeads, placeMeta, saltedRng } from './place'
import type { Box, Layout, LayoutProblem } from './types'

const RESTARTS = 1000
const TRIES = 24
const SALT = 0x5f3759df

/**
 * Seeded restarts (fixed salt) place every box freely; each edge within 0.02s of a margin line or an
 * earlier box's edge snaps onto it. A layout is a candidate only when every box snapped on both axes.
 * Each box gets a few tries to land inside the margins and clear of the boxes already placed.
 */
export function freeCandidates(p: LayoutProblem): Layout[] {
  const c = contentBox(p)
  const s = Math.min(p.width, p.height)
  const thr = 0.02 * s
  const { space: g, gutter } = roleSizes(p)
  const [lo, hi] = photoAspectRange(p)
  const present = presentRoles(p)
  const rand = saltedRng(SALT)
  const art = p.art
  const between = (lo: number, hi: number) => lo + rand() * (hi - lo)
  const out: Layout[] = []

  for (let i = 0; i < RESTARTS; i += 1) {
    const xs = [c.x, c.x + c.w]
    const ys = [c.y, c.y + c.h]
    const placed: Box[] = []
    // Half the time the box's start or end edge lands near a line, so snapping has something to catch.
    const pick = (lines: number[], lo: number, hi: number, size: number) =>
      rand() < 0.5 ? between(lo, hi) : lines[Math.floor(rand() * lines.length)] + between(-thr, thr) - (rand() < 0.5 ? 0 : size)
    const snap = (box: Box): Box | undefined => {
      const lineX = [...xs, ...placed.flatMap((b) => [b.x, b.x + b.w, b.x + b.w + gutter, b.x - gutter])]
      const lineY = [...ys, ...placed.flatMap((b) => [b.y, b.y + b.h, b.y + b.h + g, b.y - g])]
      const nx = nearest(lineX, box.x, thr)
      const nx1 = nearest(lineX, box.x + box.w, thr)
      const ny = nearest(lineY, box.y, thr)
      const ny1 = nearest(lineY, box.y + box.h, thr)
      const x = nx !== undefined ? nx : nx1 !== undefined ? nx1 - box.w : undefined
      const y = ny !== undefined ? ny : ny1 !== undefined ? ny1 - box.h : undefined
      if (x === undefined || y === undefined) return undefined
      return { ...box, x, y }
    }
    const inside = (b: Box) => b.x >= c.x - 0.5 && b.y >= c.y - 0.5 && b.x + b.w <= c.x + c.w + 0.5 && b.y + b.h <= c.y + c.h + 0.5
    const land = (w: number, h: number, edge = false, ok: (b: Box) => boolean = () => true): Box | undefined => {
      for (let t = 0; t < TRIES; t += 1) {
        // Meta (edge) sits on the top or the bottom margin line.
        const y = edge ? (rand() < 0.5 ? c.y : c.y + c.h - h) : pick(ys, c.y, c.y + c.h - h, h)
        const b = snap({ x: pick(xs, c.x, c.x + c.w - w, w), y, w, h })
        if (b && inside(b) && ok(b) && placed.every((o) => !overlaps(o, b, g, gutter)) && !(art && hitsPhoto(p, b, art.box, g, gutter))) return b
      }
      return undefined
    }
    const commit = (b: Box) => {
      placed.push(b)
      xs.push(b.x, b.x + b.w)
      ys.push(b.y, b.y + b.h)
    }

    let photo: Box | undefined
    if (art) {
      // Fixed art: its edges are lines to snap to; the text keeps clear of its ink, not its box.
      photo = art.box
      xs.push(photo.x, photo.x + photo.w)
      ys.push(photo.y, photo.y + photo.h)
    } else {
      const area = p.imageShare * c.w * c.h * between(0.7, 1.3)
      const aspect = Math.min(hi, Math.max(lo, p.photoAspect * 2 ** between(-0.9, 0.9)))
      const pw = Math.min(c.w, Math.sqrt(area * aspect))
      const ph = Math.min(c.h, pw / aspect)
      photo = land(pw, ph)
      if (!photo) continue
      commit(photo)
    }
    const layout: Layout = { boxes: { photo }, titleSize: 0, solver: 'free' }

    if (present.head) {
      const w = between(0.2, 1) * c.w
      const heads = placeHeads(p, 0, 0, w)
      if (!heads.length) continue
      const head = heads[Math.floor(rand() * heads.length)]
      const box = land(w, head.box.h)
      if (!box) continue
      commit(box)
      layout.boxes.head = box
      layout.titleSize = head.titleSize
      if (head.shape !== 'line') layout.head = head.shape
    }
    if (present.body) {
      const w = between(0.3, 0.8) * c.w
      const body = placeBody(p, 0, 0, w)
      const head = layout.boxes.head
      // Title first: below the head, or beside it on the right.
      const after = (b: Box) => !head || (b.y >= head.y - 0.5 && (b.y >= head.y + head.h || b.x >= head.x - 0.5))
      const box = land(body.w, body.h, false, after)
      if (!box) continue
      commit(box)
      layout.boxes.body = box
    }
    if (present.meta) {
      const w = Math.min(c.w, metaWidth(p) * between(1, 1.6))
      const meta = placeMeta(p, 0, 0, w)
      const box = land(w, meta.h, true)
      if (!box) continue
      layout.boxes.meta = box
    }
    out.push(layout)
  }
  return out
}

function nearest(lines: number[], v: number, thr: number): number | undefined {
  let best: number | undefined
  let bestD = thr
  for (const l of lines) {
    const d = Math.abs(l - v)
    if (d <= bestD) {
      best = l
      bestD = d
    }
  }
  return best
}
