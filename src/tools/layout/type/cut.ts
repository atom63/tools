import { titlePieces } from '../poster'
import { interlockLockups, INTERLOCK_FACES, latinSize, type InterlockFaces } from './interlock'
import { abs, hash, rank, STEP, union, type Box } from './common'
import type { ArtInk } from './picture'
import { baselineInk, charInk, inkOf, maskOf, type InkMask, type TypeRun } from './setter'
import type { TypeText } from './text'

/*
 * A picture that cuts into the page or the type (docs/LAYOUT_OPTICAL.md, "A picture that cuts into the type or the page"):
 *
 * - `behind` 字在图后: a title of at most three characters, in lines of one size as wide as the type area, with
 *   the picture standing in front of it on the bottom margin. Titles of two or three characters
 *   passed the sample review; in two-line titles of five and six the picture stood in the middle of a
 *   line, so longer titles are not set this way.
 * - `crop` 裁图出血: an interlocked lockup hung in the type area's top left corner, the picture enlarged past the
 *   right and bottom edges.
 *
 * Both are judged in two layers, in this order: the type and the picture (ink ratio, a
 * shared line, contact), then the two together on the paper (the pair's box and margins, its optical centre,
 * the largest empty band). Everything is counted on real ink: the type's from its outlines (maskOf), the
 * picture's from its mask.
 */

/**
 * The picture's ink in `cell` px cells of its own frame (the page at scale 1): each cell's coverage, 0 to 255.
 * A cropped picture is enlarged two or three times, so its edge is read between the cells (covers), not at them.
 */
export interface ArtMask {
  cell: number
  cols: number
  rows: number
  data: Uint8Array
}

/** The picture on the page: its ink box's corner and its scale from its own frame. */
export interface Placed {
  x: number
  y: number
  q: number
}

export type CutKind = 'behind' | 'crop'

/** The two layers, measured on cells. Lengths in page px, shares of the page. */
export interface PairMeasures {
  /** Picture ink on the page over type ink. */
  ratio: number
  /** The share of the title's ink the picture hides, and the most hidden character's share (behind). */
  occlusion: number
  worst: number
  /** The nearest picture ink to the type's (crop), Infinity past 80 px. */
  gap: number
  /** The pair's box on the page and its optical centre's offset from (W/2, 0.45 H). */
  box: Box
  offX: number
  offY: number
  /** The tallest run of rows inside the type area with no ink of either. */
  band: number
  /** The share of the picture's ink that stays on the page. */
  kept: number
}

export interface CutPoster {
  kind: CutKind
  runs: TypeRun[]
  art: Placed
  /** The picture is drawn over the type. */
  front: boolean
  margin: number
  /** The y of the line the picture's top stands on (crop). */
  line?: number
  measures: PairMeasures
}

/** A character of a title may lose this share of its ink behind the picture; the title loses 10 to 30% in all. */
export const HIDDEN_MAX = 0.4
export const OCCLUSION = [0.1, 0.3] as const
/** `behind` sets titles up to this many characters. */
export const BEHIND_CHARS = 3
/** On the paper: the largest empty band and the optical centre's drop that passed the sample review. */
export const BAND_MAX = 0.1
export const DROP_MAX = 0.1
/** The section step as the cells measure it: their edges read a px or two wide of the rendered ink. */
const TARGET = STEP.section - 1.5
/** A cropped picture keeps this share of its ink on the page. */
export const KEPT_MIN = 0.66

/** A picture cell counts as ink from this coverage (of 255): the rendered edge shows from about a third. */
const INKED = 76.5

/** Whether the placed picture inks a page point: its coverage, interpolated between the cells' centres, reaches INKED. */
const covers = (ink: ArtInk, mask: ArtMask, p: Placed, px: number, py: number) => {
  const u = (ink.l + (px - p.x) / p.q) / mask.cell - 0.5
  const v = (ink.t + (py - p.y) / p.q) / mask.cell - 0.5
  if (u < -1 || v < -1 || u >= mask.cols || v >= mask.rows) return false
  const [c, r] = [Math.floor(u), Math.floor(v)]
  const [fu, fv] = [u - c, v - r]
  const at = (col: number, row: number) => (col < 0 || row < 0 || col >= mask.cols || row >= mask.rows ? 0 : mask.data[row * mask.cols + col])
  return (1 - fv) * ((1 - fu) * at(c, r) + fu * at(c + 1, r)) + fv * ((1 - fu) * at(c, r + 1) + fu * at(c + 1, r + 1)) >= INKED
}

