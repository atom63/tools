import { abs, rng, STEP, union, type Relation, type TypeLayout } from './common'
import type { FaceName } from '../face'
import { titlePieces } from '../poster'
import { baselineInk, inkOf, type TypeRun } from './setter'
import type { TypeText } from './text'

/**
 * Direction and face (方向和字体). A vertical poster on the page grid: the title stands in one or two
 * columns read right to left, the small text in thin columns beside it, every column's ink top on one
 * line. The Latin subtitle is the second direction: horizontal on the bottom margin, or turned a quarter
 * to run down the far margin. The date stays horizontal.
 *
 * Rules, from the references (vertical lockups and posters):
 * - Columns hang from one ink line (the top margin); a second title column starts on it too.
 * - A column's characters share one axis: each is centred on the column by its advance, one em apart.
 * - At most three directions on a page, and each text keeps one.
 * - Latin stands on its baseline; when turned, its baseline faces the margin it runs along.
 *
 * Face pairings: the title in Song or Hei, the Latin in serif italic, grotesk capitals or mono capitals.
 */
export const PAIRINGS = {
  /** Song title, serif italic Latin: the interlocked lockup's pairing. */
  songItalic: { title: 'hanSong', latin: 'italic', caps: false },
  /** Hei title, grotesk capitals: the Swiss pairing. */
  heiGrotesk: { title: 'hanSans', latin: 'grotesk', caps: true },
  /** Hei title, mono capitals: technical. */
  heiMono: { title: 'hanSans', latin: 'mono', caps: true },
  /** Song title, grotesk capitals: contrast of old and new. */
  songGrotesk: { title: 'hanSong', latin: 'grotesk', caps: true },
} as const satisfies Record<string, { title: FaceName; latin: FaceName; caps: boolean }>
export type PairingName = keyof typeof PAIRINGS

const MARGIN = 24
const SMALL = 18

function put(run: TypeRun, edge: 'l' | 'r' | 't' | 'b', value: number) {
  const k = inkOf(run)
  if (edge === 'l') run.x = value - k.l
  else if (edge === 'r') run.x = value - k.r
  else if (edge === 't') run.y = value - k.t
  else run.y = value - k.b
}

const at = (i: number, edge: 'l' | 'r' | 't' | 'b', c: number): Relation => ({ kind: 'align', axis: edge === 'l' || edge === 'r' ? 'x' : 'y', a: { runs: [i], edge }, b: { c } })

function fitHeight(run: TypeRun, height: number) {
  for (let i = 0; i < 4; i += 1) {
    const k = inkOf(run)
    run.size = (run.size * height) / Math.max(1, k.b - k.t)
  }
}

