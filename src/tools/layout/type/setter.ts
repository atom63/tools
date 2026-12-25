import { noteMissing } from '../../missing'
import { getFace, type FaceName, type FaceGlyph } from '../face'
import { isSymbol, SYMBOL_CLASS, symbolGlyph, type SymbolLines } from './symbols'

/**
 * Measures and draws the runs of a type-only poster by their ink: the glyph outlines' bounds, never the
 * em box (docs/LAYOUT_OPTICAL.md). Coordinates are poster px on a page whose short side is 800; the
 * layer scales the result to the canvas.
 *
 * A run's origin is (x, alphabetic baseline) when it is horizontal. When it is vertical, the origin is
 * the column's left edge and its top. In a vertical run, Han and kana stand upright, one em per
 * character, and every other run of characters is turned a quarter clockwise.
 */
export type Role = 'title' | 'latin' | 'info' | 'date' | 'row'

export interface TypeRun {
  role: Role
  text: string
  face: FaceName
  size: number
  x: number
  y: number
  /** Extra space after every character, px. */
  tracking?: number
  vertical?: boolean
  outline?: boolean
  accent?: boolean
  /** The text behind another one (layered.ts): drawn in the back colour. */
  back?: boolean
  /** The text in front of this one takes a third colour where the two overlap (layered.ts). */
  crossed?: boolean
  /**
   * Horizontal scale of the glyphs and their advances (a condensed Song is .72): horizontal runs and the
   * upright characters of a vertical run. Turned pieces keep their width.
   */
  wide?: number
  /** Lines of one text block (a two-line subtitle) count as one element in the clearance check. */
  group?: string
  /**
   * What a symbol in the text is made to: a square Han character or the capitals. Read from the text and
   * the face when unset; a helper that measures part of a run passes the whole run's.
   */
  symbols?: 'han' | 'caps' | 'lower'
}

/** Ink relative to the run's origin, with the ink's centre and an area that weighs it. */
export interface Ink {
  l: number
  r: number
  t: number
  b: number
  cx: number
  cy: number
  n: number
}

const UPRIGHT = new RegExp(`[\\u3000-\\u9fff\\uff00-\\uffef\\u3040-\\u30ff\\u2190-\\u2199\\u25a0-\\u25ef\\u2605\\u2460-\\u2468${SYMBOL_CLASS}]`, 'u')
const HAN = /[\u3400-\u9fff\u3040-\u30ff]/u
const DESCENDERS = /[gjpqyQ,()]/g

export function outlineWidth(size: number) {
  return Math.max(1.5, size * 0.02)
}

type Context = { symbols: 'han' | 'caps' | 'lower'; vertical: boolean }

/** The context a run's symbols are made in, for a mark set beside the run. */
export function symbolContext(run: TypeRun) {
  return contextOf(run).symbols
}

/** What a run's symbols are made to: Han characters when the run holds any and its face has them, else the capitals. */
function contextOf(run: Pick<TypeRun, 'text' | 'face' | 'symbols' | 'vertical'>): Context {
  if (run.symbols) return { symbols: run.symbols, vertical: Boolean(run.vertical) }
  if (HAN.test(run.text) && getFace(run.face)?.glyph('国')) return { symbols: 'han', vertical: Boolean(run.vertical) }
  // Latin set mostly in lower case reads at its x-height, not at its capitals.
  const [lower, upper] = [run.text.match(/[a-z]/g)?.length ?? 0, run.text.match(/[A-Z0-9]/g)?.length ?? 0]
  return { symbols: lower > upper ? 'lower' : 'caps', vertical: Boolean(run.vertical) }
}

const linesCache = new Map<string, SymbolLines | undefined>()

/**
 * The lines of a face's text, in font units: the mean top and bottom of square Han characters (or the cap
 * height and the baseline), the stem the eye reads and the side bearing.
 */
