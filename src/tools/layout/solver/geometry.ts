import type { Box, HeadShape, Layout, LayoutProblem } from './types'
import { breakStrength } from '../phrases'

export function roleSizes(p: LayoutProblem) {
  const s = Math.min(p.width, p.height)
  const t = p.textSize * s
  return {
    body: t,
    subtitle: 1.6 * t,
    meta: 0.8 * t,
    titleMin: 3 * t,
    titleMax: 0.14 * s,
    gutter: Math.round(0.02 * s),
    /** Least gap between two stacked elements: twice the gutter, so it reads wider than a line gap inside one. Side by side, one gutter. */
    space: 2 * Math.round(0.02 * s),
    headGap: 0.5 * t,
  }
}

export function contentBox(p: LayoutProblem): Box {
  return { x: p.margin, y: p.margin, w: p.width - 2 * p.margin, h: p.height - 2 * p.margin }
}

/** Body leading in body sizes, before the baseline grid fits it to the content height. */
export const LEADING = 1.5
/** Gerstner's mobile grid: column counts that divide 12 share one 12-unit grid. */
const UNITS = 12
const MOBILE = [2, 3, 4, 6]

export interface PageGrid {
  /** Unit columns; a column of the chosen count spans several units and the gutters between them. */
  units: number
  /** Unit lines (0..units) a block may start or end on: every line of the chosen count and of 2, 3, 4 and 6 columns. */
  lines: number[]
  /** Lines of the chosen column count only (the grid as shown). */
  columnLines: number[]
  unitW: number
  gutter: number
  /** The baseline step: body leading, fitted so rows × module + gutters fill the content height exactly. */
  lead: number
  /** Lines per row module; the gutter between rows is one line. */
  rowLines: number
  rowH: number
  colX(line: number): number
  spanW(a: number, b: number): number
  rowY(row: number): number
  spanH(r0: number, r1: number): number
}

const gridMemo = new WeakMap<object, Map<string, PageGrid>>()

/**
 * The page grid (Gerstner, Müller-Brockmann). Across: when the column count divides 12, a 12-unit
 * mobile grid whose lines include those of 2, 3, 4 and 6 columns, so blocks on a 6-column and a
 * 4-column measure still share lines; otherwise the plain column grid. Down: a baseline grid. A row
 * module is a whole number of body lines and the row gutter is one line, the leading fitted (within a
 * few per cent of 1.5) so the rows fill the content height; every row line is a baseline.
 */
export function pageGrid(p: LayoutProblem): PageGrid {
  let memo = gridMemo.get(p.measure)
  if (!memo) gridMemo.set(p.measure, (memo = new Map()))
  const key = `${p.width}|${p.height}|${p.margin}|${p.columns}|${p.rows}|${p.textSize}`
  let grid = memo.get(key)
  if (!grid) {
    if (memo.size > 256) memo.clear()
    memo.set(key, (grid = computeGrid(p)))
  }
  return grid
}

function computeGrid(p: LayoutProblem): PageGrid {
  const c = contentBox(p)
  const { gutter, body } = roleSizes(p)
  const mobile = p.columns >= 2 && UNITS % p.columns === 0
  const units = mobile ? UNITS : p.columns
  const unitW = (c.w - (units - 1) * gutter) / units
  const every = (count: number) => Array.from({ length: count + 1 }, (_, i) => (i * units) / count)
  const columnLines = every(p.columns)
  const lines = mobile ? [...new Set([...columnLines, ...MOBILE.flatMap(every)])].sort((a, b) => a - b) : columnLines
  // Rows × (module + 1 gutter line) − 1 gutter line = the content height, in lines.
  const target = LEADING * body
  const rowLines = Math.max(1, Math.ceil((c.h + target) / (p.rows * target)) - 1)
  const lead = c.h / (p.rows * (rowLines + 1) - 1)
  const colX = (line: number) => c.x + line * (unitW + gutter)
  const rowY = (row: number) => c.y + row * (rowLines + 1) * lead
  return {
    units,
    lines,
    columnLines,
    unitW,
    gutter,
    lead,
    rowLines,
    rowH: rowLines * lead,
    colX,
    spanW: (a, b) => colX(b) - gutter - colX(a),
    rowY,
    spanH: (r0, r1) => rowY(r1) - lead - rowY(r0),
  }
}

