import type { FaceName } from '../face'
import { titlePieces } from '../poster'
import { abs, baselineStep, offLadder, centre, clear, opticalBottom, rng, STEP, TOL, union, type Relation, type TypeLayout } from './common'
import { baselineInk, symbolContext, charInk, inkOf, missingIn, type TypeRun } from './setter'
import type { TypeText } from './text'

/**
 * The interlocked type lockup (the interlock profile, docs/LAYOUT_OPTICAL.md), in the order a designer sets one:
 * 1. Split the title into up to 4 pieces of one size, none a single character.
 * 2. Hang each row on an edge or a character of an earlier row.
 * 3. Put the Latin subtitle in the negative space beside a row, or above or below it.
 * 4. Hang the small text.
 * 5. Set the date a section below.
 * 6. Allow one variation, an outline or an accent.
 * Every position is solved on ink, and every relation is written down for the checks.
 */
/**
 * The faces of a lockup. `titles` are tried in turn; the Latin subtitle is set in capitals when `caps`. A Latin
 * face other than the serif italic is sized so its ink, top to baseline, is as tall as the italic's would be.
 */
export interface InterlockFaces {
  titles: readonly FaceName[]
  latin: FaceName
  caps: boolean
  info: FaceName
  date: FaceName
  /** Horizontal scale of the Han (title and info): .72 is a condensed Song. An outline is not set then. */
  wide?: number
  /** Drawn marks beside the small text or in the title (INTERLOCK_MARKS). */
  marks?: MarkPlan
  /** False leaves out the middle level (MIDDLE): the lockup as it was before it, title and small text only. */
  middle?: boolean
  /** True sets a title of two or three characters a character to a row (the title frame only, bleed.ts). */
  stack?: boolean
  /** True sets the small text as a line under the lockup, never as a column beside the title (the title frame: a column beside the first row would leave the page margin with it). */
  flat?: boolean
}

/**
 * The middle level. Ten reference lockups, marked by hand, carry 11–15 blocks, 2–6 of them with
 * an ink height between the title's (A) and a quarter of it: a display Latin line, a second phrase, the dates.
 * A lockup with nothing between A and A/4 reads thin. So up to three lines are set as wide as the title's
 * ink, and kept when their ink height then lands in the band: the Latin subtitle (under or over the title),
 * the first part of the small text, and the date.
 */
export const MIDDLE = { low: 4, latin: 1.7, han: 1.7 } as const
/*
 * Tracking. Small text and the small date keep the face's own fit: nothing is tracked unless the layout asks
 * for it.
 * A title's tracking only ever opens: a piece tracked tighter than the face sets its strokes against each
 * other. A middle line is never spread over the title's width either: it fills the width by its size or it is not a middle line (`REST`).
 */

/** A middle line is brought onto the title's width by its size. Tracking only closes the rest a whole px of size leaves: at most this, in em. */
export const REST = 0.05

/** Where a lockup carries a mark: before the date, before the small text, after the title's last row. */
export interface MarkPlan {
  date?: string
  info?: string
  title?: string
}

/** The mark sets a lockup can carry (`layout.marks`). */
export const INTERLOCK_MARKS = {
  none: {},
  date: { date: '↘' },
  info: { info: '○' },
  small: { date: '↘', info: '○' },
  disc: { title: '●' },
  ring: { title: '○' },
  arrow: { title: '↗' },
} as const satisfies Record<string, MarkPlan>
export type InterlockMarks = keyof typeof INTERLOCK_MARKS

/**
 * A mark beside a run: a symbol (symbols.ts) set in the run's face and size, so it is made to the run's
 * text as a symbol typed in the copy is, and placed by its optical box. The caller sets x and y; on the
 * run's baseline it stands on the text's centre line.
 */
function markFor(char: string, near: TypeRun): TypeRun {
  return { role: near.role, text: char, face: near.face, size: near.size, x: 0, y: 0, symbols: symbolContext(near) }
}
export const INTERLOCK_FACES: InterlockFaces = { titles: ['hanSong', 'hanSans'], latin: 'italic', caps: false, info: 'hanText', date: 'mono' }

const LIGHT = { info: 'hanTextLight', date: 'monoLight' } as const
const REGULAR = { info: 'hanText', date: 'mono' } as const
/** The approved face sets, from the poster type library. `auto` is the first lockup's. */
export const INTERLOCK_STYLES = {
  auto: INTERLOCK_FACES,
  /** A thin Song set large, with the serif italic. */
  songLightItalic: { titles: ['hanSongLight'], latin: 'italic', caps: false, ...LIGHT },
  songLightGrotesk: { titles: ['hanSongLight'], latin: 'hostLight', caps: true, ...LIGHT },
  /** A condensed Song: the heavy or the thin Song at 72% of its width. */
  narrowSong: { titles: ['hanSong'], latin: 'poppinsMedium', caps: false, ...REGULAR, wide: 0.72 },
  narrowSongLight: { titles: ['hanSongLight'], latin: 'poppinsLight', caps: false, ...LIGHT, wide: 0.72 },
  heiLightGrotesk: { titles: ['hanTextLight'], latin: 'hostLight', caps: true, ...LIGHT },
  /** A heavy Hei with a geometric sans. */
  heiPoppins: { titles: ['hanSans'], latin: 'poppinsBold', caps: true, ...REGULAR },
  heiMontserrat: { titles: ['hanTextBold'], latin: 'montserratMedium', caps: true, ...REGULAR },
  heiOutfit: { titles: ['hanSans'], latin: 'outfitMedium', caps: false, ...REGULAR },
  heiRedHat: { titles: ['hanSans'], latin: 'redHatBold', caps: true, ...REGULAR },
} as const satisfies Record<string, InterlockFaces>
export type InterlockStyle = keyof typeof INTERLOCK_STYLES
/** The faces a style sets, and the serif italic every Latin face is sized against. */
/** A style's faces with a mark set (the style itself when there is none). */
export const interlockSet = (style: InterlockStyle, marks: InterlockMarks = 'none'): InterlockFaces => (marks === 'none' ? INTERLOCK_STYLES[style] : { ...INTERLOCK_STYLES[style], marks: INTERLOCK_MARKS[marks] })

