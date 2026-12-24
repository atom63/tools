import { abs, rng, STEP, type Relation, type TypeLayout } from './common'
import { titlePieces } from '../poster'
import { baselineInk, inkOf, type TypeRun } from './setter'
import type { TypeText } from './text'

/**
 * The type-size ladder (字号阶梯), set by ink: each level is a share of the title's ink height, and every
 * run is sized until its own ink height lands on its level. Han is measured on its ink, Latin on its
 * letters from the top of their ink to the baseline (descenders left out), digits on their ink. Sizing
 * by em would make a Latin line of the same size read a third smaller than Han beside it.
 *
 * Levels, from the references (lockups: 2–5 levels, the second at 0.32–0.65 of the title; page grids:
 * 6–9 levels, the smallest 0.05–0.1):
 */
export const LADDERS = {
  /** A perfect fifth (1.5) per level: gentle. */
  fifth: [1, 0.67, 0.44],
  /** The golden ratio squared (2.618) per level: the median of the lockups measured. */
  golden: [1, 0.38, 0.15],
  /** Two levels: one giant title and one small size for everything else. */
  two: [1, 0.12, 0.12],
  /** A dense small end: a big step, then small steps. */
  dense: [1, 0.26, 0.1, 0.065],
} as const
export type LadderName = keyof typeof LADDERS

const MARGIN = 24
const COLS = 6
const GUTTER = STEP.item
/** The smallest ink height the ladder may ask for: 13 px type has about 10 px of Han ink. */
const FLOOR_INK = 10

/** The ink height a run is measured by on the ladder. */
export function ladderInk(run: TypeRun) {
  const k = inkOf(run)
  return run.face === 'italic' || run.face === 'grotesk' ? baselineInk(run) - k.t : k.b - k.t
}

function sizeToInk(run: TypeRun, target: number) {
  for (let i = 0; i < 4; i += 1) run.size = (run.size * target) / Math.max(1, ladderInk(run))
}

function fitWidth(run: TypeRun, width: number) {
  for (let i = 0; i < 3; i += 1) {
    const k = inkOf(run)
    run.size = (run.size * width) / Math.max(1, k.r - k.l)
  }
}

function put(run: TypeRun, edge: 'l' | 'r' | 't' | 'b', value: number) {
  const k = inkOf(run)
  if (edge === 'l') run.x = value - k.l
  else if (edge === 'r') run.x = value - k.r
  else if (edge === 't') run.y = value - k.t
  else run.y = value - k.b
}

const at = (i: number, edge: 'l' | 'r' | 't' | 'b', c: number): Relation => ({ kind: 'align', axis: edge === 'l' || edge === 'r' ? 'x' : 'y', a: { runs: [i], edge }, b: { c } })

/**
 * The six-column page grid with a ladder: the title spans the margins at one end; at the other end the
 * subtitle, the info and the date take their levels. The info and the date start on the column line
 * nearest the right margin where they still fit; the subtitle takes the columns before it, on as many
 * lines as it needs.
 */