function linesOf(face: FaceName, symbols: 'han' | 'caps' | 'lower'): SymbolLines | undefined {
  const key = `${face}|${symbols}`
  if (linesCache.has(key)) return linesCache.get(key)
  const font = getFace(face)
  const refs = (symbols === 'han' ? ['国', '田', '固', '門'] : ['H', 'E', '0']).map((char) => ({ char, glyph: font?.glyph(char) })).filter((ref) => ref.glyph?.bounds)
  let lines: SymbolLines | undefined
  if (refs.length) {
    const mean = (pick: (b: NonNullable<FaceGlyph['bounds']>) => number) => refs.reduce((sum, ref) => sum + pick(ref.glyph!.bounds!), 0) / refs.length
    const first = refs[0].glyph!
    // Before the stem is read, so that a symbol met while reading it finds lines and does not recurse.
    lines = { top: mean((b) => b.y0), bottom: symbols === 'han' ? mean((b) => b.y1) : 0, stem: 0, bearing: symbols === 'han' ? Math.max(0, (first.advance - (first.bounds!.x1 - first.bounds!.x0)) / 2) : Math.max(0, first.bounds!.x0), digit: (char) => font?.glyph(char) }
    linesCache.set(key, lines)
    lines.stem = stemOf({ role: 'row', text: refs[0].char, face, size: 400, x: 0, y: 0 }) * 2.5
    // Lower case: halfway between the x-height and the cap height, where the eye puts the line's top.
    const x = font?.glyph('x')?.bounds
    if (symbols === 'lower' && x) lines.top = (lines.top + x.y0) / 2
  } else if (symbols === 'han') lines = linesOf(face, 'caps')
  linesCache.set(key, lines)
  return lines
}

function glyphOf(face: FaceName, char: string, context?: Context): FaceGlyph | undefined {
  if (context && isSymbol(char)) {
    const lines = linesOf(face, context.symbols)
    const glyph = lines && symbolGlyph(char, lines, `${face}-${context.symbols}`, context.vertical, context.symbols === 'han' && Boolean(getFace(face)?.glyph('国')))
    if (glyph) return glyph
  }
  return getFace(face)?.glyph(char)
}

function advanceOf(face: FaceName, char: string, size: number, context?: Context) {
  const glyph = glyphOf(face, char, context)
  return ((glyph?.advance ?? (char === ' ' ? 500 : 0)) * size) / 1000
}

const PIECES = new RegExp(`${UPRIGHT.source}|(?:(?!${UPRIGHT.source}).)+`, 'gu')

/** Runs of a vertical line: upright characters one by one, everything else as one turned piece. */
function verticalPieces(text: string) {
  return text.match(PIECES) ?? []
}

/** Review and tests only: forgets every measured run and symbol line, after `setOptics`. */
export function resetInk() {
  inkCache.clear()
  linesCache.clear()
  stems.clear()
}

export function advance(run: Pick<TypeRun, 'text' | 'face' | 'size' | 'tracking' | 'vertical' | 'wide' | 'symbols'>) {
  const context = contextOf(run)
  if (run.vertical) {
    let length = 0
    for (const piece of verticalPieces(run.text)) length += UPRIGHT.test(piece) ? run.size : advance({ ...run, text: piece, vertical: false, wide: 1, symbols: context.symbols }) + run.size * 0.15
    return length
  }
  const chars = Array.from(run.text)
  // A drawn symbol keeps its shape in a condensed run.
  return chars.reduce((sum, char) => sum + advanceOf(run.face, char, run.size, context) * (isSymbol(char) ? 1 : run.wide ?? 1), 0) + chars.length * (run.tracking ?? 0)
}

interface Placed {
  glyph: FaceGlyph
  /** Glyph origin (baseline) in run coordinates, and whether it is turned a quarter clockwise. */
  x: number
  y: number
  turn: boolean
  /** Horizontal scale of the glyph about its origin. */
  w: number
  /** Turned pieces rotate about this point (run coordinates). */
  px?: number
  py?: number
  char?: string
}