/** Body leading in body sizes on this page's baseline grid. */
export function leadFactor(p: LayoutProblem): number {
  return pageGrid(p).lead / roleSizes(p).body
}

/** The first baseline-grid line at or below y. */
export function snapToBaseline(p: LayoutProblem, y: number): number {
  const c = contentBox(p)
  const { lead } = pageGrid(p)
  return c.y + Math.ceil((y - c.y) / lead - 1e-6) * lead
}

/** A break after one of these, or at a space, reads as a natural line end. */
const BREAK_AFTER = new Set([...'，。：；、！？,.:;!?)）」』'])
const LATIN = /[A-Za-z0-9]/
/** Two title lines only when they set the title this much larger than one line. */
const TWO_LINE_GAIN = 1.25
/** A break that is not after punctuation or a space keeps at least this many characters per line. */
const MIN_LINE_CHARS = 4

/**
 * The title as one or two lines for this head width: two when that sets it at least 1.25 × larger
 * (and one line is below titleMax). The break goes after punctuation or at a space when one gives two
 * lines; otherwise between two words (never inside one; breaks both segmenters mark first), as balanced as possible.
 */
export function titleLines(p: LayoutProblem, width: number): string[] {
  const t = p.text.title
  if (!t) return []
  let memo = titleMemo.get(p.measure)
  if (!memo) titleMemo.set(p.measure, (memo = new Map()))
  const key = `${roleSizes(p).titleMax}|${width}|${t}`
  let lines = memo.get(key)
  if (!lines) {
    if (memo.size > 4096) memo.clear()
    memo.set(key, (lines = breakTitle(p, t, width)))
  }
  return lines
}

/** Title breaks per measure (one per solve), keyed by titleMax, width and title. */
const titleMemo = new WeakMap<object, Map<string, string[]>>()

function breakTitle(p: LayoutProblem, t: string, width: number): string[] {
  const max = roleSizes(p).titleMax
  const size = (lines: string[]) => Math.min(width / Math.max(...lines.map((l) => p.measure.width(l, 1, true))), max)
  const one = size([t])
  if (one >= max - 1e-6) return [t]
  const chars = [...t]
  const natural: string[][] = []
  const strong: string[][] = []
  const weak: string[][] = []
  for (let i = 1; i < chars.length; i += 1) {
    const before = chars[i - 1]
    const after = chars[i]
    const a = chars.slice(0, i).join('').trimEnd()
    const b = chars.slice(i).join('').trimStart()
    if (!a || !b) continue
    if (before === ' ' || BREAK_AFTER.has(before)) natural.push([a, b])
    else if (after !== ' ' && !(LATIN.test(before) && LATIN.test(after)) && i >= MIN_LINE_CHARS && chars.length - i >= MIN_LINE_CHARS) {
      const strength = breakStrength(t, i)
      if (strength === 2) strong.push([a, b])
      else if (strength >= 1) weak.push([a, b])
    }
  }
  const best = (options: string[][]) => options.reduce<string[] | undefined>((acc, o) => (!acc || size(o) > size(acc) ? o : acc), undefined)
  for (const options of [natural, strong, weak]) {
    const pick = best(options)
    if (pick && size(pick) >= TWO_LINE_GAIN * one) return pick
  }
  return [t]
}

/** Title size that fills the head width, capped at titleMax, without the titleMin floor. */
export function rawTitleSize(p: LayoutProblem, headWidth: number): number {
  if (!p.text.title) return 0
  const unit = Math.max(...titleLines(p, headWidth).map((line) => p.measure.width(line, 1, true)))
  if (unit <= 0) return 0
  return Math.min(headWidth / unit, roleSizes(p).titleMax)
}

/** 0 when there is no title or the title would fall below titleMin. */
export function fitTitleSize(p: LayoutProblem, headWidth: number): number {
  const size = rawTitleSize(p, headWidth)
  return size >= roleSizes(p).titleMin ? size : 0
}