export const interlockFaces = (style: InterlockStyle): FaceName[] => { const f: InterlockFaces = INTERLOCK_STYLES[style]; return [...new Set<FaceName>([...f.titles, f.latin, f.info, f.date, 'italic'])] }

interface Plan {
  face: FaceName
  faces: InterlockFaces
  pieces: string[]
  /** A title set a character to a row, the rows on one centre line (the title frame, bleed.ts). */
  stack: boolean
  rel: number[]
  rows: { items: number[]; hang?: { ref: number; side: 'L' | 'R'; k: number } }[]
  accent: number
  /** The one variation: a title piece outlined, a title piece in the accent, or the Latin line in the accent. */
  style: 'outline' | 'accent' | 'latin' | 'none'
  latin: { row: number; side: 'after' | 'before' | 'under' | 'over'; va: 'bottom' | 'top'; rel: number; lines: string[] }
  info: { mode: 'vR' | 'vL' | 'h'; rel: number; anchor: number }
  date: { mode: 'centre' | 'left' | 'anchor'; rel: number; anchor: number }
  /** Which lines are tried at the middle level. */
  mid: { latin: boolean; phrase: boolean; date: boolean; split: boolean; notch: boolean }
}

function plan(text: TypeText, seed: number, face: FaceName, faces: InterlockFaces): Plan | undefined {
  const r = rng(seed)
  const pick = <T,>(a: readonly T[]) => a[Math.floor(r() * a.length)]
  const span = (a: number, b: number) => a + (b - a) * r()
  const chars = [...text.title.replace(/\s/g, '')].length
  if (!chars) return undefined
  // The title is one size, and no piece is a single character
  // cut from its word (a two-character title stays whole); the pieces differ by place, outline and accent.
  // The title frame alone (bleed.ts) sets a two- or three-character title a character to a row.
  const stack = faces.stack === true && chars >= 2 && chars <= 3
  let count = stack ? chars : chars <= 3 ? 1 : Math.min(pick([2, 3, 3, 4]), Math.floor(chars / 2))
  let pieces = stack ? [...text.title.replace(/\s/g, '')] : titlePieces(text.title, count)
  while (!stack && count > 1 && pieces.some((piece) => [...piece.replace(/\s/g, '')].length < 2)) pieces = titlePieces(text.title, (count -= 1))
  const rel = pieces.map(() => 1)
  const rows: Plan['rows'] = []
  pieces.forEach((p, i) => {
    const last = rows[rows.length - 1]
    if (!stack && last && [...p].length <= 2 && last.items.length === 1 && r() < 0.4) last.items.push(i)
    else rows.push({ items: [i] })
  })
  rows.forEach((row, ri) => {
    if (!ri) return
    const ref = pick(rows.slice(0, ri).flatMap((x) => x.items))
    row.hang = { ref, side: pick(['L', 'R'] as const), k: Math.floor(r() * [...pieces[ref]].length) }
  })
  const subtitle = faces.caps ? text.subtitle.toUpperCase() : text.subtitle
  const words = subtitle.split(' ')
  const half = Math.ceil(words.length / 2)
  const on = faces.middle !== false
  const mid = { latin: on && subtitle.length <= 18 && r() < 0.75, phrase: on && r() < 0.8, date: on && r() < 0.75, split: on && r() < 0.5, notch: on && r() < 0.7 }
  const accent = Math.floor(r() * pieces.length)
  return {
    mid,
    face,
    faces,
    pieces,
    stack,
    rel,
    rows,
    accent,
    // An outline is one piece of several, never the whole title.
    // A plain lockup gives its accent to the Latin line every other time: the references colour by role
    // (some set the Latin in the second colour), not only by title piece.
    style: ((style) => ((pieces.length === 1 || stack) && style === 'outline' ? 'none' : style === 'none' && faces.middle !== false && (accent + pieces.length) % 2 === 0 ? 'latin' : style))(pick(['outline', 'accent', 'none', 'accent'] as const)),
    latin: { row: Math.floor(r() * rows.length), side: ((side) => (stack ? 'under' : side))(rows.length === 1 || mid.latin ? pick(['under', 'over', 'under'] as const) : pick(['after', 'before', 'after', 'before', 'under'] as const)), va: pick(['bottom', 'top'] as const), rel: span(0.26, 0.38), lines: subtitle.length > 18 ? [words.slice(0, half).join(' '), words.slice(half).join(' ')] : [subtitle] },
    // A stacked title is a column: its lines stand under it, none beside it.
    info: { mode: ((mode) => (stack || faces.flat ? 'h' : mode))(pick(['vR', 'vL', 'h'] as const)), rel: span(0.11, 0.14), anchor: Math.floor(r() * rows.length) },
    date: { mode: pick(['centre', 'left', 'anchor'] as const), rel: span(0.1, 0.12), anchor: Math.floor(r() * rows.length) },
  }
}

