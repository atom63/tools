import { abs, rng, STEP, union, type Relation, type TypeLayout } from './common'
import { titlePieces } from '../poster'
import { inkOf, type TypeRun } from './setter'
import type { TypeText } from './text'

/**
 * Page-grid posters (the grid dimension, measured on reference posters): the type hangs on the
 * page's margins and column lines, not on itself. Every edge that meets a margin or a column line meets it
 * with its ink.
 *
 * - `justified`: one column; every title row and the Latin row are sized so their ink spans the
 *   page from margin to margin; the rows sit a tight step apart from the top margin; the info and the date
 *   share the bottom margin, one at each side.
 * - `column`: the title set vertical in a column whose ink runs from the top margin to the bottom
 *   margin at one side; the Latin subtitle hangs from the top margin at the other side, the info under it,
 *   the date on the bottom margin.
 * - `columns` is in ladder.ts: the six-column grid, sized by a type-size ladder.
 *
 * The margin is 3% of the short side, on the poster ladder (24 px at 800).
 */
export const GRID_STRUCTURES = ['justified', 'column'] as const
export type GridStructure = (typeof GRID_STRUCTURES)[number]

const MARGIN = 24
/** Small text: info and date, px at the 800 px short side. */
const SMALL = 16

interface Laid {
  runs: TypeRun[]
  relations: Relation[]
}

/** Sizes a horizontal run so its ink is exactly `width` wide (ink scales with the size). */
function fitWidth(run: TypeRun, width: number) {
  for (let i = 0; i < 3; i += 1) {
    const k = inkOf(run)
    run.size = (run.size * width) / Math.max(1, k.r - k.l)
  }
}

/** Sizes a vertical run so its ink is exactly `height` tall. */
function fitHeight(run: TypeRun, height: number) {
  for (let i = 0; i < 4; i += 1) {
    const k = inkOf(run)
    run.size = (run.size * height) / Math.max(1, k.b - k.t)
  }
}

/** Puts a run's ink edge on a line. */
function put(run: TypeRun, edge: 'l' | 'r' | 't' | 'b', value: number) {
  const k = inkOf(run)
  if (edge === 'l') run.x = value - k.l
  else if (edge === 'r') run.x = value - k.r
  else if (edge === 't') run.y = value - k.t
  else run.y = value - k.b
}

const at = (i: number, edge: 'l' | 'r' | 't' | 'b', c: number): Relation => ({ kind: 'align', axis: edge === 'l' || edge === 'r' ? 'x' : 'y', a: { runs: [i], edge }, b: { c } })

function small(text: TypeText) {
  const info = text.info.split('　').filter(Boolean).join('  ')
  return { info, date: text.date }
}

function justified(text: TypeText, page: { width: number; height: number }, seed: number): Laid | undefined {
  const r = rng(seed)
  const { width: W, height: H } = page
  const chars = [...text.title.replace(/\s/g, '')].length
  if (!chars) return undefined
  const n = chars <= 2 ? 1 : Math.min(chars, 1 + Math.floor(r() * 4))
  const pieces = titlePieces(text.title, n)
  const runs: TypeRun[] = []
  const relations: Relation[] = []
  const rows: TypeRun[] = pieces.map((piece) => ({ role: 'title', text: piece, face: 'hanSans', size: 100, x: 0, y: 0 }))
  const latinFirst = r() < 0.4
  if (text.subtitle) {
    const latin: TypeRun = { role: 'latin', text: text.subtitle.toUpperCase(), face: 'grotesk', size: 100, x: 0, y: 0 }
    if (latinFirst) rows.unshift(latin)
    else rows.push(latin)
  }
  for (const row of rows) {
    fitWidth(row, W - 2 * MARGIN)
    put(row, 'l', MARGIN)
    const i = runs.push(row) - 1
    relations.push(at(i, 'l', MARGIN), at(i, 'r', W - MARGIN))
  }
  // Sizes of neighbouring title rows stay within 2.4x, or the stack reads as two posters.
  const sizes = runs.filter((run) => run.role === 'title').map((run) => run.size)
  for (let i = 1; i < sizes.length; i += 1) if (Math.max(sizes[i], sizes[i - 1]) / Math.min(sizes[i], sizes[i - 1]) > 2.4) return undefined
  // Justified both ways: the first row's ink on the top margin, the last row's a section above the footer,
  // the space between them shared equally, ink to ink (a single row stays on the top margin).
  const footTop = H - MARGIN - (text.info || text.date ? SMALL + STEP.section : 0)
  const inkH = runs.reduce((sum, run) => sum + inkOf(run).b - inkOf(run).t, 0)
  const gap = runs.length > 1 ? (footTop - MARGIN - inkH) / (runs.length - 1) : 0
  if (runs.length > 1 && gap < STEP.tight) return undefined
  let top = MARGIN
  for (const [i, row] of runs.entries()) {
    put(row, 't', top)
    if (i === 0) relations.push(at(i, 't', MARGIN))
    if (i === runs.length - 1 && i > 0) relations.push(at(i, 'b', footTop))
    top = abs(row).b + gap
  }
  footer(runs, relations, text, page)
  return { runs, relations }
}