/** Role sizes with the layout's own overrides (the fallback's shrunk text). */
export function sizesFor(p: LayoutProblem, layout: Layout) {
  return { ...roleSizes(p), ...layout.sizes }
}

export function headHeight(p: LayoutProblem, titleSize: number, subtitleSize = roleSizes(p).subtitle, width = Infinity): number {
  const r = roleSizes(p)
  const title = p.text.title ? 1.15 * titleSize * (width === Infinity ? 1 : titleLines(p, width).length) : 0
  const subtitle = p.text.subtitle ? 1.3 * subtitleSize : 0
  const gap = p.text.title && p.text.subtitle ? r.headGap : 0
  return title + gap + subtitle
}

export function bodyLines(p: LayoutProblem, width: number, size = roleSizes(p).body): string[] {
  if (!p.text.body) return []
  return p.measure.wrap(p.text.body, size, width)
}

export function bodyHeight(p: LayoutProblem, width: number, size = roleSizes(p).body): number {
  return bodyLines(p, width, size).length * leadFactor(p) * size
}

/** Widest wrapped body line: wider than the box when one word cannot break. */
export function bodyWidth(p: LayoutProblem, width: number, size = roleSizes(p).body): number {
  return Math.max(0, ...bodyLines(p, width, size).map((line) => p.measure.width(line, size, false)))
}

export function metaHeight(p: LayoutProblem, size = roleSizes(p).meta): number {
  return p.text.meta ? 1.3 * size : 0
}

/** True when the boxes are closer than `gapX` across and `gap` down (0.5 px tolerance). */
export function overlaps(a: Box, b: Box, gap: number, gapX = gap): boolean {
  const t = 0.5
  return a.x < b.x + b.w + gapX - t && b.x < a.x + a.w + gapX - t && a.y < b.y + b.h + gap - t && b.y < a.y + a.h + gap - t
}

/** True when a text box is too close to the photo, or to fixed art's ink (by its own test). */
export function hitsPhoto(p: LayoutProblem, box: Box, photo: Box, gap: number, gapX = gap): boolean {
  if (p.art) return p.art.clear ? !p.art.clear(box, gap, gapX) : false
  return overlaps(box, photo, gap, gapX)
}

/** Which roles have content. */
export function presentRoles(p: LayoutProblem) {
  return {
    photo: true,
    head: Boolean(p.text.title || p.text.subtitle),
    body: Boolean(p.text.body),
    meta: Boolean(p.text.meta),
  }
}

/** Longest body line, in body-size ems (CJK characters). */
export const MEASURE = 30

export function bodyMeasure(p: LayoutProblem, size = roleSizes(p).body): number {
  return MEASURE * size
}

/** Shortest body line, in body-size ems, unless the whole body is shorter. */
export const MIN_MEASURE = 12

export function bodyMinWidth(p: LayoutProblem, size = roleSizes(p).body): number {
  return Math.min(MIN_MEASURE * size, p.measure.width(p.text.body, size, false))
}

/** Subject padding: the crop keeps a little room around the subject. */
const SUBJECT_PAD = 1.1

/**
 * Photo box aspects allowed: within [0.5p, 2p] of the photo, and never so far that the crop (centred
 * on the subject) cuts into the subject. Narrower than the photo crops the sides, wider crops top and
 * bottom.
 */
export function photoAspectRange(p: LayoutProblem): [number, number] {
  const a = p.photoAspect
  const sw = Math.min(1, (p.subjectSize?.w ?? 0) * SUBJECT_PAD)
  const sh = Math.min(1, (p.subjectSize?.h ?? 0) * SUBJECT_PAD)
  return [Math.max(0.5 * a, a * sw), Math.min(2 * a, sh > 0 ? a / sh : Infinity)]
}

/** The second stagger piece's size, as a share of the first. */
export const STAGGER = 0.58
/** Where the second stagger piece's line box starts, in first-piece sizes from the head's top. */
const STAGGER_DROP = 0.62
/** Vertical titles: the step from one character to the next, in title sizes. */
export const VERTICAL_PITCH = 1.08
const HAN_ONLY = /^[\u3400-\u9fff\uf900-\ufaff]+$/u

