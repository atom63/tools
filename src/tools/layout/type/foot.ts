import { abs, STEP, union, type Edge, type Relation, type TypeLayout } from './common'
import { titlePieces } from '../poster'
import { baselineInk, inkOf, type TypeRun } from './setter'
import type { TypeText } from './text'

/**
 * Head and foot (阅读顺序 和 压脚). The title and its Latin subtitle are the head; the smallest text
 * (info, date) is the foot, standing on the bottom margin to hold the page down.
 *
 * What the sample review decided:
 * - The subtitle stays with the title, a group step under it. Set large on the foot, far from the title,
 *   it failed every time: only the smallest level may leave the head.
 * - Where the foot stands is a choice, not a rule: across both corners, in the corner across from the
 *   title, on the title's axis, in the title's own corner, or not at all (the small text follows the
 *   head). The head may also stand at the bottom right with the small text entering top left. The
 *   controls that broke "no step back", "a foot on the bottom margin" and "the foot reaches 60%" all
 *   passed, so those are measured for the overlay and gate nothing.
 */
export const FOOTS = ['span', 'counter', 'axis', 'side', 'follow', 'reverse'] as const
export type FootName = (typeof FOOTS)[number]

const MARGIN = 24
const SMALL = 18

type E = 'l' | 'r' | 't' | 'b' | 'cx'

export function footLayout(text: TypeText, page: { width: number; height: number }, foot: FootName): TypeLayout | undefined {
  const { width: W, height: H } = page
  const [L, R, T, B] = [MARGIN, W - MARGIN, MARGIN, H - MARGIN]
  const title = text.title.replace(/\s/g, '')
  const n = [...title].length
  if (!n) return undefined
  const pieces = n <= 4 ? [title] : titlePieces(title, n > 8 ? 3 : 2).map((p) => p.replace(/\s/g, ''))
  const h: E = foot === 'axis' ? 'cx' : foot === 'reverse' ? 'r' : 'l'
  const hx = h === 'cx' ? W / 2 : h === 'r' ? R : L
  // Every placement on a margin or the axis is written down and measured again by the checks.
  const pins: { run: TypeRun; edge: Edge; c: number }[] = []
  const put = (run: TypeRun, edge: E, value: number, pin = false) => {
    const k = inkOf(run)
    if (edge === 'l') run.x = value - k.l
    else if (edge === 'r') run.x = value - k.r
    else if (edge === 'cx') run.x = value - (k.l + k.r) / 2
    else if (edge === 't') run.y = value - k.t
    else run.y = value - k.b
    if (pin) pins.push({ run, edge, c: value })
  }
  const rows: TypeRun[] = pieces.map((p) => ({ role: 'title', text: p, face: 'hanSans', size: 100, x: 0, y: 0, group: 'title' }))
  const wide = () => Math.max(...rows.map((r) => inkOf(r).r - inkOf(r).l))
  const tall = () => rows.reduce((s, r) => s + inkOf(r).b - inkOf(r).t, 0) + (rows.length - 1) * STEP.item
  for (let i = 0; i < 4; i += 1) { const k = (0.78 * (R - L)) / wide(); for (const r of rows) r.size *= k }
  if (tall() > 0.5 * (B - T)) { const k = (0.5 * (B - T)) / tall(); for (const r of rows) r.size *= k }
  const runs: TypeRun[] = [...rows]
  // The subtitle: the ladder's second level (0.38 of the title by ink, ascender to baseline), no wider than the title.
  const latin: TypeRun | undefined = text.subtitle ? { role: 'latin', text: text.subtitle.toUpperCase(), face: 'grotesk', size: 100, x: 0, y: 0 } : undefined
  if (latin) {
    const titleInk = inkOf(rows[0]).b - inkOf(rows[0]).t
    for (let i = 0; i < 4; i += 1) latin.size = (latin.size * 0.38 * titleInk) / Math.max(1, baselineInk(latin) - inkOf(latin).t)
    const w = inkOf(latin).r - inkOf(latin).l
    if (w > wide()) latin.size *= wide() / w
    runs.push(latin)
  }
  const small: TypeRun[] = []
  if (text.info) small.push({ role: 'info', text: text.info, face: 'hanText', size: SMALL, x: 0, y: 0 })
  if (text.date) small.push({ role: 'date', text: text.date, face: 'mono', size: SMALL, x: 0, y: 0 })
  runs.push(...small)
  if (foot === 'reverse') {
    // The head stands bottom right; the small text enters top left.
    let y = B
    for (const [i, r] of [...rows].reverse().entries()) { put(r, 'b', y, i === 0); put(r, 'r', R, true); y = abs(r).t - STEP.item }
    if (latin) { put(latin, 'r', R, true); latin.y = y + STEP.item - STEP.group - baselineInk(latin) }
    let top = T
    for (const [i, s] of small.entries()) { put(s, 't', top, i === 0); put(s, 'l', L, true); top = abs(s).b + STEP.item }
  } else {
    let y = T
    for (const [i, r] of rows.entries()) { put(r, 't', y, i === 0); put(r, h, hx, true); y = abs(r).b + STEP.item }
    y += STEP.group - STEP.item
    if (latin) { put(latin, 't', y); put(latin, h, hx, true); y = abs(latin).b + STEP.group }
    if (foot === 'follow') {
      for (const s of small) { put(s, 't', y); put(s, 'l', L, true); y = abs(s).b + STEP.item }
    } else if (foot === 'span') {
      for (const [i, s] of small.entries()) { put(s, 'b', B, true); put(s, i === 0 && small.length > 1 ? 'l' : 'r', i === 0 && small.length > 1 ? L : R, true) }
    } else if (foot === 'axis') {
      const widths = small.map((s) => inkOf(s).r - inkOf(s).l)
      let x = W / 2 - (widths.reduce((a, b) => a + b, 0) + (small.length - 1) * STEP.group) / 2
      for (const [i, s] of small.entries()) { put(s, 'b', B, true); put(s, 'l', x); x += widths[i] + STEP.group }
    } else {
      // One bottom corner: across from the title (counter) or under it (side).
      const side: E = foot === 'side' ? 'l' : 'r'
      let b = B
      for (const [i, s] of [...small].reverse().entries()) { put(s, 'b', b, i === 0); put(s, side, side === 'l' ? L : R, true); b = abs(s).t - STEP.item }
    }
  }
  const boxes = runs.map(abs)
  for (let a = 0; a < boxes.length; a += 1) {
    for (let b = a + 1; b < boxes.length; b += 1) {
      if (runs[a].group && runs[a].group === runs[b].group) continue
      const [x, y] = [boxes[a], boxes[b]]
      if (Math.max(y.l - x.r, x.l - y.r, y.t - x.b, x.t - y.b) < STEP.tight - 2) return undefined
    }
  }
  const u = union(boxes)
  if (u.l < L - 1 || u.t < T - 1 || u.r > R + 1 || u.b > B + 1) return undefined
  const relations: Relation[] = pins.map((p) => ({ kind: 'align', axis: p.edge === 't' || p.edge === 'b' ? 'y' : 'x', a: { runs: [runs.indexOf(p.run)], edge: p.edge }, b: { c: p.c } }))
  return { runs, relations, width: W, height: H, sig: foot, score: FOOTS.length - FOOTS.indexOf(foot) }
}

export function footLayouts(text: TypeText, page: { width: number; height: number }): TypeLayout[] {
  return FOOTS.map((foot) => footLayout(text, page, foot)).filter((layout): layout is TypeLayout => !!layout)
}
