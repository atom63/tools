import type { FaceName } from '../face'
import { abs, STEP, union, type TypeLayout } from './common'
import type { TypeRun } from './setter'
import type { TypeText } from './text'

/*
 * A turned line (docs/LAYOUT_OPTICAL.md, "Rotation"): the date and the other small text in Latin or figures,
 * set as one line, turned a quarter clockwise and stood on a side margin, as a designer rotates a text frame
 * by 90° and snaps it to the margin.
 *
 * 1. One angle: a quarter turn, clockwise, so the line reads down the page. Han is not turned: a Han line on
 *    its side is vertical setting, which the lockup's own columns already do.
 * 2. The lockup is the type-only poster's own, solved without the turned parts; it is not moved or scaled.
 * 3. The line's outer ink edge stands on the side margin and its ink top on the top margin: a corner of the
 *    type area, the two fixed lines of the page.
 * 4. The line keeps a section step from the lockup's ink, or the poster has no turned line.
 * 5. The foot (压脚: small text in one corner is balanced by small text in the corner diagonally
 *    across, foot.ts `counter`; it is not large type at the foot). A flat line of the same size stands in the
 *    bottom corner across the page from the turned line, its ink bottom on the bottom margin and its outer ink
 *    edge on the far side margin. It reads the small text the lockup can spare (every Han part after the
 *    first) and, where the turned line reads the name, the date. It keeps a section step from the lockup and
 *    from the turned line, or the poster is left out.
 */

export const TURNS = ['right', 'left'] as const
export type TurnSide = (typeof TURNS)[number]
/** The turned line's size, the lockup's small text. */
const SIZE = 16
const HAN = /[\u2E80-\u9FFF\uF900-\uFAFF]/u

/** What the turned line reads: the date and the Latin small text, or the Latin name in capitals before them. */
export const TURN_TEXTS = ['name', 'date'] as const
export type TurnText = (typeof TURN_TEXTS)[number]

/** The parts a turned line takes (the name, the date, the Latin small text), the meta parts the lockup keeps, and the flat line of the foot. */
export function turnedParts(text: TypeText, reads: TurnText = 'date') {
  const parts = text.info.split('　').filter(Boolean)
  const han = parts.filter((part) => HAN.test(part))
  const spare = han.slice(1)
  const name = reads === 'name' && text.subtitle ? text.subtitle.toUpperCase() : ''
  return {
    turned: [name, name ? '' : text.date, ...parts.filter((part) => !HAN.test(part))].filter(Boolean),
    kept: han.filter((part) => !spare.includes(part)),
    foot: [...spare, name ? text.date : ''].filter(Boolean),
  }
}

/** `layouts`: the type-only poster's lockups for the kept text. Adds the turned line in a top corner, and the flat line of the foot in the bottom corner diagonally across, to each one they clear. */
export function turnLayouts(layouts: TypeLayout[], turned: string[], page: { width: number; height: number }, margin: number, side: TurnSide, face: FaceName, foot: string[] = [], footFace: FaceName = face): TypeLayout[] {
  if (!turned.length) return []
  const out: TypeLayout[] = []
  for (const layout of layouts) {
    const u = union(layout.runs.map(abs))
    const line: TypeRun = { role: 'date', text: turned.join('　'), face, size: SIZE, x: 0, y: 0, vertical: true, group: 'turn' }
    const b = abs(line)
    line.x = Math.round(side === 'right' ? page.width - margin - b.r : margin - b.l)
    line.y = Math.round(margin - b.t)
    const at = abs(line)
    if (at.b > page.height - margin) continue
    const gap = side === 'right' ? at.l - u.r : u.l - at.r
    // Beside the lockup it keeps a section step; under or over it there is no side to keep.
    if (at.t < u.b && at.b > u.t && gap < STEP.section) continue
    const added = [line]
    if (foot.length) {
      const text = foot.join('　')
      const flat: TypeRun = { role: HAN.test(text) ? 'info' : 'date', text, face: HAN.test(text) ? footFace : face, size: SIZE, x: 0, y: 0, group: 'foot' }
      const f = abs(flat)
      flat.x = Math.round(side === 'right' ? margin - f.l : page.width - margin - f.r)
      flat.y = Math.round(page.height - margin - f.b)
      const fa = abs(flat)
      // Under the lockup and clear of the turned line, which comes down the other side.
      if (fa.t - u.b < STEP.section || (fa.t - at.b < STEP.section && (side === 'right' ? at.l - fa.r : fa.l - at.r) < STEP.section)) continue
      added.push(flat)
    }
    out.push({ ...layout, runs: [...layout.runs, ...added], sig: `${layout.sig}|turn-${side}` })
  }
  return out
}