/** The size at which `face` sets `line` with the ink height (top to baseline) the serif italic has at `size`. */
export function latinSize(size: number, line: string, face: FaceName) {
  if (face === 'italic') return size
  const tall = (f: FaceName) => { const run: TypeRun = { role: 'latin', text: line, face: f, size: 100, x: 0, y: 0 }; return baselineInk(run) - inkOf(run).t }
  return Math.max(12, Math.round((size * tall('italic')) / Math.max(1, tall(face))))
}

function lay(p: Plan, text: TypeText, S: number): { runs: TypeRun[]; relations: Relation[]; mid: string } | undefined {
  const runs: TypeRun[] = []
  const relations: Relation[] = []
  const A = (i: number) => abs(runs[i])
  const U = (ids: number[]) => union(ids.map(A))
  const charLine = (i: number, k: number, side: 'L' | 'R') => runs[i].x + (side === 'L' ? charInk(runs[i], k).l : charInk(runs[i], k).r)
  const pieceRun: number[] = []
  const rowIds: number[][] = []
  let bottom = 0
  for (const [ri, row] of p.rows.entries()) {
    const ids: number[] = []
    for (const [k, pi] of row.items.entries()) {
      const run: TypeRun = { role: 'title', text: p.pieces[pi], face: p.face, size: Math.round(S * p.rel[pi]), x: 0, y: 0, outline: p.accent === pi && p.style === 'outline' && !p.faces.wide, accent: p.accent === pi && p.style === 'accent', wide: p.faces.wide }
      runs.push(run)
      const i = runs.length - 1
      ids.push(i)
      pieceRun[pi] = i
      if (k > 0) {
        run.x = A(i - 1).r + STEP.tight - inkOf(run).l
        relations.push({ kind: 'gap', axis: 'x', a: { runs: [i - 1], edge: 'r' }, b: { runs: [i], edge: 'l' }, step: STEP.tight })
      }
    }
    const rowGap = S >= 150 ? STEP.item : STEP.tight
    // Pieces of a row stand on one ink bottom; the row sits one step under the rows above it.
    const rb = ri === 0 ? 0 : bottom + rowGap - Math.min(...ids.map((i) => inkOf(runs[i]).t - inkOf(runs[i]).b))
    for (const i of ids) runs[i].y = rb - inkOf(runs[i]).b
    for (const i of ids.slice(1)) relations.push({ kind: 'align', axis: 'y', a: { runs: [i], edge: 'b' }, b: { runs: [ids[0]], edge: 'b' } })
    // A mark closes the title: after the last row's last piece, a tight step from its ink, made to that piece.
    if (p.faces.marks?.title && ri === p.rows.length - 1) {
      const near = runs[ids[ids.length - 1]]
      const mark = markFor(p.faces.marks.title, near)
      mark.accent = p.style !== 'accent'
      mark.y = near.y
      mark.x = abs(near).r + STEP.tight - inkOf(mark).l
      runs.push(mark)
      ids.push(runs.length - 1)
      relations.push({ kind: 'gap', axis: 'x', a: { runs: [runs.length - 2], edge: 'r' }, b: { runs: [runs.length - 1], edge: 'l' }, step: STEP.tight })
    }
    if (ri > 0 && p.stack) {
      // A column of single characters: each glyph's ink is centred on the first row's, as a centred text frame sets it
      // (the glyphs' ink widths differ by a few px, so neither edge is a line).
      relations.push({ kind: 'gap', axis: 'y', a: { runs: rowIds.flat(), edge: 'b' }, b: { runs: ids, edge: 't' }, step: rowGap })
      const [first, u] = [U(rowIds[0]), U(ids)]
      const dx = (first.l + first.r) / 2 - (u.l + u.r) / 2
      for (const i of ids) runs[i].x += dx
      relations.push({ kind: 'align', axis: 'x', a: { runs: ids, edge: 'cx' }, b: { runs: rowIds[0], edge: 'cx' } })
    } else if (ri > 0 && row.hang) {
      relations.push({ kind: 'gap', axis: 'y', a: { runs: rowIds.flat(), edge: 'b' }, b: { runs: ids, edge: 't' }, step: rowGap })
      const refRun = pieceRun[row.hang.ref]
      const line = charLine(refRun, row.hang.k, row.hang.side)
      const u = U(ids)
      const dx = row.hang.side === 'L' ? line - u.l : line - u.r
      for (const i of ids) runs[i].x += dx
      relations.push({ kind: 'align', axis: 'x', a: { runs: ids, edge: row.hang.side === 'L' ? 'l' : 'r' }, b: { runs: [refRun], edge: row.hang.side === 'L' ? 'l' : 'r', k: row.hang.k } })
      // The free edge: a piece that ends within a tight step of an edge of a piece above it reads as a miss, not
      // as a stagger. Its tracking closes the rest, so both of its edges stand on ink lines.
      if (ids.length === 1 && [...runs[ids[0]].text].length > 1) {
        const run = runs[ids[0]]
        const free = row.hang.side === 'L' ? 'r' : 'l'
        const near = rowIds.flat().map((i) => ({ i, at: A(i)[free] })).sort((a, b) => Math.abs(a.at - A(ids[0])[free]) - Math.abs(b.at - A(ids[0])[free]))[0]
        const rest = near ? (free === 'r' ? near.at - A(ids[0]).r : A(ids[0]).l - near.at) : 0
        if (near && Math.abs(rest) > 0.3 && Math.abs(rest) <= STEP.tight) {
          const gaps = [...run.text].length - 1
          for (let it = 0; it < 3; it += 1) {
            run.tracking = Math.round(((run.tracking ?? 0) + (free === 'r' ? near.at - A(ids[0]).r : A(ids[0]).l - near.at) / gaps) * 100) / 100
            run.x += row.hang.side === 'L' ? line - A(ids[0]).l : line - A(ids[0]).r
          }
          if ((run.tracking ?? 0) < 0) return undefined
          relations.push({ kind: 'align', axis: 'x', a: { runs: ids, edge: free }, b: { runs: [near.i], edge: free } })
        }
      }
      const pu = U(rowIds.flat())
      const u2 = U(ids)
      const overlap = Math.min(pu.r, u2.r) - Math.max(pu.l, u2.l)
      if (overlap < 0.3 * Math.min(pu.r - pu.l, u2.r - u2.l)) return undefined
      if (Math.abs(u2.l - pu.l) < 4 && Math.abs(u2.r - pu.r) < 4) return undefined
    }
    bottom = U(ids).b
    rowIds.push(ids)
  }
  const titleIds = rowIds.flat()
  // Two rows whose edges stand within a tight step of each other, and not on one line, read as a miss.
  for (const [a, row] of p.stack ? [] : rowIds.entries()) {
    for (const other of rowIds.slice(a + 1)) {
      for (const edge of ['l', 'r'] as const) {
        const d = Math.abs(U(row)[edge] - U(other)[edge])
        if (d > TOL / 4 && d <= STEP.tight) return undefined
      }
    }
  }
  // The middle level: a line set as wide as the title's ink, kept when its ink is then between A/low and A/high.
  const tall = (run: TypeRun) => (run.role === 'info' ? inkOf(run).b : baselineInk(run)) - inkOf(run).t
  const A0 = Math.max(...titleIds.map((i) => inkOf(runs[i]).b - inkOf(runs[i]).t))
  const titleBox = U(titleIds)
  // A line of the middle level touches both ink edges of the title, and it gets there by its size alone: tracking
  // closes only the rest a whole px of size leaves (`REST`). A line the height cap stops short of the width is no
  // middle line: it stays small text at the face's own fit and does not fill the width.
  const fit = (run: TypeRun, high: number) => {
    const wide = () => inkOf(run).r - inkOf(run).l
    const size = (value: number) => {
      run.size = Math.max(12, Math.round(value))
    }
    const W = titleBox.r - titleBox.l
    for (let it = 0; it < 3; it += 1) size((run.size * W) / Math.max(1, wide()))
    if (tall(run) > A0 / high) size(Math.floor((run.size * A0) / high / tall(run)))
    // Under a stacked title the column is narrow: a line that fills it is kept at any height.
    if (!p.stack && tall(run) < (A0 / MIDDLE.low) * 1.02) return false
    const gaps = [...run.text].length - 1
    const most = run.size * REST
    for (let it = 0; it < 3 && gaps > 0; it += 1) run.tracking = Math.round(((run.tracking ?? 0) + (W - wide()) / gaps) * 100) / 100
    if (gaps > 0 && Math.abs(run.tracking ?? 0) > most) return false
    if (run.tracking === 0) delete run.tracking
    return Math.abs(W - wide()) <= 0.5
  }
  const made = { latin: false, phrase: false, date: false, notch: false }
  // The step under a set of runs: from a Latin baseline it grows until the descenders clear.
  const stepUnder = (ids: number[], step: number) => {
    const low = ids.map((i) => runs[i]).find((run) => run.role === 'latin' && !run.vertical && Math.abs(run.y + baselineInk(run) - opticalBottom(ids.map((j) => runs[j]))) < 0.01)
    return low ? baselineStep(low, step) : step
  }
  // The Latin subtitle beside one row, an item step from its ink, on the row's ink bottom or top.
  const latIds: number[] = []
  if (text.subtitle.trim()) {
    // Under the title means under its last row, over it over its first: between two rows the gaps would follow neither.
    const L = { ...p.latin, row: p.latin.side === 'under' ? rowIds.length - 1 : p.latin.side === 'over' ? 0 : p.latin.row }
    const size = latinSize(Math.max(18, Math.round(S * L.rel)), L.lines[0], p.faces.latin)
    let sizes = L.lines.map(() => size)
    let spreads: (number | undefined)[] = []
    // Over or under the title the line fills its width whenever any line of the middle level is on; a short line between full ones reads as a miss.
    if ((p.stack || p.mid.latin || p.mid.phrase || p.mid.date) && L.lines.length === 1 && (L.side === 'under' || L.side === 'over')) {
      const probe = (line: string): TypeRun => ({ role: 'latin', text: line, face: p.faces.latin, size, x: 0, y: 0 })
      // Two words under the title may take a line each, each as wide as the title, at two sizes.
      const words = L.lines[0].split(' ')
      const two = (p.mid.split || p.stack) && L.side === 'under' && words.length >= 2 ? [words.slice(0, Math.ceil(words.length / 2)).join(' '), words.slice(Math.ceil(words.length / 2)).join(' ')].map(probe) : []
      const one = probe(L.lines[0])
      if (two.length && two.every((run) => fit(run, MIDDLE.latin)) && Math.abs(two[0].size - two[1].size) >= 4) {
        L.lines = two.map((run) => run.text)
        sizes = two.map((run) => run.size)
        spreads = two.map((run) => run.tracking)
        made.latin = true
      } else if (fit(one, MIDDLE.latin)) {
        sizes = [one.size]
        spreads = [one.tracking]
        made.latin = true
      }
    }
    // A line that does not fill the width is small text: it stays under a quarter of the title.
    if (!made.latin && (L.side === 'under' || L.side === 'over')) {
      const probe: TypeRun = { role: 'latin', text: L.lines[0], face: p.faces.latin, size, x: 0, y: 0 }
      const most = (A0 / MIDDLE.low) * 0.9
      if (tall(probe) > most) sizes = L.lines.map(() => Math.max(12, Math.floor((size * most) / tall(probe))))
    }
    const lead = Math.round(sizes[0] * 1.1)
    let near = false
    // A fitted line hangs on the title's ink edges, any other on its row's.
    const hung = made.latin ? titleIds : rowIds[L.row]
    const rU = U(rowIds[L.row])
    const hU = U(hung)
    L.lines.forEach((line, k) => {
      runs.push({ role: 'latin', text: line, face: p.faces.latin, size: sizes[k], x: 0, y: 0, group: 'latin', accent: p.style === 'latin', ...(spreads[k] ? { tracking: spreads[k] } : {}) })
      latIds.push(runs.length - 1)
    })
    if (L.side === 'under' || L.side === 'over') {
      // Above or below the row, an item step from its ink, on the row's left or right ink edge (`va` picks the edge).
      const edge = L.va === 'bottom' ? 'l' : 'r'
      // Over the row the line stands on its baseline: descenders hang into the gap, so the step grows until they clear.
      const overStep = baselineStep(runs[latIds[latIds.length - 1]], STEP.item)
      latIds.forEach((i, k) => {
        const run = runs[i]
        run.x = edge === 'l' ? hU.l - inkOf(run).l : hU.r - inkOf(run).r
        relations.push({ kind: 'align', axis: 'x', a: { runs: [i], edge }, b: { runs: hung, edge } })
        // A line that ends within a section step of the other edge reads as a miss of it: it fills the width or stands clearly short.
        for (const box of [hU, titleBox]) {
          const rest = edge === 'l' ? box.r - A(i).r : A(i).l - box.l
          if (!made.latin && Math.abs(rest) > TOL / 2 && Math.abs(rest) < STEP.section) near = true
        }
        if (L.side === 'under' && k > 0 && sizes[k] !== sizes[0]) {
          // The second fitted line stands a step under the first one's baseline.
          const step = baselineStep(runs[latIds[k - 1]], STEP.item)
          run.y = runs[latIds[k - 1]].y + baselineInk(runs[latIds[k - 1]]) + step - inkOf(run).t
          relations.push({ kind: 'gap', axis: 'y', a: { runs: [latIds[k - 1]], edge: 'base' }, b: { runs: [i], edge: 't' }, step })
        } else if (L.side === 'under') run.y = k === 0 ? rU.b + STEP.item - inkOf(run).t : runs[latIds[0]].y + k * lead
      })
      // The gap is to the ink the line stands over: the row's pieces in its columns (an outlined piece is a stroke taller).
      const span = U(latIds)
      const facing = L.side === 'over' ? rowIds[L.row].filter((i) => Math.min(A(i).r, span.r) - Math.max(A(i).l, span.l) > 0) : rowIds[L.row]
      if (L.side === 'over') latIds.forEach((i, k) => { runs[i].y = U(facing).t - overStep - baselineInk(runs[i]) - (latIds.length - 1 - k) * lead })
      if (L.side === 'under') relations.push({ kind: 'gap', axis: 'y', a: { runs: rowIds[L.row], edge: 'b' }, b: { runs: [latIds[0]], edge: 't' }, step: STEP.item })
      else relations.push({ kind: 'gap', axis: 'y', a: { runs: [latIds[latIds.length - 1]], edge: 'base' }, b: { runs: facing, edge: 't' }, step: overStep })
    } else {
      latIds.forEach((i, k) => {
        const run = runs[i]
        if (L.va === 'bottom') run.y = rU.b - baselineInk(run) - (latIds.length - 1 - k) * lead
        else run.y = k === 0 ? rU.t - inkOf(run).t : runs[latIds[0]].y + k * lead
        if (L.side === 'after') {
          run.x = rU.r + STEP.item - inkOf(run).l
          relations.push({ kind: 'gap', axis: 'x', a: { runs: rowIds[L.row], edge: 'r' }, b: { runs: [i], edge: 'l' }, step: STEP.item })
        } else {
          run.x = rU.l - STEP.item - inkOf(run).r
          relations.push({ kind: 'gap', axis: 'x', a: { runs: [i], edge: 'r' }, b: { runs: rowIds[L.row], edge: 'l' }, step: STEP.item })
        }
      })
      if (L.va === 'bottom') relations.push({ kind: 'align', axis: 'y', a: { runs: [latIds[latIds.length - 1]], edge: 'base' }, b: { runs: rowIds[L.row], edge: 'b' } })
      else relations.push({ kind: 'align', axis: 'y', a: { runs: [latIds[0]], edge: 't' }, b: { runs: rowIds[L.row], edge: 't' } })
    }
    if (near) return undefined
  }
  // The second phrase: the first part of the small text, at the middle level, an item under the title on its left ink edge.
  const parts = text.info.split('　').filter(Boolean)
  let small = text.info
  const phraseIds: number[] = []
  if (p.mid.phrase && parts.length && [...parts[0]].length <= 10) {
    const run: TypeRun = { role: 'info', text: parts[0], face: p.faces.info, wide: p.faces.wide, size: 40, x: 0, y: 0 }
    // A phrase too short to spread over the title takes the next part with it.
    let taken = 1
    let fitted = fit(run, MIDDLE.han)
    if (!fitted && parts.length > 1 && [...parts[0], ...parts[1]].length <= 10) {
      Object.assign(run, { text: `${parts[0]} ${parts[1]}`, size: 40, tracking: undefined })
      delete run.tracking
      taken = 2
      fitted = fit(run, MIDDLE.han)
    }
    if (fitted) {
      const above = [...titleIds, ...latIds]
      const step = stepUnder(above, STEP.item)
      run.y = opticalBottom(above.map((i) => runs[i])) + step - inkOf(run).t
      run.x = titleBox.l - inkOf(run).l
      runs.push(run)
      phraseIds.push(runs.length - 1)
      relations.push({ kind: 'gap', axis: 'y', a: { runs: above, edge: 'ob' }, b: { runs: phraseIds, edge: 't' }, step })
      relations.push({ kind: 'align', axis: 'x', a: { runs: phraseIds, edge: 'l' }, b: { runs: titleIds, edge: 'l' } })
      small = parts.slice(taken).join('　')
      made.phrase = true
    }
  }
  // The date at the middle level: in the Latin face, as wide as the title, an item step under the lines above it.
  const dateIds: number[] = []
  if (text.date.trim() && p.mid.date && !p.faces.marks?.date && [...text.date].length <= 16) {
    const run: TypeRun = { role: 'date', text: text.date, face: p.faces.latin, size: 40, x: 0, y: 0 }
    if (missingIn(run).length) run.face = p.faces.date
    if (fit(run, MIDDLE.han)) {
      const above = [...titleIds, ...latIds, ...phraseIds]
      const step = stepUnder(above, STEP.item)
      run.y = opticalBottom(above.map((i) => runs[i])) + step - inkOf(run).t
      run.x = titleBox.l - inkOf(run).l
      runs.push(run)
      dateIds.push(runs.length - 1)
      relations.push({ kind: 'gap', axis: 'y', a: { runs: above, edge: 'ob' }, b: { runs: dateIds, edge: 't' }, step })
      relations.push({ kind: 'align', axis: 'x', a: { runs: dateIds, edge: 'l' }, b: { runs: titleIds, edge: 'l' } })
      made.date = true
    }
  }
  // The notch: where a title row ends short of the title's ink, up to two parts of the small text stand in the
  // space beside it, an item step from the row's ink, one on the row's ink top and one on its ink bottom.
  if (p.mid.notch && !p.faces.marks?.info && small.trim() && (!latIds.length || p.latin.side === 'under' || p.latin.side === 'over')) {
    const rest = small.split('　').filter(Boolean)
    const size = Math.max(13, Math.round(S * p.info.rel))
    const make = (part: string): TypeRun => ({ role: 'info', text: part, face: p.faces.info, wide: p.faces.wide, size, x: 0, y: 0, group: 'notch' })
    for (const ids of rowIds) {
      const u = U(ids)
      const side = titleBox.r - u.r >= titleBox.l - u.l + 1 ? 'r' : 'l'
      const free = (side === 'r' ? titleBox.r - u.r : u.l - titleBox.l) - STEP.item
      const fits = rest.slice(0, 2).map(make).filter((run) => inkOf(run).r - inkOf(run).l <= free)
      // Two parts need the row's height between them: more than a section step, so the eye reads no gap there.
      if (!fits.length || (fits.length === 2 && u.b - u.t - 2 * (inkOf(fits[0]).b - inkOf(fits[0]).t) <= STEP.section + TOL)) continue
      fits.forEach((run, k) => {
        run.x = side === 'r' ? u.r + STEP.item - inkOf(run).l : u.l - STEP.item - inkOf(run).r
        run.y = k === 0 ? u.t - inkOf(run).t : u.b - inkOf(run).b
        runs.push(run)
        const i = runs.length - 1
        relations.push(side === 'r' ? { kind: 'gap', axis: 'x', a: { runs: ids, edge: 'r' }, b: { runs: [i], edge: 'l' }, step: STEP.item } : { kind: 'gap', axis: 'x', a: { runs: [i], edge: 'r' }, b: { runs: ids, edge: 'l' }, step: STEP.item })
        relations.push({ kind: 'align', axis: 'y', a: { runs: [i], edge: k === 0 ? 't' : 'b' }, b: { runs: ids, edge: k === 0 ? 't' : 'b' } })
      })
      small = rest.slice(fits.length === rest.slice(0, 2).length ? fits.length : 0).join('　')
      // A part that did not fit keeps the small text whole: nothing is set twice.
      if (fits.length !== rest.slice(0, 2).length) {
        runs.splice(-fits.length, fits.length)
        relations.splice(-2 * fits.length, 2 * fits.length)
      } else made.notch = true
      break
    }
  }
  // The small text: a column hung on the top row, or a line an item under the lockup.
  if (small.trim()) {
    const size = Math.max(13, Math.round(S * p.info.rel))
    const info: TypeRun = { role: 'info', text: small, face: p.faces.info, wide: p.faces.wide, size, x: 0, y: 0, vertical: p.info.mode !== 'h' }
    runs.push(info)
    const ii = runs.length - 1
    // A mark leads the small text: before a line, over a column, a tight step from its ink.
    const lead = p.faces.marks?.info ? markFor(p.faces.marks.info, info) : undefined
    const li = lead ? runs.push(lead) - 1 : -1
    const own = lead ? [li, ii] : [ii]
    if (info.vertical) {
      const tU = U(rowIds[0])
      info.y = tU.t - inkOf(info).t
      if (lead) {
        lead.y = tU.t - inkOf(lead).t
        info.y = tU.t + (inkOf(lead).b - inkOf(lead).t) + STEP.tight - inkOf(info).t
        relations.push({ kind: 'gap', axis: 'y', a: { runs: [li], edge: 'b' }, b: { runs: [ii], edge: 't' }, step: STEP.tight })
      }
      relations.push({ kind: 'align', axis: 'y', a: { runs: own, edge: 't' }, b: { runs: rowIds[0], edge: 't' } })
      if (p.info.mode === 'vR') {
        info.x = tU.r + STEP.item - inkOf(info).l
        relations.push({ kind: 'gap', axis: 'x', a: { runs: rowIds[0], edge: 'r' }, b: { runs: [ii], edge: 'l' }, step: STEP.item })
      } else {
        info.x = tU.l - STEP.item - inkOf(info).r
        relations.push({ kind: 'gap', axis: 'x', a: { runs: [ii], edge: 'r' }, b: { runs: rowIds[0], edge: 'l' }, step: STEP.item })
      }
      // The mark stands on the column's centre line.
      if (lead) lead.x = (A(ii).l + A(ii).r) / 2 - (inkOf(lead).l + inkOf(lead).r) / 2
    } else {
      const above = [...titleIds, ...latIds, ...phraseIds, ...dateIds]
      const step = stepUnder(above, STEP.item)
      info.y = opticalBottom(above.map((i) => runs[i])) + step - inkOf(info).t
      relations.push({ kind: 'gap', axis: 'y', a: { runs: above, edge: 'ob' }, b: { runs: [ii], edge: 't' }, step })
      const anchor = rowIds[p.info.anchor]
      info.x = U(anchor).l - inkOf(info).l
      if (lead) {
        // The mark takes the line's place on the edge; the text follows it.
        lead.x = U(anchor).l - inkOf(lead).l
        lead.y = info.y
        info.x += inkOf(lead).r - inkOf(lead).l + STEP.tight
        relations.push({ kind: 'gap', axis: 'x', a: { runs: [li], edge: 'r' }, b: { runs: [ii], edge: 'l' }, step: STEP.tight })
      }
      relations.push({ kind: 'align', axis: 'x', a: { runs: own, edge: 'l' }, b: { runs: anchor, edge: 'l' } })
    }
  }
  // The date outside the middle level, a section step under the group.
  if (text.date.trim() && !made.date) {
    const size = Math.max(13, Math.round(S * p.date.rel))
    const date: TypeRun = { role: 'date', text: text.date, face: p.faces.date, size, x: 0, y: 0 }
    const group = runs.map((_, i) => i)
    const gU = U(group)
    const under = STEP.section
    runs.push(date)
    const di = runs.length - 1
    date.y = opticalBottom(group.map((i) => runs[i])) + under - inkOf(date).t
    relations.push({ kind: 'gap', axis: 'y', a: { runs: group, edge: 'ob' }, b: { runs: [di], edge: 't' }, step: under })
    // A mark leads the date, a tight step before its ink; the two are placed as one.
    const lead = p.faces.marks?.date ? markFor(p.faces.marks.date, date) : undefined
    const li = lead ? runs.push(lead) - 1 : -1
    const own = lead ? [li, di] : [di]
    const shift = lead ? inkOf(lead).r - inkOf(lead).l + STEP.tight : 0
    if (lead) relations.push({ kind: 'gap', axis: 'x', a: { runs: [li], edge: 'r' }, b: { runs: [di], edge: 'l' }, step: STEP.tight })
    if (p.date.mode === 'centre') {
      date.x = (gU.l + gU.r) / 2 - (inkOf(date).l + inkOf(date).r) / 2 + shift / 2
      relations.push({ kind: 'align', axis: 'x', a: { runs: own, edge: 'cx' }, b: { runs: group, edge: 'cx' } })
    } else {
      const anchor = p.date.mode === 'left' ? group : rowIds[p.date.anchor]
      date.x = U(anchor).l - inkOf(date).l + shift
      relations.push({ kind: 'align', axis: 'x', a: { runs: own, edge: 'l' }, b: { runs: anchor, edge: 'l' } })
    }
    if (lead) {
      lead.y = date.y
      lead.x = A(di).l - shift - inkOf(lead).l
    }
  }
  if (!clear(runs)) return undefined
  return { runs, relations, mid: `${+made.latin}${+made.phrase}${+made.date}${+made.notch}` }
}

