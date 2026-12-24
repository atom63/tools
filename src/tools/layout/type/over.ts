import type { Occupancy } from '../../occupancy'
import { occupancyIn } from '../../occupancy'
import { abs, STEP, TOL, union, type TypeLayout } from './common'
import { outlineWidth, TypeDrawer, type TypeRun } from './setter'

/*
 * A lockup on a picture that fills the page (docs/LAYOUT_OPTICAL.md, "Type on a full-bleed picture").
 *
 * Until this the layer shrank such a picture into a box and set a poster title over it with a ground-coloured
 * outline 0.16 em thick, which bit holes into the art. Now:
 *
 * 1. The picture keeps the whole page: its lines run to every edge and it is not scaled.
 * 2. The lockup is solved at the type area's width or narrower (never scaled) and hangs on the type area: its
 *    ink on the left margin, the right margin or the page's axis; on the top margin or the bottom margin.
 * 3. The picture sets its body (the mountain) in the band the lockup leaves, a section step from it down to
 *    the far margin, so neither the head nor the foot of the page stands empty. Of the places, the lockup takes the
 *    calmest: the one whose ink box, grown by the halo, covers the least of the picture's lines.
 * 4. Every glyph clears the picture by one tight step of paper, measured from its ink: the lines stop there.
 *    An outlined glyph is cleared inside too. A line of small or spread type has its whole ink box cleared.
 */

/** The paper kept clear around every glyph's ink, in poster px: one tight step of the ladder. */
export const HALO = STEP.tight
/** The picture's body keeps at least this share of the page's height. */
export const BODY_MIN = 0.3

/** The tallest lockup that leaves the picture's body its share of the page under a section step. */
export const lockupRoom = (page: { height: number }, margin: number) => page.height - 2 * margin - STEP.section - BODY_MIN * page.height

export const OVER_PLACES = [
  { x: 'axis', y: 'bottom' },
  { x: 'axis', y: 'top' },
  { x: 'left', y: 'bottom' },
  { x: 'left', y: 'top' },
  { x: 'right', y: 'bottom' },
  { x: 'right', y: 'top' },
] as const
export type OverPlace = (typeof OVER_PLACES)[number]

/** The band of the page left to the picture's body: from a section step off the lockup to the far margin. */
export interface OverBody {
  t: number
  b: number
}

export interface OverPoster {
  runs: TypeRun[]
  place: OverPlace
  body: OverBody
  /** The share of the picture's lines under the lockup's ink box grown by the halo (0 when the tool gives no field). */
  covered: number
  margin: number
  layout: TypeLayout
}

/** Whether a canvas rectangle holds a cell the picture keeps for itself (a field value of 1). */
function holds(field: Occupancy, box: { x: number; y: number; w: number; h: number }) {
  const [c0, r0] = [Math.max(0, Math.floor(box.x / field.cell)), Math.max(0, Math.floor(box.y / field.cell))]
  const [c1, r1] = [Math.min(field.cols, Math.ceil((box.x + box.w) / field.cell)), Math.min(field.rows, Math.ceil((box.y + box.h) / field.cell))]
  for (let r = r0; r < r1; r += 1) for (let c = c0; c < c1; c += 1) if (field.data[r * field.cols + c] >= 1) return true
  return false
}

/**
 * A lockup's places on the page, calmest first. The lockup stands on the top or the bottom margin; the
 * picture is asked to set its body in the band that is left (`fieldOf` draws it there and returns its lines),
 * so the head and the foot of the page both carry weight. `k` is canvas px per poster px.
 */
export function placeOver(layout: TypeLayout, page: { width: number; height: number }, margin: number, fieldOf: (body: OverBody) => Occupancy | undefined, k: number): OverPoster[] {
  const U = union(layout.runs.map(abs))
  const out: (OverPoster & { dx: number })[] = []
  let fielded = false
  for (const place of OVER_PLACES) {
    const dx = Math.round(place.x === 'left' ? margin - U.l : place.x === 'right' ? page.width - margin - U.r : page.width / 2 - (U.l + U.r) / 2)
    const dy = Math.round(place.y === 'top' ? margin - U.t : page.height - margin - U.b)
    // A lockup as wide as the type area has one place across.
    if (out.some((o) => Math.abs(o.dx - dx) <= TOL && o.place.y === place.y)) continue
    const body = place.y === 'top' ? { t: U.b + dy + STEP.section, b: page.height - margin } : { t: margin, b: U.t + dy - STEP.section }
    if (body.b - body.t < BODY_MIN * page.height) continue
    const field = fieldOf(body)
    if (field) fielded = true
    const box = { x: (U.l + dx - HALO) * k, y: (U.t + dy - HALO) * k, w: (U.r - U.l + 2 * HALO) * k, h: (U.b - U.t + 2 * HALO) * k }
    if (field && holds(field, box)) continue
    const covered = field ? occupancyIn(field, box.x, box.y, box.w, box.h) : 0
    out.push({ runs: layout.runs.map((run) => ({ ...run, x: run.x + dx, y: run.y + dy })), place, body, covered, margin, layout, dx })
  }
  // On the page's axis first, as the type-only poster stands; then the hung places. Of two places on the same
  // line across, the calmer end of the page first (within a quarter of a hundredth: top before bottom as listed).
  const across = (o: { place: OverPlace }) => (o.place.x === 'axis' ? 0 : 1)
  // A picture that keeps to its band has no lines to weigh: the lockup stands at the head and the picture holds the foot.
  const end = (o: { place: OverPlace }) => (o.place.y === 'top' ? 0 : 1)
  return out
    .map((o, i) => ({ o, i }))
    .sort((a, b) => across(a.o) - across(b.o) || Math.round(a.o.covered * 400) - Math.round(b.o.covered * 400) || (fielded ? 0 : end(a.o) - end(b.o)) || a.i - b.i)
    .map(({ o }) => ({ runs: o.runs, place: o.place, body: o.body, covered: o.covered, margin: o.margin, layout: o.layout }))
}

/** Glyphs under this ink height, or spread wider than the halo closes, get their line's box cleared instead. */
export const HALO_GLYPH = 64

/**
 * The paper under the type, in the ground colour. A large glyph is grown by the halo on all sides; a line of
 * small or spread type has its ink box grown by the halo, so no line of the picture runs between its letters.
 */
export function drawHalo(drawer: TypeDrawer, runs: TypeRun[], ground: string) {
  return runs
    .map((run) => {
      const b = abs(run)
      if (b.b - b.t < HALO_GLYPH || (run.tracking ?? 0) > 2 * HALO) {
        return `<rect x="${(b.l - HALO).toFixed(1)}" y="${(b.t - HALO).toFixed(1)}" width="${(b.r - b.l + 2 * HALO).toFixed(1)}" height="${(b.b - b.t + 2 * HALO).toFixed(1)}" fill="${ground}" />`
      }
      return drawer
        .draw({ ...run, outline: false }, ground)
        .replace(/^<g fill="[^"]*">/, `<g fill="${ground}" stroke="${ground}" stroke-width="${(((2 * HALO + (run.outline ? outlineWidth(run.size) : 0)) * 1000) / run.size).toFixed(1)}" stroke-linejoin="round">`)
    })
    .join('\n')
}