export function ladderColumns(text: TypeText, page: { width: number; height: number }, seed: number, name: LadderName): TypeLayout | undefined {
  const ladder: readonly number[] = LADDERS[name]
  const r = rng(seed)
  const { width: W, height: H } = page
  const chars = [...text.title.replace(/\s/g, '')].length
  if (!chars) return undefined
  const colW = (W - 2 * MARGIN - (COLS - 1) * GUTTER) / COLS
  const line = (c: number) => MARGIN + c * (colW + GUTTER)
  const titleTop = r() < 0.5
  const pieces = chars <= 5 ? [text.title] : titlePieces(text.title, 2)
  const runs: TypeRun[] = []
  const relations: Relation[] = []
  const levels: { run: number; level: number; ink: number }[] = []
  const rows: TypeRun[] = pieces.map((piece) => ({ role: 'title', text: piece, face: 'hanSans', size: 100, x: 0, y: 0 }))
  for (const row of rows) fitWidth(row, W - 2 * MARGIN)
  const S = Math.min(...rows.map((row) => row.size))
  for (const row of rows) row.size = S
  const top = Math.max(...rows.map(ladderInk))
  const order = titleTop ? rows : [...rows].reverse()
  let edge = titleTop ? MARGIN : H - MARGIN
  for (const row of order) {
    put(row, 'l', MARGIN)
    put(row, titleTop ? 't' : 'b', edge)
    const i = runs.push(row) - 1
    levels.push({ run: i, level: 0, ink: ladderInk(row) })
    relations.push(at(i, 'l', MARGIN))
    if (i === 0) relations.push(at(i, titleTop ? 't' : 'b', edge))
    else relations.push(titleTop ? { kind: 'gap', axis: 'y', a: { runs: [i - 1], edge: 'b' }, b: { runs: [i], edge: 't' }, step: STEP.tight } : { kind: 'gap', axis: 'y', a: { runs: [i], edge: 'b' }, b: { runs: [i - 1], edge: 't' }, step: STEP.tight })
    edge = titleTop ? abs(row).b + STEP.tight : abs(row).t - STEP.tight
  }
  const level = (k: number) => Math.max(FLOOR_INK, top * ladder[Math.min(k, ladder.length - 1)])
  const far = titleTop ? H - MARGIN : MARGIN
  // Info and date: the small levels, left on a column line, stacked from the far margin.
  const info = text.info.split('　').filter(Boolean).join('  ')
  const small: TypeRun[] = []
  if (info) small.push({ role: 'info', text: info, face: 'hanText', size: 20, x: 0, y: 0, group: 'side' })
  if (text.date) small.push({ role: 'date', text: text.date, face: 'mono', size: 20, x: 0, y: 0, group: 'side' })
  for (const run of small) sizeToInk(run, level(run.role === 'info' ? 2 : ladder.length > 3 ? 3 : 2))
  const needs = Math.max(0, ...small.map((run) => inkOf(run).r - inkOf(run).l))
  let split = COLS - 1
  while (split > 1 && W - MARGIN - line(split) < needs) split -= 1
  if (W - MARGIN - line(split) < needs) return undefined
  const x = line(split)
  // Subtitle: level 1, broken into words when it does not fit the columns before the info.
  let near = far
  /** The line the small text stands on beside the subtitle: its baseline, so a descender (g, y) hangs under it. */
  let stand = far
  let standRun = -1
  if (text.subtitle) {
    const room = (split > 1 ? line(split) - GUTTER : W - MARGIN) - MARGIN
    const words = text.subtitle.split(/\s+/).filter(Boolean)
    const probe: TypeRun = { role: 'latin', text: text.subtitle, face: 'italic', size: 40, x: 0, y: 0 }
    sizeToInk(probe, level(1))
    const subLines = inkOf(probe).r - inkOf(probe).l <= room ? [text.subtitle] : words
    const subRuns = subLines.map((t): TypeRun => ({ role: 'latin', text: t, face: 'italic', size: probe.size, x: 0, y: 0, group: 'latin' }))
    if (subRuns.some((run) => inkOf(run).r - inkOf(run).l > room)) return undefined
    const stack = titleTop ? [...subRuns].reverse() : subRuns
    let y = far
    for (const [li, run] of stack.entries()) {
      put(run, 'l', MARGIN)
      put(run, titleTop ? 'b' : 't', y)
      const i = runs.push(run) - 1
      levels.push({ run: i, level: 1, ink: level(1) })
      relations.push(at(i, 'l', MARGIN))
      if (li === 0) {
        relations.push(at(i, titleTop ? 'b' : 't', y))
        if (titleTop) {
          stand = run.y + baselineInk(run)
          standRun = i
        }
      }
      y = titleTop ? abs(run).t - STEP.tight : abs(run).b + STEP.tight
    }
    near = y
  }
  // The info sits beside the subtitle when there are columns between, under or over it when not.
  const beside = split > 1 || !text.subtitle
  let y = beside ? (titleTop ? stand : far) : titleTop ? near - (STEP.group - STEP.tight) : near + (STEP.group - STEP.tight)
  const stack = titleTop ? [...small].reverse() : small
  for (const [li, run] of stack.entries()) {
    put(run, 'l', x)
    put(run, titleTop ? 'b' : 't', y)
    const i = runs.push(run) - 1
    const lv = run.role === 'info' ? 2 : ladder.length > 3 ? 3 : 2
    levels.push({ run: i, level: lv, ink: level(lv) })
    relations.push(at(i, 'l', x))
    if (li === 0 && beside) relations.push(standRun >= 0 ? { kind: 'align', axis: 'y', a: { runs: [i], edge: 'b' }, b: { runs: [standRun], edge: 'base' } } : at(i, titleTop ? 'b' : 't', y))
    y = titleTop ? abs(run).t - STEP.item : abs(run).b + STEP.item
  }
  // Nothing crosses into the title, nor out of the page.
  const titleBox = runs.filter((run) => run.role === 'title').map(abs)
  const rest = runs.filter((run) => run.role !== 'title').map(abs)
  const titleEdge = titleTop ? Math.max(...titleBox.map((b) => b.b)) : Math.min(...titleBox.map((b) => b.t))
  if (rest.some((b) => (titleTop ? b.t < titleEdge + STEP.section : b.b > titleEdge - STEP.section))) return undefined
  if (rest.some((b) => b.l < MARGIN - 1 || b.r > W - MARGIN + 1 || b.t < MARGIN - 1 || b.b > H - MARGIN + 1)) return undefined
  return { runs, relations, levels, width: W, height: H, sig: `${name}:${titleTop ? 't' : 'b'}${split}`, score: 0 }
}

/** The ladder's layouts on the six-column grid; a ladder the text does not fit falls back to a steeper one. */
export function ladderLayouts(text: TypeText, page: { width: number; height: number }, seed: number, name: LadderName, tries = 16): TypeLayout[] {
  for (const ladder of [name, 'golden', 'dense', 'two'] as LadderName[]) {
    const out: TypeLayout[] = []
    for (let k = 0; k < tries; k += 1) {
      const layout = ladderColumns(text, page, seed * 31 + k, ladder)
      if (layout) out.push({ ...layout, score: -k / tries })
    }
    if (out.length) return out
  }
  return []
}
