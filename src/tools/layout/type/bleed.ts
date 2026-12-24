import { interlockLockups, type InterlockFaces } from './interlock'
import { abs, hash, rank, relationError, STEP, TOL, union, type TypeLayout } from './common'
import type { TypeRun } from './setter'
import type { TypeText } from './text'

/*
 * The title frame: a title set in a frame of its own, as a designer sets it in layout software
 * (docs/LAYOUT_OPTICAL.md, "Bleed"). The page has one fixed margin; the title's frame is moved, not given a
 * margin of its own: its top (the ink's) stands on the margin line, on the paper's edge, or one margin off the
 * paper, so the head of the page cuts the title (TITLE_FRAMES).
 *
 * 1. The lockup is an interlocked lockup solved at the type area's width: in the references that read as bled
 *    the title's ink stands 2–6% of the page's width from each side and no glyph is cut.
 * 2. Its first row is the title, and that row's ink top stands at the frame's top margin. Only the title
 *    leaves the page's margins; every other line keeps inside the type area.
 * 3. A title of two or three characters is set a character to a row (bleed only), at the widest
 *    column the page holds, so the title runs down the page instead of leaving it empty. The rule that no
 *    character is cut from its word holds everywhere else.
 * 4. Of the lockups, the tallest are kept (within 15% of the tallest).
 * 5. The small text the lockup does not take (the place, the date) is one line on the bottom margin, under the
 *    lockup's left ink edge, a section step or more under the lockup.
 */

/**
 * Where the title frame's top stands, in page margins: the margin is one fixed number for the
 * page, so the frame snaps to the margin line, the paper's edge, or one margin off the
 * paper (the bleed, as a fixed amount, like a printer's).
 */
export const TITLE_FRAMES = { margin: 1, edge: 0, bleed: -1 } as const
export type TitleFrame = keyof typeof TITLE_FRAMES
/** The foot line's size, the lockup's small text. */
const FOOT = 16
/** The most of the first row's ink height a negative top margin may put off the paper: past it the row cannot be read. */
export const CUT_MOST = 0.5
/** The column of a stacked title is tried from the type area's width down, in these steps, to this width. */
const COLUMN = { step: 16, least: 160 }

/** `top`: the title frame's top margin in page px, to the ink (negative: off the paper). */
export function bleedLayouts(text: TypeText, page: { width: number; height: number }, margin: number, top: number, faces: InterlockFaces, keep = 4): TypeLayout[] {
  const parts = text.info.split('　').filter(Boolean)
  const rest = [...parts.slice(1), text.date].filter(Boolean).join('　')
  const seed = hash(`bleed|${text.title}|${text.subtitle}|${text.info}|${text.date}`) % 100000
  const area = page.width - 2 * margin
  const chars = [...text.title.replace(/\s/g, '')].length
  const stack = chars >= 2 && chars <= 3
  const at = (width: number, tries: number) => {
    const out: TypeLayout[] = []
    for (const layout of interlockLockups({ ...text, info: parts[0] ?? '', date: '' }, page, width, seed, tries, { ...faces, flat: true, stack })) {
      if (relationError(layout.runs, layout.relations) > TOL / 2) continue
      const boxes = layout.runs.map(abs)
      const u = union(boxes)
      if (u.r - u.l > area + TOL) continue
      // The row the frame's top margin sets: the title runs whose ink starts at the lockup's top (a Latin line over the title is no title frame).
      const head = boxes.filter((_, i) => layout.runs[i].role === 'title' && boxes[i].t <= u.t + TOL)
      if (!head.length) continue
      const row = union(head)
      if (-top > CUT_MOST * (row.b - row.t)) continue
      const dy = Math.round(top - u.t)
      const dx = Math.round(page.width / 2 - (u.l + u.r) / 2)
      // Nothing but the title above the page's top margin, and nothing under its bottom margin.
      if (layout.runs.some((run, i) => run.role !== 'title' && boxes[i].t + dy < margin - TOL)) continue
      if (u.b + dy > page.height - margin + TOL) continue
      const runs: TypeRun[] = layout.runs.map((run) => ({ ...run, x: run.x + dx, y: run.y + dy }))
      if (rest) {
        const foot: TypeRun = { role: 'info', text: rest, face: faces.info, wide: faces.wide, size: FOOT, x: 0, y: 0, group: 'foot' }
        const b = abs(foot)
        foot.x = Math.round(u.l + dx - b.l)
        foot.y = Math.round(page.height - margin - b.b)
        // The foot line keeps a section step under the lockup, or the page is too short for both.
        if (abs(foot).t - (u.b + dy) < STEP.section) continue
        runs.push(foot)
      }
      out.push({ ...layout, runs, sig: `${layout.sig}|frame${top}${stack ? `|stack${width}` : ''}`, height: u.b - u.t })
    }
    return out
  }
  let out: TypeLayout[] = []
  if (stack) {
    // The widest column the page holds: a character to a row, so the column's width is the title's size.
    // Heights grow with the width, so one probe at a narrow column gives the widest column the page can hold;
    // the search steps down from there until a lockup stands.
    const room = page.height - margin - top - (rest ? FOOT + STEP.section : 0)
    const probe = 240
    const ratio = Math.min(Infinity, ...interlockLockups({ ...text, info: parts[0] ?? '', date: '' }, page, probe, seed, 24, { ...faces, stack: true }).map((layout) => { const u = union(layout.runs.map(abs)); return (u.b - u.t) / probe }))
    const from = Math.min(area, Math.floor((Number.isFinite(ratio) ? room / ratio : room / chars) / COLUMN.step + 1) * COLUMN.step)
    for (let width = from; width >= COLUMN.least && !out.length; width -= COLUMN.step) out = at(width, 120)
  } else out = at(area, 120)
  // The lockup holds the page down to the foot line: the tallest first (a title broken into more rows), then by score.
  const tall = Math.max(0, ...out.map((layout) => layout.height))
  return rank(out.filter((layout) => layout.height >= 0.85 * tall), keep)
}