/** One interlocked lockup for this plan, its ink width `width` px, centred optically on the page (left where it was laid with no page). */
function solve(p: Plan, text: TypeText, page: { width: number; height: number } | undefined, width: number) {
  let S = 110
  let laid = lay(p, text, S)
  for (let it = 0; it < 4 && laid; it += 1) {
    const u = union(laid.runs.filter((r) => r.role !== 'date').map(abs))
    S = Math.round((S * width) / (u.r - u.l))
    laid = lay(p, text, S)
  }
  if (!laid) return undefined
  if (page && !centre(laid.runs, page.width, page.height, 56)) return undefined
  // On the page the lockup keeps to TALLEST of its height (the references stand at 29–63%); a taller one is solved narrower.
  const all = union(laid.runs.map(abs))
  if (page && all.b - all.t > TALLEST * page.height) return undefined
  return laid
}

/** The tallest a placed lockup stands, as a share of the page's height. */
export const TALLEST = 0.62

/** The lines of a lockup at the middle level: not the title, ink height from A/4 up to under A. */
export function middleLines(runs: TypeRun[]) {
  const tall = (run: TypeRun) => (run.role === 'latin' || run.role === 'date' ? baselineInk(run) : inkOf(run).b) - inkOf(run).t
  const A0 = Math.max(0, ...runs.filter((run) => run.role === 'title').map((run) => inkOf(run).b - inkOf(run).t))
  return runs.filter((run) => run.role !== 'title' && !run.vertical && [...run.text].length > 1 && tall(run) >= A0 / MIDDLE.low && tall(run) < A0 / 1.6).length
}