/** Info at the bottom-left margin corner, the date at the bottom-right, sharing the bottom margin. */
function footer(runs: TypeRun[], relations: Relation[], text: TypeText, page: { width: number; height: number }) {
  const { info, date } = small(text)
  const { width: W, height: H } = page
  if (info) {
    const run: TypeRun = { role: 'info', text: info, face: 'hanText', size: SMALL, x: 0, y: 0, group: 'foot' }
    put(run, 'l', MARGIN)
    put(run, 'b', H - MARGIN)
    const i = runs.push(run) - 1
    relations.push(at(i, 'l', MARGIN), at(i, 'b', H - MARGIN))
  }
  if (date) {
    const run: TypeRun = { role: 'date', text: date, face: 'mono', size: SMALL, x: 0, y: 0, group: 'foot' }
    put(run, 'r', W - MARGIN)
    put(run, 'b', H - MARGIN)
    const i = runs.push(run) - 1
    relations.push(at(i, 'r', W - MARGIN), at(i, 'b', H - MARGIN))
  }
}

function column(text: TypeText, page: { width: number; height: number }, seed: number): Laid | undefined {
  const r = rng(seed)
  const { width: W, height: H } = page
  const title = text.title.replace(/\s/g, '')
  if (!title) return undefined
  const right = r() < 0.6
  const runs: TypeRun[] = []
  const relations: Relation[] = []
  const col: TypeRun = { role: 'title', text: title, face: 'hanSans', size: 100, x: 0, y: 0, vertical: true }
  fitHeight(col, H - 2 * MARGIN)
  put(col, 't', MARGIN)
  put(col, right ? 'r' : 'l', right ? W - MARGIN : MARGIN)
  runs.push(col)
  relations.push(at(0, 't', MARGIN), at(0, 'b', H - MARGIN), at(0, right ? 'r' : 'l', right ? W - MARGIN : MARGIN))
  const colInk = abs(col)
  if (colInk.r - colInk.l > 0.34 * W) return undefined
  // The other side: from the margin to a group step short of the title column.
  const x0 = right ? MARGIN : colInk.r + STEP.group
  const x1 = right ? colInk.l - STEP.group : W - MARGIN
  const free = x1 - x0
  let top = MARGIN
  if (text.subtitle) {
    const words = text.subtitle.toUpperCase().split(/\s+/).filter(Boolean)
    const share = 0.55 + r() * 0.35
    words.forEach((word, wi) => {
      const run: TypeRun = { role: 'latin', text: word, face: 'grotesk', size: 100, x: 0, y: 0, group: 'latin' }
      fitWidth(run, free * share)
      // One size for every word: the first word's.
      if (wi > 0) run.size = runs[runs.length - 1].size
      put(run, 'l', x0)
      put(run, 't', top)
      const i = runs.push(run) - 1
      relations.push(at(i, 'l', x0))
      if (wi === 0) relations.push(at(i, 't', MARGIN))
      else relations.push({ kind: 'gap', axis: 'y', a: { runs: [i - 1], edge: 'b' }, b: { runs: [i], edge: 't' }, step: STEP.tight })
      top = abs(run).b + STEP.tight
    })
    if (Math.max(...runs.slice(1).map((run) => abs(run).r)) > x1) return undefined
    top += STEP.section - STEP.tight
  }
  const { info, date } = small(text)
  if (info) {
    const run: TypeRun = { role: 'info', text: info, face: 'hanText', size: SMALL, x: 0, y: 0 }
    put(run, 'l', x0)
    put(run, 't', top)
    const i = runs.push(run) - 1
    relations.push(at(i, 'l', x0))
    if (i > 1) relations.push({ kind: 'gap', axis: 'y', a: { runs: [i - 1], edge: 'b' }, b: { runs: [i], edge: 't' }, step: STEP.section })
    if (abs(run).r > x1) return undefined
  }
  if (date) {
    const run: TypeRun = { role: 'date', text: date, face: 'mono', size: SMALL * 2, x: 0, y: 0 }
    put(run, 'l', x0)
    put(run, 'b', H - MARGIN)
    const i = runs.push(run) - 1
    relations.push(at(i, 'l', x0), at(i, 'b', H - MARGIN))
    if (abs(run).r > x1) return undefined
  }
  return { runs, relations }
}

const MAKERS = { justified, column }

export function gridLayouts(text: TypeText, page: { width: number; height: number }, seed: number, structure: GridStructure, tries = 24): TypeLayout[] {
  const out: TypeLayout[] = []
  for (let k = 0; k < tries; k += 1) {
    const laid = MAKERS[structure](text, page, seed * 31 + k)
    if (!laid) continue
    const u = union(laid.runs.map(abs))
    if (u.l < MARGIN - 1 || u.t < MARGIN - 1 || u.r > page.width - MARGIN + 1 || u.b > page.height - MARGIN + 1) continue
    // Clearance between different elements: a tight step at least.
    const boxes = laid.runs.map(abs)
    let ok = true
    for (let a = 0; a < boxes.length && ok; a += 1) {
      for (let b = a + 1; b < boxes.length; b += 1) {
        if (laid.runs[a].group && laid.runs[a].group === laid.runs[b].group) continue
        const [x, y] = [boxes[a], boxes[b]]
        if (Math.max(y.l - x.r, x.l - y.r, y.t - x.b, x.t - y.b) < STEP.tight - 2) {
          ok = false
          break
        }
      }
    }
    if (!ok) continue
    const sig = `${structure}:${laid.runs.map((run) => `${run.role}${Math.round(abs(run).t / 40)}${Math.round(abs(run).l / 40)}`).join(',')}`
    // Fuller pages score higher: the references fill most of the page between the margins.
    const fill = ((u.r - u.l) * (u.b - u.t)) / ((page.width - 2 * MARGIN) * (page.height - 2 * MARGIN))
    out.push({ ...laid, width: page.width, height: page.height, sig, score: fill })
  }
  return out
}