export function verticalLayout(text: TypeText, page: { width: number; height: number }, seed: number, pairing: PairingName, latinTurned: boolean): TypeLayout | undefined {
  const r = rng(seed)
  const pair = PAIRINGS[pairing]
  const { width: W, height: H } = page
  const title = text.title.replace(/\s/g, '')
  const chars = [...title].length
  if (chars < 2) return undefined
  const right = r() < 0.65
  const share = 0.62 + r() * 0.2
  const pieces = chars <= 4 ? [title] : titlePieces(title, 2).map((piece) => piece.replace(/\s/g, ''))
  const runs: TypeRun[] = []
  const relations: Relation[] = []
  // Title columns: one size, the longest column `share` of the type area tall, read from the outer margin in.
  const cols: TypeRun[] = pieces.map((piece) => ({ role: 'title', text: piece, face: pair.title, size: 100, x: 0, y: 0, vertical: true, group: 'title' }))
  const longest = cols.reduce((a, b) => ([...b.text].length > [...a.text].length ? b : a))
  fitHeight(longest, share * (H - 2 * MARGIN))
  for (const col of cols) col.size = longest.size
  if (cols.reduce((sum, col) => sum + inkOf(col).r - inkOf(col).l, 0) > 0.5 * W) return undefined
  // Read right to left: the first column is the right one. Anchored right, it meets the right margin;
  // anchored left, the last column meets the left margin.
  let edge = right ? W - MARGIN : MARGIN
  const order = right ? cols : [...cols].reverse()
  for (const [ci, col] of order.entries()) {
    put(col, 't', MARGIN)
    put(col, right ? 'r' : 'l', edge)
    const i = runs.push(col) - 1
    relations.push(at(i, 't', MARGIN))
    if (ci === 0) relations.push(at(i, right ? 'r' : 'l', edge))
    else relations.push(right ? { kind: 'gap', axis: 'x', a: { runs: [i], edge: 'r' }, b: { runs: [i - 1], edge: 'l' }, step: STEP.item } : { kind: 'gap', axis: 'x', a: { runs: [i - 1], edge: 'r' }, b: { runs: [i], edge: 'l' }, step: STEP.item })
    edge = right ? abs(col).l - STEP.item : abs(col).r + STEP.item
  }
  const titleBox = union(runs.map(abs))
  // Small columns: each part of the info, hung from the same ink line, a group step inside the title.
  const parts = text.info.split('　').filter(Boolean)
  let inner = right ? titleBox.l - STEP.group : titleBox.r + STEP.group
  for (const [pi, part] of parts.entries()) {
    const run: TypeRun = { role: 'info', text: part, face: 'hanText', size: SMALL, x: 0, y: 0, vertical: true, group: 'info' }
    put(run, 't', MARGIN)
    put(run, right ? 'r' : 'l', inner)
    const i = runs.push(run) - 1
    relations.push(at(i, 't', MARGIN))
    if (pi === 0) relations.push(right ? { kind: 'gap', axis: 'x', a: { runs: [i], edge: 'r' }, b: { runs: [right ? cols.length - 1 : 0], edge: 'l' }, step: STEP.group } : { kind: 'gap', axis: 'x', a: { runs: [cols.length - 1], edge: 'r' }, b: { runs: [i], edge: 'l' }, step: STEP.group })
    else relations.push(right ? { kind: 'gap', axis: 'x', a: { runs: [i], edge: 'r' }, b: { runs: [i - 1], edge: 'l' }, step: STEP.item } : { kind: 'gap', axis: 'x', a: { runs: [i - 1], edge: 'r' }, b: { runs: [i], edge: 'l' }, step: STEP.item })
    inner = right ? abs(run).l - STEP.item : abs(run).r + STEP.item
  }
  // The date: under the title columns, on the bottom margin, flush with the title's outer edge.
  let dateBox: ReturnType<typeof abs> | undefined
  if (text.date) {
    const run: TypeRun = { role: 'date', text: text.date, face: 'mono', size: SMALL, x: 0, y: 0 }
    put(run, right ? 'r' : 'l', right ? W - MARGIN : MARGIN)
    put(run, 'b', H - MARGIN)
    const i = runs.push(run) - 1
    relations.push(at(i, right ? 'r' : 'l', right ? W - MARGIN : MARGIN), at(i, 'b', H - MARGIN))
    dateBox = abs(run)
    if (dateBox.t < titleBox.b + STEP.section) return undefined
  }
  // The Latin subtitle, the second direction, from the far margin. Its size is the ladder's second level
  // (0.38 of the title, by ink), less when the line would not fit.
  const set = union(runs.filter((run) => run.role !== 'date').map(abs))
  const farEdge = right ? MARGIN : W - MARGIN
  if (text.subtitle) {
    const value = pair.caps ? text.subtitle.toUpperCase() : text.subtitle
    const level = 0.38 * longest.size * 0.9
    if (latinTurned) {
      // Turned a quarter clockwise, running down the far margin from the top line.
      const run: TypeRun = { role: 'latin', text: value, face: pair.latin, size: 100, x: 0, y: 0, vertical: true }
      const thick = () => inkOf(run).r - inkOf(run).l
      const room = right ? set.l - STEP.section - MARGIN : W - MARGIN - set.r - STEP.section
      for (let it = 0; it < 4; it += 1) run.size = (run.size * Math.min(level, room)) / Math.max(1, thick())
      const long = inkOf(run).b - inkOf(run).t
      const most = 0.72 * (H - 2 * MARGIN)
      if (long > most) run.size *= most / long
      put(run, 't', MARGIN)
      put(run, right ? 'l' : 'r', farEdge)
      const i = runs.push(run) - 1
      relations.push(at(i, 't', MARGIN), at(i, right ? 'l' : 'r', farEdge))
    } else {
      // Horizontal on the bottom margin, standing on its baseline, up to a section short of the date.
      const run: TypeRun = { role: 'latin', text: value, face: pair.latin, size: 100, x: 0, y: 0 }
      const room = W - 2 * MARGIN - (dateBox ? dateBox.r - dateBox.l + STEP.section : 0)
      for (let it = 0; it < 4; it += 1) run.size = (run.size * level) / Math.max(1, baselineInk(run) - inkOf(run).t)
      const wide = inkOf(run).r - inkOf(run).l
      if (wide > room) run.size *= room / wide
      put(run, right ? 'l' : 'r', farEdge)
      run.y = H - MARGIN - baselineInk(run)
      const i = runs.push(run) - 1
      relations.push(at(i, right ? 'l' : 'r', farEdge), { kind: 'align', axis: 'y', a: { runs: [i], edge: 'base' }, b: { c: H - MARGIN } })
      if (abs(run).t < set.b + STEP.section) return undefined
    }
  }
  // Clearance and the page.
  const boxes = runs.map(abs)
  for (let a = 0; a < boxes.length; a += 1) {
    for (let b = a + 1; b < boxes.length; b += 1) {
      if (runs[a].group && runs[a].group === runs[b].group) continue
      const [x, y] = [boxes[a], boxes[b]]
      if (Math.max(y.l - x.r, x.l - y.r, y.t - x.b, x.t - y.b) < STEP.tight - 2) return undefined
    }
  }
  const u = union(boxes)
  // A descender may hang under the bottom margin line; nothing else leaves the type area.
  if (u.l < MARGIN - 1 || u.t < MARGIN - 1 || u.r > W - MARGIN + 1 || u.b > H - MARGIN / 2) return undefined
  return { runs, relations, width: W, height: H, sig: `${pairing}:${right ? 'r' : 'l'}${cols.length}${latinTurned ? 't' : 'h'}`, score: share }
}

/**
 * The vertical posters of a pairing, best first. The Latin is turned: the sample review passed every turned
 * poster and failed some with the Latin flat on the foot, so the flat direction waits
 * for the reading-order and foot-weight rules.
 */
export function verticalLayouts(text: TypeText, page: { width: number; height: number }, seed: number, pairing: PairingName, tries = 24): TypeLayout[] {
  const out: TypeLayout[] = []
  for (let k = 0; k < tries; k += 1) {
    const laid = verticalLayout(text, page, seed * 31 + k, pairing, true)
    if (laid) out.push(laid)
  }
  return out
}