/** Every glyph of a run, placed in run coordinates (origin at 0, 0). */
function place(run: TypeRun): Placed[] {
  const out: Placed[] = []
  const k = run.size / 1000
  const w = run.wide ?? 1
  const context = contextOf(run)
  if (!run.vertical) {
    let cursor = 0
    for (const char of Array.from(run.text)) {
      const glyph = glyphOf(run.face, char, context)
      const cw = isSymbol(char) ? 1 : w
      if (glyph) out.push({ glyph, x: cursor, y: 0, turn: false, w: cw, char })
      cursor += advanceOf(run.face, char, run.size, context) * cw + (run.tracking ?? 0)
    }
    return out
  }
  let y = 0
  for (const piece of verticalPieces(run.text)) {
    if (UPRIGHT.test(piece)) {
      const glyph = glyphOf(run.face, piece, context)
      const cw = isSymbol(piece) ? 1 : w
      if (glyph) out.push({ glyph, x: (run.size - glyph.advance * k * cw) / 2, y: y + run.size * 0.88, turn: false, w: cw, char: piece })
      y += run.size
    } else {
      let cursor = 0
      for (const char of Array.from(piece)) {
        const glyph = glyphOf(run.face, char, context)
        if (glyph) out.push({ glyph, x: cursor, y: run.size * 0.35, turn: true, w: 1, px: run.size * 0.5, py: y, char })
        cursor += advanceOf(run.face, char, run.size, context)
      }
      y += cursor + run.size * 0.15
    }
  }
  return out
}

/** A glyph's ink box in run coordinates. */
function glyphBox(p: Placed, size: number, drawn = false) {
  // A drawn symbol counts by the lines of its text; `drawn` asks for the shape's real bounds.
  const b = p.glyph.bounds && p.glyph.lines && !drawn ? { ...p.glyph.bounds, ...p.glyph.lines } : p.glyph.bounds
  if (!b) return undefined
  const k = size / 1000
  if (!p.turn) return { l: p.x + b.x0 * k * p.w, r: p.x + b.x1 * k * p.w, t: p.y + b.y0 * k, b: p.y + b.y1 * k }
  // Turned a quarter clockwise about (px, py): a local point (u, v) lands at (px - v, py + u).
  const u0 = p.x + b.x0 * k
  const u1 = p.x + b.x1 * k
  const v0 = p.y + b.y0 * k
  const v1 = p.y + b.y1 * k
  return { l: p.px! - v1, r: p.px! - v0, t: p.py! + u0, b: p.py! + u1 }
}

interface Mass {
  /** Filled ink: area and centroid; stroked ink (an outline): outline length and its centroid. Font units. */
  area: number
  ax: number
  ay: number
  length: number
  lx: number
  ly: number
}

const massCache = new WeakMap<FaceGlyph, Mass>()

/**
 * A glyph's ink mass from its outline: the curves flattened to segments, the area and centroid by Green's
 * theorem (outer contours and counters wind opposite ways, so the signed sum is the ink), the outline's
 * length and centroid for an outlined run.
 */