/** The two pieces of a staggered title: after punctuation or a space when one splits it, else at the word break nearest the middle. */
export function staggerPieces(title: string): [string, string] | undefined {
  const chars = [...title.trim()]
  if (chars.length < 2) return undefined
  for (let i = chars.length - 1; i >= 1; i -= 1) {
    const before = chars[i - 1]
    if (before === ' ' || BREAK_AFTER.has(before)) {
      const a = chars.slice(0, i).join('').trimEnd()
      const b = chars.slice(i).join('').trim()
      if (a && b) return [a, b]
    }
  }
  if (chars.some((ch, i) => i > 0 && LATIN.test(ch) && LATIN.test(chars[i - 1]))) {
    // A Latin word never breaks inside; without a space the title does not stagger.
    if (!chars.includes(' ')) return undefined
  }
  // Between words, near the middle: each step of break strength is worth 1.5 characters of balance. One word alone does not stagger.
  const half = Math.ceil(chars.length / 2)
  const text = title.trim()
  let cut = 0
  let best = Infinity
  for (let i = 1; i < chars.length; i += 1) {
    if (LATIN.test(chars[i - 1]) && LATIN.test(chars[i])) continue
    const strength = breakStrength(text, i)
    const cost = Math.abs(i - half) + 1.5 * (2 - strength)
    if (strength >= 1 && cost < best) [cut, best] = [i, cost]
  }
  if (!cut) return undefined
  return [chars.slice(0, cut).join(''), chars.slice(cut).join('')]
}

/** The head shapes this title can take. */
export function headShapes(p: LayoutProblem): HeadShape[] {
  const t = p.text.title.trim()
  if (!t) return ['line']
  const shapes: HeadShape[] = ['line']
  if (staggerPieces(t)) shapes.push('stagger')
  const n = [...t].length
  if (n >= 2 && n <= 8 && HAN_ONLY.test(t)) shapes.push('vertical')
  return shapes
}

/** A piece of the head, relative to its top-left: a title line (or a vertical column) or the subtitle. */
export interface HeadPiece {
  text: string
  size: number
  x: number
  y: number
  w: number
  h: number
  role: 'title' | 'subtitle'
  /** Set top to bottom: a title one character per step, a subtitle turned a quarter clockwise. */
  vertical?: boolean
  /** The stagger's second piece, drawn in the accent. */
  accent?: boolean
}

export interface HeadSet {
  pieces: HeadPiece[]
  w: number
  h: number
}

function subtitleColumn(p: LayoutProblem, size: number): number {
  return p.text.subtitle ? roleSizes(p).headGap * 2 + 1.3 * size : 0
}

/** Title size that fills this head width in this shape, capped at titleMax, without the titleMin floor. */
export function rawHeadTitleSize(p: LayoutProblem, shape: HeadShape, width: number, subtitleSize = roleSizes(p).subtitle): number {
  const t = p.text.title
  if (!t) return 0
  const max = roleSizes(p).titleMax
  if (shape === 'line') return rawTitleSize(p, width)
  if (shape === 'stagger') {
    const pieces = staggerPieces(t)
    if (!pieces) return 0
    const unit = p.measure.width(pieces[0], 1, true) + STAGGER * p.measure.width(pieces[1], 1, true)
    return unit > 0 ? Math.min(width / unit, max) : 0
  }
  const widest = Math.max(...[...t].map((ch) => p.measure.width(ch, 1, true)))
  const room = width - subtitleColumn(p, subtitleSize)
  return widest > 0 && room > 0 ? Math.min(room / widest, max) : 0
}

/** 0 when there is no title, the shape does not suit it, or the title would fall below titleMin. */
export function fitHeadTitleSize(p: LayoutProblem, shape: HeadShape, width: number): number {
  if (!headShapes(p).includes(shape)) return 0
  const size = rawHeadTitleSize(p, shape, width)
  return size >= roleSizes(p).titleMin ? size : 0
}

