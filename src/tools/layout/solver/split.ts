import { bodyMinWidth, contentBox, hitsPhoto, metaHeight, overlaps, presentRoles, roleSizes } from './geometry'
import { fitPhoto, placeBody, placeHeads } from './place'
import type { Box, HeadShape, Layout, LayoutProblem } from './types'

const RATIOS = [1 / 2, 1 / 3, 2 / 3, 0.382, 0.618]
const MAX_DEPTH = 3
const MAX_LEAVES = 4

interface Leaf extends Box { depth: number }

/**
 * The content box cut recursively (depth ≤ 3, 2–4 leaves) at fixed ratios: a cut across is one gutter
 * wide, a cut down two. The photo takes one leaf, the text block (head over body) another, from its
 * top-left; the other leaves are whitespace. Meta sits on the bottom margin line under the text block,
 * or on the top one when the bottom is taken.
 */
export function splitCandidates(p: LayoutProblem): Layout[] {
  if (p.art) return splitAroundArt(p)
  const c = contentBox(p)
  const { gutter, space } = roleSizes(p)
  const present = presentRoles(p)
  const hasText = present.head || present.body
  const minSide = 2 * space

  const partitions = new Map<string, Leaf[]>()
  const grow = (leaves: Leaf[]) => {
    const key = leaves
      .map((l) => `${Math.round(l.x)},${Math.round(l.y)},${Math.round(l.w)},${Math.round(l.h)}`)
      .sort()
      .join(';')
    if (partitions.has(key)) return
    partitions.set(key, leaves)
    if (leaves.length >= MAX_LEAVES) return
    leaves.forEach((leaf, i) => {
      if (leaf.depth >= MAX_DEPTH) return
      for (const r of RATIOS) {
        const rest = leaves.filter((_, j) => j !== i)
        const wA = (leaf.w - gutter) * r
        const hA = (leaf.h - space) * r
        if (wA >= minSide && leaf.w - gutter - wA >= minSide) {
          grow([...rest,
            { x: leaf.x, y: leaf.y, w: wA, h: leaf.h, depth: leaf.depth + 1 },
            { x: leaf.x + wA + gutter, y: leaf.y, w: leaf.w - gutter - wA, h: leaf.h, depth: leaf.depth + 1 }])
        }
        if (hA >= minSide && leaf.h - space - hA >= minSide) {
          grow([...rest,
            { x: leaf.x, y: leaf.y, w: leaf.w, h: hA, depth: leaf.depth + 1 },
            { x: leaf.x, y: leaf.y + hA + space, w: leaf.w, h: leaf.h - space - hA, depth: leaf.depth + 1 }])
        }
      }
    })
  }
  grow([{ ...c, depth: 0 }])

  const mh = present.meta ? metaHeight(p) : 0
  const target = p.imageShare * c.w * c.h
  const minText = present.body ? bodyMinWidth(p) : 0
  // Leaves repeat the same few widths: the heads and the body for a width are worked out once.
  const headsByWidth = new Map<number, { box: Box; titleSize: number; shape: HeadShape }[]>()
  const bodyByWidth = new Map<number, Box>()
  const out: Layout[] = []
  // Different partitions often leave the same photo leaf and text leaf: one candidate each.
  const seen = new Set<string>()
  for (const leaves of partitions.values()) {
    if (leaves.length < (hasText ? 2 : 1)) continue
    for (let pi = 0; pi < leaves.length; pi += 1) {
      const photo = fitPhoto(p, leaves[pi])
      // Like grid: only photo boxes within half the target area either way.
      if (Math.abs(photo.w * photo.h - target) > 0.5 * target) continue
      for (let ti = 0; ti < leaves.length; ti += 1) {
        if (hasText ? ti === pi : ti !== pi) continue
        const leaf = leaves[ti]
        if (leaf.w < minText - 0.5) continue
        const key = [photo.x, photo.y, photo.w, photo.h, leaf.x, leaf.y, leaf.w, leaf.h].map((v) => Math.round(v)).join(',')
        if (seen.has(key)) continue
        seen.add(key)
        let shaped = headsByWidth.get(leaf.w)
        if (present.head && !shaped) headsByWidth.set(leaf.w, (shaped = placeHeads(p, 0, 0, leaf.w)))
        const heads = shaped ? shaped.map((h) => ({ ...h, box: { ...h.box, x: leaf.x, y: leaf.y } })) : [undefined]
        for (const head of heads) {
          const layout: Layout = { boxes: { photo }, titleSize: 0, solver: 'split' }
          const block: Box[] = [photo]
          let y = leaf.y
          if (head) {
            layout.boxes.head = head.box
            layout.titleSize = head.titleSize
            if (head.shape !== 'line') layout.head = head.shape
            y += head.box.h + space
          }
          if (present.body) {
            let body = bodyByWidth.get(leaf.w)
            if (!body) bodyByWidth.set(leaf.w, (body = placeBody(p, 0, 0, leaf.w)))
            layout.boxes.body = { ...body, x: leaf.x, y }
          }
          const text = [layout.boxes.head, layout.boxes.body].filter((b): b is Box => !!b)
          if (text.some((b) => b.y + b.h > leaf.y + leaf.h + 0.5)) continue
          block.push(...text)
          if (mh) {
            const x = hasText ? leaf.x : c.x
            const w = hasText ? leaf.w : c.w
            const meta = [c.y + c.h - mh, c.y]
              .map((my) => ({ x, y: my, w, h: mh }))
              .find((m) => block.every((b) => !overlaps(m, b, space, gutter)))
            if (!meta) continue
            layout.boxes.meta = meta
          }
          out.push(layout)
        }
      }
    }
  }
  return out
}