/** Scores a lockup against the interlock profile: ink boxes fill about 0.75 of the lockup, which is about square, with 2–7 hung ink lines. */
/**
 * How far the title's centre of ink mass stands from the lockup's centre line, as a share of the lockup's
 * width. The lockups that passed the sample review stay within 0.12, the ones judged unbalanced stand at 0.22.
 */
export const BALANCE_MAX = 0.12
export function titleOffset(runs: TypeRun[]) {
  const u = union(runs.filter((r) => r.role !== 'date').map(abs))
  let [mx, n] = [0, 0]
  for (const run of runs) {
    if (run.role !== 'title') continue
    const k = inkOf(run)
    mx += (run.x + k.cx) * k.n
    n += k.n
  }
  return n ? Math.abs(mx / n - (u.l + u.r) / 2) / Math.max(1, u.r - u.l) : 0
}

function score(runs: TypeRun[], relations: Relation[]) {
  const body = runs.filter((r) => r.role !== 'date').map(abs)
  const u = union(body)
  const area = body.reduce((s, b) => s + (b.r - b.l) * (b.b - b.t), 0) / ((u.r - u.l) * (u.b - u.t))
  const lines = relations.filter((r) => r.kind === 'align' && r.axis === 'x').length
  return -Math.abs(Math.min(1, area) - 0.75) * 4 - Math.abs(Math.log((u.b - u.t) / (u.r - u.l) / 1.05)) * 0.8 - Math.max(0, 2 - lines) * 0.5 - Math.max(0, lines - 7) * 0.3 - titleOffset(runs) * 3 + Math.min(3, middleLines(runs)) * 0.35
}