function massOf(glyph: FaceGlyph): Mass {
  const hit = massCache.get(glyph)
  if (hit) return hit
  const nums = glyph.d.match(/[MLQCZ]|-?[\d.]+(?:e-?\d+)?/gi) ?? []
  let [a, ax, ay, len, lx, ly] = [0, 0, 0, 0, 0, 0]
  let [x, y, sx, sy] = [0, 0, 0, 0]
  const seg = (x1: number, y1: number) => {
    const cross = x * y1 - x1 * y
    a += cross
    ax += (x + x1) * cross
    ay += (y + y1) * cross
    const l = Math.hypot(x1 - x, y1 - y)
    len += l
    lx += ((x + x1) / 2) * l
    ly += ((y + y1) / 2) * l
    x = x1
    y = y1
  }
  const STEPS = 8
  for (let i = 0; i < nums.length; ) {
    const op = nums[i++].toUpperCase()
    const n = () => Number(nums[i++])
    if (op === 'M') {
      if (x !== sx || y !== sy) seg(sx, sy)
      x = sx = n()
      y = sy = n()
    } else if (op === 'L') seg(n(), n())
    else if (op === 'Q') {
      const [x0, y0, cx, cy, ex, ey] = [x, y, n(), n(), n(), n()]
      for (let k = 1; k <= STEPS; k += 1) {
        const t = k / STEPS
        const u = 1 - t
        seg(u * u * x0 + 2 * u * t * cx + t * t * ex, u * u * y0 + 2 * u * t * cy + t * t * ey)
      }
    } else if (op === 'C') {
      const [x0, y0, c1x, c1y, c2x, c2y, ex, ey] = [x, y, n(), n(), n(), n(), n(), n()]
      for (let k = 1; k <= STEPS; k += 1) {
        const t = k / STEPS
        const u = 1 - t
        seg(u * u * u * x0 + 3 * u * u * t * c1x + 3 * u * t * t * c2x + t * t * t * ex, u * u * u * y0 + 3 * u * u * t * c1y + 3 * u * t * t * c2y + t * t * t * ey)
      }
    } else if (op === 'Z') {
      seg(sx, sy)
    }
  }
  if (x !== sx || y !== sy) seg(sx, sy)
  const area = Math.abs(a / 2)
  const mass = a ? { area, ax: ax / (3 * a), ay: ay / (3 * a), length: len, lx: len ? lx / len : 0, ly: len ? ly / len : 0 } : { area: 0, ax: 0, ay: 0, length: len, lx: len ? lx / len : 0, ly: len ? ly / len : 0 }
  massCache.set(glyph, mass)
  return mass
}

const inkCache = new Map<string, Ink>()

/** The run's ink relative to its origin; an outlined run grows by half its stroke. The mass is the ink's. */
export function inkOf(run: TypeRun): Ink {
  const key = [run.text, run.face, run.size, run.tracking ?? 0, run.vertical ? 1 : 0, run.outline ? 1 : 0, run.wide ?? 1, run.symbols ?? ''].join('|')
  const hit = inkCache.get(key)
  if (hit) return hit
  let [l, r, t, b, mx, my, n] = [Infinity, -Infinity, Infinity, -Infinity, 0, 0, 0]
  const k = run.size / 1000
  const stroke = outlineWidth(run.size)
  for (const p of place(run)) {
    const box = glyphBox(p, run.size)
    if (!box) continue
    l = Math.min(l, box.l)
    r = Math.max(r, box.r)
    t = Math.min(t, box.t)
    b = Math.max(b, box.b)
    const m = massOf(p.glyph)
    const [w, gx, gy] = run.outline ? [m.length * k * stroke, m.lx, m.ly] : [m.area * k * k * p.w, m.ax, m.ay]
    // Glyph point to run coordinates; a turned piece rotates a quarter clockwise about (px, py).
    const u = p.x + gx * k * p.w
    const v = p.y + gy * k
    const [cx, cy] = p.turn ? [p.px! - v, p.py! + u] : [u, v]
    mx += cx * w
    my += cy * w
    n += w
  }
  const grow = run.outline ? stroke / 2 : 0
  const ink = l === Infinity ? { l: 0, r: 0, t: 0, b: 0, cx: 0, cy: 0, n: 0 } : { l: l - grow, r: r + grow, t: t - grow, b: b + grow, cx: n ? mx / n : (l + r) / 2, cy: n ? my / n : (t + b) / 2, n }
  if (inkCache.size > 4000) inkCache.clear()
  inkCache.set(key, ink)
  return ink
}

/** The box of what a run draws, relative to its origin: as `inkOf`, but a symbol counts by its real shape, overshoot and all. Pixels are checked against this. */
export function drawnBox(run: TypeRun) {
  let [l, r, t, b] = [Infinity, -Infinity, Infinity, -Infinity]
  for (const p of place(run)) {
    const box = glyphBox(p, run.size, true)
    if (!box) continue
    l = Math.min(l, box.l)
    r = Math.max(r, box.r)
    t = Math.min(t, box.t)
    b = Math.max(b, box.b)
  }
  const grow = run.outline ? outlineWidth(run.size) / 2 : 0
  return l === Infinity ? { l: 0, r: 0, t: 0, b: 0 } : { l: l - grow, r: r + grow, t: t - grow, b: b + grow }
}