const setInk = (run: TypeRun, at: { l?: number; r?: number; t?: number; b?: number }) => {
  const k = inkOf(run)
  if (at.l !== undefined) run.x = at.l - k.l
  if (at.r !== undefined) run.x = at.r - k.r
  if (at.t !== undefined) run.y = at.t - k.t
  if (at.b !== undefined) run.y = at.b - k.b
}

const charBoxes = (run: TypeRun): Box[] =>
  [...run.text].map((_, k) => {
    const c = charInk(run, k)
    return { l: run.x + c.l, r: run.x + c.r, t: run.y + c.t, b: run.y + c.b }
  })

/** The share of the picture's ink that stays on the page. */
function keptAt(ink: ArtInk, mask: ArtMask, p: Placed, page: { width: number; height: number }) {
  let [n, on] = [0, 0]
  const step = 2 * mask.cell
  for (let sy = ink.t; sy < ink.b; sy += step) {
    for (let sx = ink.l; sx < ink.r; sx += step) {
      if (mask.data[Math.floor(sy / mask.cell) * mask.cols + Math.floor(sx / mask.cell)] < 128) continue
      n += 1
      const [px, py] = [p.x + (sx - ink.l) * p.q, p.y + (sy - ink.t) * p.q]
      if (px >= 0 && py >= 0 && px < page.width && py < page.height) on += 1
    }
  }
  return n ? on / n : 0
}

/** The type's ink in 2 px cells, each inked where any of its four px is: the small text's strokes are thinner than a cell. */
export function inkCells(runs: TypeRun[], width: number, height: number): InkMask {
  const fine = maskOf(runs, width, height, 1)
  const [cols, rows] = [Math.ceil(width / 2), Math.ceil(height / 2)]
  const data = new Uint8Array(cols * rows)
  for (let y = 0; y < fine.rows; y += 1) {
    for (let x = 0; x < fine.cols; x += 1) if (fine.data[y * fine.cols + x]) data[(y >> 1) * cols + (x >> 1)] = 1
  }
  return { cell: 2, cols, rows, data }
}

/** Squared distance to the nearest inked cell, in cells (Felzenszwalb and Huttenlocher's two passes). */
function distances(mask: InkMask): Float32Array {
  const { cols, rows, data } = mask
  const INF = 1e12
  const out = new Float32Array(cols * rows)
  const n = Math.max(cols, rows)
  const [f, d, v, z] = [new Float64Array(n), new Float64Array(n), new Int32Array(n), new Float64Array(n + 1)]
  const pass = (length: number) => {
    let k = 0
    v[0] = 0
    z[0] = -INF
    z[1] = INF
    for (let q = 1; q < length; q += 1) {
      let s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k])
      while (s <= z[k]) {
        k -= 1
        s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k])
      }
      k += 1
      v[k] = q
      z[k] = s
      z[k + 1] = INF
    }
    k = 0
    for (let q = 0; q < length; q += 1) {
      while (z[k + 1] < q) k += 1
      d[q] = (q - v[k]) * (q - v[k]) + f[v[k]]
    }
  }
  for (let x = 0; x < cols; x += 1) {
    for (let y = 0; y < rows; y += 1) f[y] = data[y * cols + x] ? 0 : INF
    pass(rows)
    for (let y = 0; y < rows; y += 1) out[y * cols + x] = d[y]
  }
  for (let y = 0; y < rows; y += 1) {
    for (let x = 0; x < cols; x += 1) f[x] = out[y * cols + x]
    pass(cols)
    for (let x = 0; x < cols; x += 1) out[y * cols + x] = d[x]
  }
  return out
}