export function interlockLayouts(text: TypeText, page: { width: number; height: number }, seed: number, tries = 120, faces: InterlockFaces = INTERLOCK_FACES): TypeLayout[] {
  const short = Math.min(page.width, page.height)
  const at = (shares: number[]) => shares.flatMap((share) => lockups(text, page, page, Math.min(share * short, page.width - 2 * 56), seed, share * 100, tries, faces))
  const out = at([0.54, 0.62])
  return out.length ? out : at([0.46, 0.4])
}

/**
 * Interlocked lockups solved at one ink width, for a page that also holds a picture: not placed (the picture poster
 * places the pair). The lockup is solved at that width, never scaled, so its gaps stay on the ladder.
 */
export function interlockLockups(text: TypeText, page: { width: number; height: number }, width: number, seed: number, tries = 120, faces: InterlockFaces = INTERLOCK_FACES): TypeLayout[] {
  return lockups(text, undefined, page, width, seed, 0, tries, faces)
}

function lockups(text: TypeText, place: { width: number; height: number } | undefined, page: { width: number; height: number }, width: number, seed: number, salt: number, tries: number, faces: InterlockFaces): TypeLayout[] {
  const out: TypeLayout[] = []
  for (const face of faces.titles) {
    for (let k = 0; k < tries; k += 1) {
      const p = plan(text, seed * 7919 + k * 31 + (face === 'hanSong' ? 0 : 17) + salt, face, faces)
      if (!p) return out
      const laid = solve(p, text, place, width)
      if (!laid || titleOffset(laid.runs) > BALANCE_MAX || offLadder(laid.runs).length) continue
      const sig = `${face}-${p.rows.map((r) => r.items.length).join('')}-${p.info.mode}-${p.latin.side}-${p.style}-m${laid.mid}${p.faces.marks ? `-${Object.entries(p.faces.marks).map(([k, v]) => `${k[0]}${v}`).join('')}` : ''}`
      out.push({ ...laid, width: page.width, height: page.height, sig, score: score(laid.runs, laid.relations) + (laid.mid[3] === '1' ? 0.25 : 0) })
    }
  }
  return out
}
