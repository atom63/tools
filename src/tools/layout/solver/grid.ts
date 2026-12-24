import { bodyHeight, bodyMeasure, contentBox, headOptions, hitsPhoto, metaHeight, overlaps, pageGrid, photoAspectRange, presentRoles, roleSizes } from './geometry'
import type { Box, HeadShape, Layout, LayoutProblem } from './types'

/** Photo boxes tried per position (full width, flush left, flush right, inside) per solve. */
const PHOTOS_PER_POSITION = 11

/**
 * Every edge on a grid line (pageGrid: the mobile grid's column lines, the baseline grid's row lines).
 * The photo spans a block of cells; head and body stack in one column span from a row line, the body
 * on the first baseline a space below the head; meta sits on the top or bottom margin line.
 */
export function gridCandidates(p: LayoutProblem): Layout[] {
  const c = contentBox(p)
  const { gutter: g, space } = roleSizes(p)
  const [lo, hi] = photoAspectRange(p)
  const present = presentRoles(p)
  const grid = pageGrid(p)
  if (grid.unitW <= 0 || grid.rowH <= 0) return []
  const { lines, units, lead, colX, rowY, spanW, spanH } = grid
  // Column spans: from one grid line to a later one.
  const spans: [number, number][] = []
  for (const a of lines) for (const b of lines) if (b > a) spans.push([a, b])
  // The body's offset below a head of height hh: the first baseline a space below it.
  const bodyOffset = (hh: number) => (hh ? Math.ceil((hh + space) / lead - 1e-6) * lead : 0)
  const target = p.imageShare * c.w * c.h

  interface Photo extends Box { r0: number; r1: number }
  const byPosition = new Map<string, Photo[]>()
  // Fixed art: no photo boxes to try.
  for (const [a, b] of p.art ? [] : spans) {
    {
      for (let r0 = 0; r0 < p.rows; r0 += 1) {
        for (let r1 = r0 + 1; r1 <= p.rows; r1 += 1) {
          const box = { x: colX(a), y: rowY(r0), w: spanW(a, b), h: spanH(r0, r1), r0, r1 }
          const aspect = box.w / box.h
          if (aspect < lo || aspect > hi) continue
          if (Math.abs(box.w * box.h - target) > 0.5 * target) continue
          const key = `${a === 0}|${b === units}`
          const group = byPosition.get(key)
          if (group) group.push(box)
          else byPosition.set(key, [box])
        }
      }
    }
  }

  // Per position, keep the photo boxes nearest the target area: room beside the photo survives the cut,
  // and the solve stays fast at 12 × 16.
  // Fixed art is the one photo box; the text is solved around its ink.
  const photos: Photo[] = p.art ? [{ ...p.art.box, r0: -1, r1: -1 }] : []
  for (const group of byPosition.values()) {
    group.sort((a, b) => Math.abs(a.w * a.h - target) - Math.abs(b.w * b.h - target))
    photos.push(...group.slice(0, PHOTOS_PER_POSITION))
  }

  // Text stacks: head over body in one column span, from a row line.
  interface Stack { head?: Box; body?: Box; titleSize: number; shape?: HeadShape; box: Box; a: number; r: number; last: boolean }
  const stacks: Stack[] = []
  if (present.head || present.body) {
    for (const [a, b] of spans) {
      {
        const w = spanW(a, b)
        const heads = present.head ? headOptions(p, w) : [{ shape: 'line' as HeadShape, titleSize: 0, h: 0 }]
        const bw = Math.min(w, bodyMeasure(p))
        const bh = present.body ? bodyHeight(p, bw) : 0
        for (const { shape, titleSize, h: hh } of heads) {
          const total = bh ? bodyOffset(hh) + bh : hh
          for (let r = 0; r < p.rows; r += 1) {
            const y = rowY(r)
            if (y + total > c.y + c.h + 0.5) break
            const last = r + 1 >= p.rows || rowY(r + 1) + total > c.y + c.h + 0.5
            const stack: Stack = { titleSize, a, r, last, box: { x: colX(a), y, w, h: total } }
            if (hh) stack.head = { x: colX(a), y, w, h: hh }
            if (shape !== 'line') stack.shape = shape
            if (bh) stack.body = { x: colX(a), y: y + bodyOffset(hh), w: bw, h: bh }
            stacks.push(stack)
          }
        }
      }
    }
  } else {
    stacks.push({ titleSize: 0, a: 0, r: 0, last: true, box: { x: c.x, y: c.y, w: 0, h: 0 } })
  }
  const empty = !present.head && !present.body

  const mh = present.meta ? metaHeight(p) : 0
  const mw = present.meta ? p.measure.width(p.text.meta, roleSizes(p).meta, false) : 0
  // A meta block spans from a line to the nearest line that holds it.
  const metaEnd = (a: number) => lines.find((b) => b > a && spanW(a, b) >= mw)
  const metaRight = [...lines].reverse().find((a) => a < units && spanW(a, units) >= mw) ?? 0

  // Around fixed art the head and the body may also sit apart (title above the art, body below), each on
  // its own row line: one stack rarely fits beside centred art. Pairs are kept to the clear ones.
  interface Group { stack: Stack; parts: Box[] }
  const groups: Group[] = stacks.map((stack) => ({ stack, parts: [stack.box] }))
  if (p.art && present.head && present.body) {
    const photo = p.art.box
    const clear = (box: Box) => !hitsPhoto(p, box, photo, space, g)
    const heads: Stack[] = []
    const bodies: Stack[] = []
    for (const [a, b] of spans) {
      {
        const w = spanW(a, b)
        const bw = Math.min(w, bodyMeasure(p))
        const bh = bodyHeight(p, bw)
        for (let r = 0; r < p.rows; r += 1) {
          const y = rowY(r)
          const lastFor = (h: number) => r + 1 >= p.rows || rowY(r + 1) + h > c.y + c.h + 0.5
          for (const { shape, titleSize, h: hh } of headOptions(p, w)) {
            if (y + hh > c.y + c.h + 0.5) continue
            const head = { x: colX(a), y, w, h: hh }
            if (!clear(head)) continue
            const stack: Stack = { titleSize, a, r, last: lastFor(hh), box: head, head }
            if (shape !== 'line') stack.shape = shape
            heads.push(stack)
          }
          // The body hangs from a row line or sits on the bottom margin.
          for (const by of [y, c.y + c.h - bh]) {
            if (by < y || by + bh > c.y + c.h + 0.5) continue
            const body = { x: colX(a), y: by, w: bw, h: bh }
            if (clear(body)) bodies.push({ titleSize: 0, a, r, last: by !== y, box: body, body })
          }
        }
      }
    }
    for (const head of heads) {
      for (const body of bodies) {
        if (overlaps(head.box, body.box, space, g)) continue
        // Reading order: the body below the head, or beside it in a later column.
        if (body.box.y < head.box.y + head.box.h && body.box.x < head.box.x + head.box.w) continue
        const x = Math.min(head.box.x, body.box.x)
        const y = Math.min(head.box.y, body.box.y)
        const box = { x, y, w: Math.max(head.box.x + head.box.w, body.box.x + body.box.w) - x, h: Math.max(head.box.y + head.box.h, body.box.y + body.box.h) - y }
        const stack: Stack = { titleSize: head.titleSize, a: head.a, r: head.r, last: body.last, box, head: head.head, body: body.body }
        if (head.shape) stack.shape = head.shape
        groups.push({ stack, parts: [head.box, body.box] })
      }
    }
  }

  const out: Layout[] = []
  for (const { r0, r1, ...photo } of photos) {
    for (const { stack, parts } of groups) {
      // The text block starts on a line something else already draws: the top margin, the photo's top, the
      // row under the photo, or as low as it fits. Other rows only lose alignment, and at 12 × 16 they are
      // most of the candidates.
      if (!p.art && !empty && !(stack.r === 0 || stack.r === r0 || stack.r === r1 || stack.last)) continue
      if (!empty && parts.some((part) => hitsPhoto(p, part, photo, space, g))) continue
      const base: Layout = { boxes: { photo }, titleSize: stack.titleSize, solver: 'grid' }
      if (stack.shape) base.head = stack.shape
      if (stack.head) base.boxes.head = stack.head
      if (stack.body) base.boxes.body = stack.body
      if (!mh) {
        out.push(base)
        continue
      }
      for (const y of [c.y + c.h - mh, c.y]) {
        for (const a of new Set([stack.a, 0, metaRight])) {
          const end = metaEnd(a)
          if (end === undefined) continue
          const meta = { x: colX(a), y, w: spanW(a, end), h: mh }
          if (hitsPhoto(p, meta, photo, space, g) || (!empty && parts.some((part) => overlaps(meta, part, space, g)))) continue
          out.push({ ...base, boxes: { ...base.boxes, meta } })
          break
        }
      }
    }
  }
  return out
}
