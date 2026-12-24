import { bodyHeight, bodyMeasure, bodyWidth, contentBox, headHeight, hitsPhoto, metaHeight, photoAspectRange, presentRoles, rawTitleSize, roleSizes } from './geometry'
import type { Layout, LayoutProblem } from './types'

/**
 * Photo on top (full content width), then head, then body, with meta on the bottom margin line.
 * The photo takes the height left, narrowed or shortened to stay within [0.5p, 2p]. Text too wide for
 * the content width (a long subtitle or meta, an unbreakable word in the body) is set smaller to fit.
 */
/** Subtitle, meta and body sizes shrunk so a long line or an unbreakable word fits the content width. */
function fittedSizes(p: LayoutProblem) {
  const c = contentBox(p)
  const r = roleSizes(p)
  const fitLine = (text: string, size: number) => {
    const w = text ? p.measure.width(text, size, false) : 0
    return w > c.w ? size * (c.w / w) * 0.999 : size
  }
  const sizes: NonNullable<Layout['sizes']> = {}
  const subtitle = fitLine(p.text.subtitle, r.subtitle)
  const meta = fitLine(p.text.meta, r.meta)
  const bw = Math.min(c.w, bodyMeasure(p))
  const widest = presentRoles(p).body ? bodyWidth(p, bw) : 0
  const body = widest > bw ? r.body * (bw / widest) * 0.999 : r.body
  if (subtitle !== r.subtitle) sizes.subtitle = subtitle
  if (meta !== r.meta) sizes.meta = meta
  if (body !== r.body) sizes.body = body
  return { sizes, subtitle, meta, body, bw }
}

export function fallbackLayout(p: LayoutProblem): Layout {
  if (p.art) return fallbackAroundArt(p)
  const c = contentBox(p)
  const r = roleSizes(p)
  const g = r.space
  const present = presentRoles(p)
  const titleSize = rawTitleSize(p, c.w)
  const { sizes, subtitle, meta, body, bw } = fittedSizes(p)
  const hh = present.head ? headHeight(p, titleSize, subtitle, c.w) : 0
  const bh = present.body ? bodyHeight(p, bw, body) : 0
  const mh = present.meta ? metaHeight(p, meta) : 0
  const below = (hh ? hh + g : 0) + (bh ? bh + g : 0) + (mh ? mh + g : 0)
  let h = Math.max(1, c.h - below)
  let w = c.w
  const [lo, hi] = photoAspectRange(p)
  if (w / h > hi) w = hi * h
  if (w / h < lo) h = w / lo
  const layout: Layout = { boxes: { photo: { x: c.x, y: c.y, w, h } }, titleSize, solver: 'fallback' }
  if (Object.keys(sizes).length) layout.sizes = sizes
  let y = c.y + h + g
  if (hh) {
    layout.boxes.head = { x: c.x, y, w: c.w, h: hh }
    y += hh + g
  }
  if (bh) layout.boxes.body = { x: c.x, y, w: bw, h: bh }
  if (mh) layout.boxes.meta = { x: c.x, y: c.y + c.h - mh, w: c.w, h: mh }
  return layout
}

/**
 * Fixed art: the head across the top margin line (the title shrunk to the room above the art), the
 * body and meta on the bottom margin line. Text that still reaches the art's ink is marked `over` and
 * drawn with a halo.
 */
function fallbackAroundArt(p: LayoutProblem): Layout {
  const art = p.art!
  const c = contentBox(p)
  const r = roleSizes(p)
  const present = presentRoles(p)
  const room = Math.max(0, art.box.y - r.space - c.y)
  const { sizes, subtitle, meta, body, bw } = fittedSizes(p)
  let titleSize = rawTitleSize(p, c.w)
  let hh = present.head ? headHeight(p, titleSize, subtitle, c.w) : 0
  if (p.text.title && hh > room) {
    // The title carries most of the head's height: scale it by the share that fits, not below titleMin.
    titleSize = Math.max(r.titleMin, titleSize * (room / hh))
    hh = headHeight(p, titleSize, subtitle, c.w)
  }
  const layout: Layout = { boxes: { photo: art.box }, titleSize, solver: 'fallback' }
  if (Object.keys(sizes).length) layout.sizes = sizes
  if (hh) layout.boxes.head = { x: c.x, y: c.y, w: c.w, h: hh }
  const mh = present.meta ? metaHeight(p, meta) : 0
  if (mh) layout.boxes.meta = { x: c.x, y: c.y + c.h - mh, w: c.w, h: mh }
  if (present.body) {
    const bh = bodyHeight(p, bw, body)
    layout.boxes.body = { x: c.x, y: c.y + c.h - (mh ? mh + r.space : 0) - bh, w: bw, h: bh }
  }
  const text = [layout.boxes.head, layout.boxes.body, layout.boxes.meta].filter((b): b is NonNullable<typeof b> => !!b)
  if (text.some((b) => hitsPhoto(p, b, art.box, r.space, r.gutter))) layout.over = true
  return layout
}