/** Head sets per measure (one per solve): a solve asks for the same few thousand times. */
const headMemo = new WeakMap<object, Map<string, HeadSet>>()

/** Where every piece of the head sits for this shape, title size and width; w and h are what it covers. */
export function headSet(p: LayoutProblem, shape: HeadShape, titleSize: number, width: number, subtitleSize = roleSizes(p).subtitle): HeadSet {
  let memo = headMemo.get(p.measure)
  if (!memo) headMemo.set(p.measure, (memo = new Map()))
  const key = `${shape}|${titleSize}|${width}|${subtitleSize}|${p.textSize}|${p.width}|${p.height}|${p.text.title}|${p.text.subtitle}`
  let set = memo.get(key)
  if (!set) {
    if (memo.size > 4096) memo.clear()
    memo.set(key, (set = computeHeadSet(p, shape, titleSize, width, subtitleSize)))
  }
  return set
}

function computeHeadSet(p: LayoutProblem, shape: HeadShape, titleSize: number, width: number, subtitleSize = roleSizes(p).subtitle): HeadSet {
  const r = roleSizes(p)
  const pieces: HeadPiece[] = []
  const sub = p.text.subtitle
  const subW = sub ? p.measure.width(sub, subtitleSize, false) : 0
  const t = p.text.title
  let y = 0
  if (shape === 'vertical' && t) {
    const chars = [...t]
    const widest = Math.max(...chars.map((ch) => p.measure.width(ch, titleSize, true)))
    pieces.push({ text: t, size: titleSize, x: 0, y: 0, w: widest, h: chars.length * VERTICAL_PITCH * titleSize, role: 'title', vertical: true })
    if (sub) pieces.push({ text: sub, size: subtitleSize, x: widest + 2 * r.headGap, y: 0, w: 1.3 * subtitleSize, h: subW, role: 'subtitle', vertical: true })
  } else if (shape === 'stagger' && t) {
    const [a, b] = staggerPieces(t) ?? [t, '']
    const wa = p.measure.width(a, titleSize, true)
    const s2 = STAGGER * titleSize
    const wb = p.measure.width(b, s2, true)
    pieces.push({ text: a, size: titleSize, x: 0, y: 0, w: wa, h: 1.15 * titleSize, role: 'title' })
    pieces.push({ text: b, size: s2, x: wa, y: STAGGER_DROP * titleSize, w: wb, h: 1.15 * s2, role: 'title', accent: true })
    // Threaded under the first piece when it fits there; else under the whole title.
    const under = 1.15 * titleSize + r.headGap
    const bottom = STAGGER_DROP * titleSize + 1.15 * s2
    if (sub) pieces.push({ text: sub, size: subtitleSize, x: 0, y: subW <= wa ? under : bottom + r.headGap, w: subW, h: 1.3 * subtitleSize, role: 'subtitle' })
  } else {
    if (t) {
      for (const line of titleLines(p, width)) {
        pieces.push({ text: line, size: titleSize, x: 0, y, w: p.measure.width(line, titleSize, true), h: 1.15 * titleSize, role: 'title' })
        y += 1.15 * titleSize
      }
      if (sub) y += r.headGap
    }
    if (sub) pieces.push({ text: sub, size: subtitleSize, x: 0, y, w: subW, h: 1.3 * subtitleSize, role: 'subtitle' })
  }
  let w = 0
  let h = 0
  for (const piece of pieces) {
    w = Math.max(w, piece.x + piece.w)
    h = Math.max(h, piece.y + piece.h)
  }
  return { pieces, w, h }
}

/** Every head that fits this width: one per shape the title can take, with its title size and height. */
export function headOptions(p: LayoutProblem, width: number): { shape: HeadShape; titleSize: number; h: number }[] {
  const out: { shape: HeadShape; titleSize: number; h: number }[] = []
  for (const shape of headShapes(p)) {
    const titleSize = p.text.title ? fitHeadTitleSize(p, shape, width) : 0
    if (p.text.title && !titleSize) continue
    const set = headSet(p, shape, titleSize, width)
    if (set.w > width + 0.5) continue
    out.push({ shape, titleSize, h: set.h })
  }
  return out
}