/** The drawn symbols of a run, relative to its origin: each one's real box, and the lines of the text it is made to. */
export function symbolsIn(run: TypeRun) {
  const out: { char: string; box: { l: number; r: number; t: number; b: number }; optical: { l: number; r: number; t: number; b: number }; lines: { t: number; b: number } }[] = []
  const lines = linesOf(run.face, contextOf(run).symbols)
  for (const p of place(run)) {
    const box = p.glyph.lines && glyphBox(p, run.size, true)
    if (!box || !lines || !p.char) continue
    const k = run.size / 1000
    const optical = glyphBox(p, run.size)!
    out.push({ char: p.char, box, optical, lines: p.turn ? { t: box.t, b: box.b } : { t: p.y + lines.top * k, b: p.y + lines.bottom * k } })
  }
  return out
}

/** The run's mean stroke width in px: twice its ink area over its outline length (a stroke of width w and length L has area wL and outline 2L). */
export function strokeOf(run: TypeRun) {
  let [area, length] = [0, 0]
  for (const p of place(run)) {
    const m = massOf(p.glyph)
    area += m.area
    length += m.length
  }
  return length ? ((2 * area) / length) * (run.size / 1000) : 0
}

const stems = new Map<string, number>()
/**
 * The stroke the eye reads in a run, in px: over every inked point, the shorter of the horizontal and the
 * vertical run of ink through it, and of those the median. `strokeOf` averages hairlines and stems together,
 * which reads a third thin on a heavy Hei; a mark drawn beside type takes this one.
 */
export function stemOf(run: TypeRun) {
  const k = inkOf(run)
  const key = `${run.face}|${run.size}|${run.text}|${run.vertical ? 1 : 0}|${run.wide ?? 1}|${run.tracking ?? 0}|${run.symbols ?? ''}`
  const known = stems.get(key)
  if (known !== undefined) return known
  const cell = Math.min(1, Math.max(0.1, (k.b - k.t) / 160, (k.r - k.l) / 1200))
  const mask = maskOf([{ ...run, x: cell - k.l, y: cell - k.t }], k.r - k.l + 2 * cell, k.b - k.t + 2 * cell, cell)
  const { cols, rows, data } = mask
  const across = new Uint16Array(cols * rows)
  for (let y = 0; y < rows; y += 1) {
    for (let x = 0; x < cols; x += 1) {
      if (!data[y * cols + x]) continue
      let end = x
      while (end + 1 < cols && data[y * cols + end + 1]) end += 1
      for (let i = x; i <= end; i += 1) across[y * cols + i] = end - x + 1
      x = end
    }
  }
  const all: number[] = []
  for (let x = 0; x < cols; x += 1) {
    for (let y = 0; y < rows; y += 1) {
      if (!data[y * cols + x]) continue
      let end = y
      while (end + 1 < rows && data[(end + 1) * cols + x]) end += 1
      for (let i = y; i <= end; i += 1) all.push(Math.min(across[i * cols + x], end - y + 1))
      y = end
    }
  }
  all.sort((a, b) => a - b)
  const stem = all.length ? all[all.length >> 1] * cell : 0
  stems.set(key, stem)
  return stem
}

/** Ink as a grid over a page: 1 where a cell's centre is inked. */
export interface InkMask {
  /** Page px per cell. */
  cell: number
  cols: number
  rows: number
  data: Uint8Array
}

const segmentCache = new WeakMap<FaceGlyph, Float32Array>()