/** The two layers of a placed pair, on cells. */
export function pairMeasures(runs: TypeRun[], ink: ArtInk, mask: ArtMask, art: Placed, page: { width: number; height: number }, margin: number, front: boolean): PairMeasures {
  const type = inkCells(runs, page.width, page.height)
  const { cols, rows, cell } = type
  const title = maskOf(runs.filter((run) => run.role === 'title'), page.width, page.height, 2)
  let [tn, an, tx, ty, ax, ay] = [0, 0, 0, 0, 0, 0]
  let [l, r, t, b] = [Infinity, -Infinity, Infinity, -Infinity]
  const inked = new Uint8Array(rows)
  const picture = new Uint8Array(cols * rows)
  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      const [x, y] = [(col + 0.5) * cell, (row + 0.5) * cell]
      const a = covers(ink, mask, art, x, y)
      const ty0 = type.data[row * cols + col] === 1
      if (!a && !ty0) continue
      inked[row] = 1
      l = Math.min(l, col * cell)
      r = Math.max(r, (col + 1) * cell)
      t = Math.min(t, row * cell)
      b = Math.max(b, (row + 1) * cell)
      if (a) {
        picture[row * cols + col] = 1
        an += 1
        ax += x
        ay += y
      }
      // Type behind the picture is out of sight: it carries no weight there.
      if (ty0 && !(front && a)) {
        tn += 1
        tx += x
        ty += y
      }
    }
  }
  // Occlusion on the title's ink, character by character.
  let [total, hit, worst] = [0, 0, 0]
  if (front) {
    for (const run of runs.filter((one) => one.role === 'title')) {
      for (const box of charBoxes(run)) {
        let [n, h] = [0, 0]
        for (let row = Math.max(0, Math.floor(box.t / cell)); row < Math.min(rows, Math.ceil(box.b / cell)); row += 1) {
          for (let col = Math.max(0, Math.floor(box.l / cell)); col < Math.min(cols, Math.ceil(box.r / cell)); col += 1) {
            if (title.data[row * cols + col] !== 1) continue
            n += 1
            if (picture[row * cols + col]) h += 1
          }
        }
        total += n
        hit += h
        worst = Math.max(worst, n ? h / n : 0)
      }
    }
  }
  let gap = Infinity
  if (!front) {
    const field = distances(type)
    const reach = (80 / cell) ** 2
    for (let i = 0; i < field.length; i += 1) if (picture[i] && field[i] < reach && field[i] < gap) gap = field[i]
    gap = Number.isFinite(gap) ? Math.sqrt(gap) * cell : Infinity
  }
  let [band, run] = [0, 0]
  for (let row = Math.floor(margin / cell); row < Math.ceil((page.height - margin) / cell); row += 1) {
    run = inked[row] ? 0 : run + 1
    band = Math.max(band, run)
  }
  const n = tn + an
  const [mx, my] = n ? [(tx + ax) / n, (ty + ay) / n] : [page.width / 2, page.height / 2]
  return {
    ratio: tn ? an / tn : Infinity,
    occlusion: total ? hit / total : 0,
    worst,
    gap,
    box: { l, r, t, b },
    offX: (((l + r) / 2 + mx) / 2 - page.width / 2) / page.width,
    offY: (((t + b) / 2 + my) / 2 - 0.45 * page.height) / page.height,
    band: (band * cell) / page.height,
    kept: keptAt(ink, mask, art, page),
  }
}

/** The small text of a `behind` poster: the Latin line, the info and the date, hung from a corner. */
function smallText(text: TypeText, faces: InterlockFaces, at: { side: 'l' | 'r'; from: 'top' | 'bottom' }, page: { width: number; height: number }, margin: number): TypeRun[] {
  const edge = at.side === 'l' ? { l: margin } : { r: page.width - margin }
  const latinText = faces.caps ? text.subtitle.toUpperCase() : text.subtitle
  const latin: TypeRun | undefined = text.subtitle ? { role: 'latin', text: latinText, face: faces.latin, size: latinSize(44, latinText, faces.latin), x: 0, y: 0 } : undefined
  const info: TypeRun | undefined = text.info ? { role: 'info', text: text.info, face: faces.info, size: 18, x: 0, y: 0 } : undefined
  const date: TypeRun | undefined = text.date ? { role: 'date', text: text.date, face: faces.date, size: 16, x: 0, y: 0 } : undefined
  const out: TypeRun[] = []
  if (at.from === 'bottom') {
    let top = page.height - margin
    if (date) {
      setInk(date, { ...edge, b: top })
      out.push(date)
      top = abs(date).t - STEP.tight
    }
    if (info) {
      setInk(info, { ...edge, b: top })
      out.push(info)
      top = abs(info).t - STEP.item
    }
    if (latin) {
      // A Latin line stands on its baseline; its descenders hang.
      setInk(latin, edge)
      latin.y = top - baselineInk(latin)
      out.push(latin)
    }
    return out
  }
  let top = margin
  if (latin) {
    setInk(latin, { l: margin, t: top })
    out.push(latin)
    top = latin.y + baselineInk(latin) + STEP.item
  }
  if (info) {
    setInk(info, { l: margin, t: top })
    out.push(info)
    top = abs(info).b + STEP.tight
  }
  if (date) {
    setInk(date, { l: margin, t: top })
    out.push(date)
  }
  return out
}