/**
 * Fixed art cuts the content box into the bands around it (above, below, left, right; a cut is two
 * gutters down or one across). The head takes the top-left of one band; the body the top-left of the
 * same band under it, or of a later band (below, or to the right); meta a margin line clear of both.
 */
function splitAroundArt(p: LayoutProblem): Layout[] {
  const art = p.art!
  const c = contentBox(p)
  const { gutter, space } = roleSizes(p)
  const present = presentRoles(p)
  const a = art.box
  const bands: Box[] = [
    { x: c.x, y: c.y, w: c.w, h: a.y - space - c.y },
    { x: c.x, y: c.y, w: a.x - gutter - c.x, h: c.h },
    { x: a.x + a.w + gutter, y: c.y, w: c.x + c.w - (a.x + a.w + gutter), h: c.h },
    { x: c.x, y: a.y + a.h + space, w: c.w, h: c.y + c.h - (a.y + a.h + space) },
  ].filter((b) => b.w > 0 && b.h > 0)
  const mh = present.meta ? metaHeight(p) : 0
  const minText = present.body ? bodyMinWidth(p) : 0
  const fits = (b: Box, band: Box) => b.x + b.w <= band.x + band.w + 0.5 && b.y + b.h <= band.y + band.h + 0.5
  const out: Layout[] = []
  for (const [hi, hb] of bands.entries()) {
    const heads: ({ box: Box; titleSize: number; shape: HeadShape } | undefined)[] = present.head ? placeHeads(p, hb.x, hb.y, hb.w) : [undefined]
    for (const head of heads) {
      if (head && (!fits(head.box, hb) || hitsPhoto(p, head.box, a, space, gutter))) continue
      // The body in the head's band under it, or at the top of a band that reads after it.
      const bodies: (Box | undefined)[] = []
      if (!present.body) bodies.push(undefined)
      else {
        for (const [bi, bb] of bands.entries()) {
          if (bb.w < minText - 0.5) continue
          const y = bi === hi && head ? head.box.y + head.box.h + space : bb.y
          if (bi !== hi && head && !(bb.y >= head.box.y + head.box.h || bb.x >= head.box.x + head.box.w)) continue
          const body = placeBody(p, bb.x, y, bb.w)
          if (fits(body, bb) && !hitsPhoto(p, body, a, space, gutter) && !(head && overlaps(head.box, body, space, gutter))) bodies.push(body)
        }
      }
      for (const body of bodies) {
        const layout: Layout = { boxes: { photo: a }, titleSize: head?.titleSize ?? 0, solver: 'split' }
        if (head) {
          layout.boxes.head = head.box
          if (head.shape !== 'line') layout.head = head.shape
        }
        if (body) layout.boxes.body = body
        const text = [layout.boxes.head, layout.boxes.body].filter((b): b is Box => !!b)
        if (mh) {
          const x = text[0]?.x ?? c.x
          const w = Math.max(...text.map((b) => b.x + b.w), x + 1) - x
          const meta = [c.y + c.h - mh, c.y]
            .map((my) => ({ x, y: my, w, h: mh }))
            .find((m) => !hitsPhoto(p, m, a, space, gutter) && text.every((b) => !overlaps(m, b, space, gutter)))
          if (!meta) continue
          layout.boxes.meta = meta
        }
        out.push(layout)
      }
    }
  }
  return out
}