/** A glyph's outline flattened to segments (x0, y0, x1, y1 in font units), closed contour by contour. */
function segmentsOf(glyph: FaceGlyph): Float32Array {
  const hit = segmentCache.get(glyph)
  if (hit) return hit
  const nums = glyph.d.match(/[MLQCZ]|-?[\d.]+(?:e-?\d+)?/gi) ?? []
  const out: number[] = []
  let [x, y, sx, sy] = [0, 0, 0, 0]
  const seg = (x1: number, y1: number) => {
    out.push(x, y, x1, y1)
    x = x1
    y = y1
  }
  const STEPS = 8
  for (let i = 0; i < nums.length; ) {
    const op = nums[i++].toUpperCase()
    const n = () => Number(nums[i++])
    if (op === 'M') {
      if (x !== sx || y !== sy) seg(sx, sy)
      x = sx = n()
      y = sy = n()
    } else if (op === 'L') seg(n(), n())
    else if (op === 'Q') {
      const [x0, y0, cx, cy, ex, ey] = [x, y, n(), n(), n(), n()]
      for (let k = 1; k <= STEPS; k += 1) {
        const t = k / STEPS
        const u = 1 - t
        seg(u * u * x0 + 2 * u * t * cx + t * t * ex, u * u * y0 + 2 * u * t * cy + t * t * ey)
      }
    } else if (op === 'C') {
      const [x0, y0, c1x, c1y, c2x, c2y, ex, ey] = [x, y, n(), n(), n(), n(), n(), n()]
      for (let k = 1; k <= STEPS; k += 1) {
        const t = k / STEPS
        const u = 1 - t
        seg(u * u * u * x0 + 3 * u * u * t * c1x + 3 * u * t * t * c2x + t * t * t * ex, u * u * u * y0 + 3 * u * u * t * c1y + 3 * u * t * t * c2y + t * t * t * ey)
      }
    } else if (op === 'Z') seg(sx, sy)
  }
  if (x !== sx || y !== sy) seg(sx, sy)
  const segments = Float32Array.from(out)
  segmentCache.set(glyph, segments)
  return segments
}

/**
 * The real ink of runs on a page, in `cell` px cells: each glyph's outline filled by scanline (non-zero
 * winding) at the cells' centres. What stands in front of type hides ink, not boxes, so occlusion and the
 * distance to a picture are counted on this. An outlined run counts as filled: its outer edge is the same
 * within half its stroke.
 */
export function maskOf(runs: TypeRun[], width: number, height: number, cell = 2): InkMask {
  const cols = Math.ceil(width / cell)
  const rows = Math.ceil(height / cell)
  const data = new Uint8Array(cols * rows)
  const crossings: number[][] = Array.from({ length: rows }, () => [])
  for (const run of runs) {
    const k = run.size / 1000
    for (const p of place(run)) {
      const segments = segmentsOf(p.glyph)
      if (!segments.length) continue
      for (const row of crossings) row.length = 0
      let [r0, r1] = [rows, -1]
      const at = (gx: number, gy: number): [number, number] => {
        const u = p.x + gx * k * p.w
        const v = p.y + gy * k
        return p.turn ? [run.x + p.px! - v, run.y + p.py! + u] : [run.x + u, run.y + v]
      }
      for (let i = 0; i < segments.length; i += 4) {
        const [ax, ay] = at(segments[i], segments[i + 1])
        const [bx, by] = at(segments[i + 2], segments[i + 3])
        if (ay === by) continue
        const [top, bottom, dir] = ay < by ? [ay, by, 1] : [by, ay, -1]
        // Rows whose centre line (row + 0.5) * cell falls in [top, bottom).
        const first = Math.max(0, Math.ceil(top / cell - 0.5))
        const last = Math.min(rows - 1, Math.ceil(bottom / cell - 0.5) - 1)
        for (let row = first; row <= last; row += 1) {
          const y = (row + 0.5) * cell
          crossings[row].push(ax + ((bx - ax) * (y - ay)) / (by - ay), dir)
        }
        if (first <= last) {
          r0 = Math.min(r0, first)
          r1 = Math.max(r1, last)
        }
      }
      for (let row = r0; row <= r1; row += 1) {
        const list = crossings[row]
        const order = Array.from({ length: list.length / 2 }, (_, i) => i).sort((a, b) => list[2 * a] - list[2 * b])
        let winding = 0
        for (let j = 0; j < order.length - 1; j += 1) {
          winding += list[2 * order[j] + 1]
          if (!winding) continue
          const c0 = Math.max(0, Math.ceil(list[2 * order[j]] / cell - 0.5))
          const c1 = Math.min(cols - 1, Math.ceil(list[2 * order[j + 1]] / cell - 0.5) - 1)
          for (let c = c0; c <= c1; c += 1) data[row * cols + c] = 1
        }
      }
    }
  }
  return { cell, cols, rows, data }
}