/** The nearest picture ink to a set of boxes, up to `reach` px. */
function nearest(ink: ArtInk, mask: ArtMask, p: Placed, boxes: Box[], reach: number, page: { width: number; height: number }) {
  let near = Infinity
  const U = union(boxes)
  for (let y = Math.max(0, U.t - reach); y < Math.min(page.height, U.b + reach); y += 2) {
    for (let x = Math.max(0, U.l - reach); x < Math.min(page.width, U.r + reach); x += 2) {
      if (!covers(ink, mask, p, x, y)) continue
      for (const b of boxes) near = Math.min(near, Math.hypot(Math.max(b.l - x, 0, x - b.r), Math.max(b.t - y, 0, y - b.b)))
    }
  }
  return near
}

/**
 * 字在图后. The picture stands on the bottom margin, in front of the title; a flat picture that cannot reach
 * the title grows past a side edge and the title drops onto it, the small text hanging from the top margin.
 * What the picture hides is counted on the title's ink: 10 to 30% of it, no character more than 40%.
 */
export function behindPosters(text: TypeText, page: { width: number; height: number }, margin: number, ink: ArtInk, mask: ArtMask, faces: InterlockFaces = INTERLOCK_FACES, keep = 4): CutPoster[] {
  const { width: W, height: H } = page
  if (W > H) return []
  const chars = [...text.title.replace(/\s/g, '')].length
  if (!chars || chars > BEHIND_CHARS) return []
  const face = faces.titles === INTERLOCK_FACES.titles ? 'hanSans' : faces.titles[0]
  const [aw, ah] = [ink.r - ink.l, ink.b - ink.t]
  const cell = 2
  const titles: { lines: TypeRun[]; size: number; ink: InkMask }[] = []
  for (let n = 1; n <= Math.min(3, Math.ceil(chars / 2)); n += 1) {
    const pieces = n === 1 ? [text.title] : titlePieces(text.title, n)
    if (pieces.length !== n) continue
    const probe = pieces.map((piece) => inkOf({ role: 'title', text: piece, face, size: 100, x: 0, y: 0, wide: faces.wide }))
    const size = Math.floor((100 * (W - 2 * margin)) / Math.max(...probe.map((k) => k.r - k.l)))
    const lines: TypeRun[] = pieces.map((piece, i) => ({ role: 'title', text: piece, face, size, x: 0, y: 0, wide: faces.wide, accent: n > 1 && i === n - 1 }))
    let top = margin
    for (const run of lines) {
      setInk(run, { l: margin, t: top })
      top = abs(run).b + STEP.item
    }
    if (top - STEP.item - margin > 0.8 * (H - 2 * margin)) continue
    titles.push({ lines, size, ink: maskOf(lines, W, H, cell) })
  }
  const options: { title: TypeRun[]; small: TypeRun[]; placed: Placed; side: 'l' | 'r'; stand: boolean; score: number }[] = []
  for (const t of titles) {
    const T = union(t.lines.map(abs))
    const last = abs(t.lines[t.lines.length - 1])
    const boxes = t.lines.flatMap(charBoxes)
    const hidden = (placed: Placed, b: Box) => {
      let [n, hit] = [0, 0]
      for (let row = Math.floor(b.t / cell); row < Math.ceil(b.b / cell); row += 1) {
        for (let col = Math.floor(b.l / cell); col < Math.ceil(b.r / cell); col += 1) {
          if (t.ink.data[row * t.ink.cols + col] !== 1) continue
          n += 1
          if (covers(ink, mask, placed, (col + 0.5) * cell, (row + 0.5) * cell)) hit += 1
        }
      }
      return [n, hit]
    }
    for (const share of [0.76, 0.7, 0.64, 0.58, 0.52, 0.46, 0.4]) {
      for (const pos of ['right', 'mid-right', 'centre', 'left', 'bleed-right', 'bleed-left'] as const) {
        const bleed = pos === 'bleed-right' || pos === 'bleed-left'
        const flat = (share * H) / ah > (W - 2 * margin) / aw
        if (bleed && !flat) continue
        const q = bleed ? Math.min((share * H) / ah, (1.45 * (W - 2 * margin)) / aw) : Math.min((share * H) / ah, (W - 2 * margin) / aw)
        const x = pos === 'right' ? W - margin - aw * q : pos === 'left' ? margin : pos === 'bleed-right' ? W - 0.82 * aw * q : pos === 'bleed-left' ? -0.18 * aw * q : (pos === 'centre' ? 0.5 : 0.62) * W - (aw * q) / 2
        if (!bleed && (x < margin - 1 || x + aw * q > W - margin + 1)) continue
        if (bleed && (pos === 'bleed-right' ? x < margin : x + aw * q > W - margin)) continue
        const y = H - margin - ah * q
        const placed = { x, y, q }
        for (const drop of [0, 0.45, 0.6]) {
          const shift = drop ? Math.round(y + drop * (last.b - last.t) - last.b) : 0
          if (drop && shift < STEP.section) continue
          const each = boxes.map((b) => hidden({ x, y: y - shift, q }, b))
          const occ = each.reduce((sum, v) => sum + v[1], 0) / Math.max(1, each.reduce((sum, v) => sum + v[0], 0))
          const worst = Math.max(...each.map((v) => v[1] / Math.max(1, v[0])))
          if (worst > HIDDEN_MAX || occ < OCCLUSION[0] || occ > OCCLUSION[1]) continue
          const side = pos === 'left' || pos === 'bleed-left' ? 'r' : 'l'
          const small = smallText(text, faces, { side, from: drop ? 'top' : 'bottom' }, page, margin)
          if (small.length) {
            const S = union(small.map(abs))
            if (nearest(ink, mask, placed, small.map(abs), 40, page) < STEP.item) continue
            if (!drop && S.t < T.b + STEP.item) continue
            if (drop && T.t + shift - S.b < STEP.group) continue
          }
          options.push({ title: t.lines.map((run) => ({ ...run, y: run.y + shift })), small, placed, side, stand: !drop, score: (ah * q) / H + (drop ? -0.3 : 0.06) + t.size / 2000 - 2 * Math.abs(occ - 0.18) })
        }
      }
    }
  }
  options.sort((a, b) => b.score - a.score)
  // The best of each kind (line count, side, standing or dropped) that holds on the paper.
  const out: CutPoster[] = []
  const seen = new Set<string>()
  let tried = 0
  for (const o of options) {
    if (out.length >= keep || tried >= 8) break
    const key = `${o.title.length}|${o.side}|${o.stand}`
    if (seen.has(key)) continue
    tried += 1
    const runs = [...o.title, ...o.small]
    const measures = pairMeasures(runs, ink, mask, o.placed, page, margin, true)
    if (measures.band > BAND_MAX || Math.abs(measures.offY) > DROP_MAX) continue
    if (measures.worst > HIDDEN_MAX + 0.02 || measures.occlusion < OCCLUSION[0] - 0.02 || measures.occlusion > OCCLUSION[1] + 0.02) continue
    seen.add(key)
    out.push({ kind: 'behind', runs, art: o.placed, front: true, margin, measures })
  }
  return out
}

/**
 * 裁图出血. An interlocked lockup hangs in the type area's top left corner. The picture's top stands on a line of
 * the lockup (a run's ink top, or its baseline), a tenth to three tenths of it falls under the bottom edge
 * and at least 8% past the right one, two thirds of it stay on the page, and its nearest ink is a section
 * step from the lockup's ink. Of what fits, the largest on the page.
 */
export function cropPosters(text: TypeText, page: { width: number; height: number }, margin: number, ink: ArtInk, mask: ArtMask, faces: InterlockFaces = INTERLOCK_FACES, keep = 4): CutPoster[] {
  const { width: W, height: H } = page
  if (W > H) return []
  const seed = hash(`crop|${text.title}|${text.subtitle}|${text.info}|${text.date}`) % 100000
  const [aw, ah] = [ink.r - ink.l, ink.b - ink.t]
  // The picture's left edge in each row of its cells, read between the cells' centres.
  const left = new Float32Array(mask.rows).fill(Infinity)
  for (let row = 0; row < mask.rows; row += 1) {
    for (let col = 0; col < mask.cols; col += 1) {
      const value = mask.data[row * mask.cols + col]
      if (value < INKED) continue
      const before = col ? mask.data[row * mask.cols + col - 1] : 0
      left[row] = (col - 0.5 + (INKED - before) / Math.max(1, value - before)) * mask.cell
      break
    }
  }
  const out: CutPoster[] = []
  for (const width of [0.62 * W, 0.56 * W, 0.5 * W, 0.44 * W, 0.38 * W]) {
    if (out.length >= keep) break
    const fit = interlockLockups(text, page, Math.min(width, W - 2 * margin), seed, 120, faces).filter((layout) => {
      const u = union(layout.runs.map(abs))
      return u.b - u.t <= 0.5 * H
    })
    // An outlined piece beside the picture reads weak; whole ink first.
    const whole = fit.filter((layout) => !layout.runs.some((run) => run.outline))
    for (const base of rank(whole.length ? whole : fit, 2)) {
      if (out.length >= keep) break
      const runs: TypeRun[] = base.runs.map((run) => ({ ...run }))
      const U = union(runs.map(abs))
      for (const run of runs) {
        run.x += margin - U.l
        run.y += margin - U.t
      }
      const type = inkCells(runs, W, H)
      const field = distances(type)
      // How far right the lockup's ink reaches in each row of cells, grown by the step.
      const limit = (TARGET / type.cell) ** 2
      // The cells up to a step and a half from the ink: where the picture's nearest point is looked for.
      const ring: number[] = []
      const far = ((1.5 * STEP.section) / type.cell) ** 2
      for (let i = 0; i < field.length; i += 1) if (field[i] > 0 && field[i] < far) ring.push(i)
      const reach = new Float32Array(type.rows).fill(-Infinity)
      for (let row = 0; row < type.rows; row += 1) {
        for (let col = type.cols - 1; col >= 0; col -= 1) {
          if (field[row * type.cols + col] >= limit) continue
          reach[row] = (col + 1) * type.cell
          break
        }
      }
      const lines = [...new Set(runs.flatMap((run) => [Math.round(abs(run).t), Math.round(run.role === 'latin' ? run.y + baselineInk(run) : abs(run).b)]))].filter((y) => y > margin + 24)
      // Whether a placing holds: the picture leaves the page at the right, its top is on the page (its highest
      // ink left of the right edge, or the line is not shared), and two thirds of it stay.
      const holds = (p: Placed) => {
        if (p.x + aw * p.q < W + 0.08 * aw * p.q) return 0
        let top = Infinity
        for (let c = Math.floor(ink.l); c < Math.min(ink.top.length, ink.l + (W - p.x) / p.q); c += 1) if (ink.top[c] >= 0) top = Math.min(top, ink.top[c])
        if ((top - ink.t) * p.q > 1) return 0
        const kept = keptAt(ink, mask, p, page)
        return kept < KEPT_MIN ? 0 : kept * p.q * p.q
      }
      const placings: { placed: Placed; line: number; area: number }[] = []
      for (const y of lines) {
        for (const under of [0.1, 0.2, 0.3]) {
          const q = (H - y) / ((1 - under) * ah)
          // The picture stands as far left as its left edge, row by row, stays right of that reach.
          let x = -Infinity
          for (let row = Math.max(0, Math.floor(y / type.cell)); row < type.rows; row += 1) {
            if (reach[row] === -Infinity) continue
            const v = (ink.t + ((row + 0.5) * type.cell - y) / q) / mask.cell - 0.5
            const edge = Math.min(left[Math.max(0, Math.min(mask.rows - 1, Math.floor(v)))], left[Math.max(0, Math.min(mask.rows - 1, Math.ceil(v)))])
            if (v < -1 || v > mask.rows || edge === Infinity) continue
            x = Math.max(x, reach[row] - (edge - ink.l) * q)
          }
          // Nothing of the lockup beside the picture: the two would not stand in any relation.
          if (x < margin) continue
          const placed = { x, y, q }
          const area = holds(placed)
          if (area) placings.push({ placed, line: y, area })
        }
      }
      placings.sort((a, b) => b.area - a.area)
      // The largest on the page, then measured: the nearest inked point of the picture in the lockup's distance
      // field, and the picture moved by what it is off (the nearest point is not always level with the ink).
      let found: { placed: Placed; line: number } | undefined
      for (const one of placings.slice(0, 4)) {
        const placed = { ...one.placed }
        for (let pass = 0; pass < 3; pass += 1) {
          let near = Infinity
          for (const i of ring) {
            if (field[i] < near && covers(ink, mask, placed, ((i % type.cols) + 0.5) * type.cell, (Math.floor(i / type.cols) + 0.5) * type.cell)) near = field[i]
          }
          if (near === Infinity) break
          const off = TARGET - Math.sqrt(near) * type.cell
          if (Math.abs(off) < 0.25) break
          placed.x += off
        }
        if (!holds(placed)) continue
        found = { placed, line: one.line }
        break
      }
      if (!found) continue
      out.push({ kind: 'crop', runs, art: found.placed, front: false, margin, line: found.line, measures: pairMeasures(runs, ink, mask, found.placed, page, margin, false) })
    }
  }
  return out
}