/** Where a Latin line's letters stand: the ink bottom of the line without its descenders. */
export function baselineInk(run: TypeRun) {
  return inkOf({ ...run, text: run.text.replace(DESCENDERS, ' ') }).b
}

/** The ink of character k of a horizontal run, relative to the run's origin. */
export function charInk(run: TypeRun, k: number): Ink {
  const chars = Array.from(run.text)
  const symbols = contextOf(run).symbols
  const offset = advance({ ...run, text: chars.slice(0, k).join(''), vertical: false, symbols })
  const ink = inkOf({ ...run, text: chars[k] ?? '', vertical: false, symbols })
  return { ...ink, l: ink.l + offset, r: ink.r + offset, cx: ink.cx + offset }
}

/** The characters of a run that its face does not have. */
export function missingIn(run: TypeRun) {
  const context = contextOf(run)
  return Array.from(new Set(Array.from(run.text).filter((char) => !/\s/u.test(char) && !glyphOf(run.face, char, context))))
}

function fmt(value: number) {
  return Number(value.toFixed(2)).toString()
}

/** Collects glyph outlines once for <defs>, and draws runs as <use> references. */
export class TypeDrawer {
  private readonly defs = new Map<string, string>()

  draw(run: TypeRun, fill: string): string {
    return this.paint(run, fill, this.glyphs(run).map(({ use }) => use).join(''))
  }

  /** A run's characters one by one, where they stand: what draws each, and the box of its ink. */
  glyphs(run: TypeRun): { char: string; use: string; box?: { x: number; y: number; w: number; h: number } }[] {
    const k = run.size / 1000
    missingIn(run).forEach(noteMissing)
    return place(run).map((p) => {
      const char = p.char ?? ''
      if (!p.glyph.d) return { char, use: '' }
      const id = `tp-${p.glyph.key}`
      if (!this.defs.has(id)) this.defs.set(id, p.glyph.d)
      const at = p.turn
        ? `translate(${fmt(run.x + p.px!)} ${fmt(run.y + p.py!)}) rotate(90) translate(${fmt(p.x)} ${fmt(p.y)}) scale(${k.toFixed(5)})`
        : `translate(${fmt(run.x + p.x)} ${fmt(run.y + p.y)}) scale(${p.w === 1 ? k.toFixed(5) : `${(k * p.w).toFixed(5)} ${k.toFixed(5)}`})`
      const box = glyphBox(p, run.size, true)
      return { char, use: `<use href="#${id}" transform="${at}" />`, ...(box ? { box: { x: run.x + box.l, y: run.y + box.t, w: box.r - box.l, h: box.b - box.t } } : {}) }
    })
  }

  /** Some of a run's characters in its paint. */
  paint(run: TypeRun, fill: string, uses: string): string {
    const k = run.size / 1000
    const paint = run.outline
      ? ` fill="none" stroke="${fill}" stroke-width="${fmt(outlineWidth(run.size) / k)}" stroke-linejoin="round"`
      : ` fill="${fill}"`
    return `<g${paint}>${uses}</g>`
  }

  defsSvg() {
    return [...this.defs].map(([id, d]) => `<path id="${id}" d="${d}" />`).join('')
  }
}
