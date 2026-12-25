import { interlockLockups, INTERLOCK_FACES, type InterlockFaces } from './interlock'
import { abs, hash, opticalBottom, rank, relationError, STEP, TOL, union, type Box, type TypeLayout } from './common'
import { baselineInk, inkOf, type TypeRun } from './setter'
import type { TypeText } from './text'

/*
 * A picture and a lockup on one page (docs/LAYOUT_OPTICAL.md, "Picture + lockup").
 *
 * A pair set as a clump in the middle of the page loses its relation to the paper, so the pair is set against
 * the paper:
 *
 * 1. The type area is the page inside its margin.
 * 2. The lockup is solved at the type area's width (never scaled, so its gaps stay on the ladder); when it
 *    would then stand too tall to leave the picture room, at the next narrower width.
 * 3. The picture grows until the pair reaches from the top margin to the bottom one (or from side to side,
 *    whichever comes first), a section step from the lockup. The step is measured between the nearest facing
 *    ink of the two, on the picture's silhouette, not on its box.
 * 4. The pair stands on the page's axis, or with both left edges on the left margin.
 */

/** A picture's ink: its silhouette by column, in the units of its own frame (`q` scales them to page px). */
export interface ArtInk {
  /** The ink's box. */
  l: number
  r: number
  t: number
  b: number
  /** First and last inked y of each column (index = floor(x)), -1 where the column is empty. */
  top: Float32Array
  bottom: Float32Array
  /** The ink's area and centre of mass. */
  n: number
  mx: number
  my: number
  /** Whether a box, in the same units, has ink of it: the empty room beside and inside the silhouette has none. */
  inks: (box: Box) => boolean
}

/**
 * How large a subject looks: between its ink's box and its ink's area, as a length. A dancer with the arms out fills a
 * quarter of its box and looks smaller than a cup that fills half of one the same size.
 */
export const opticalSize = (ink: ArtInk) => Math.sqrt(Math.sqrt((ink.r - ink.l) * (ink.b - ink.t) * ink.n))

/** The optical size a picture is set at in each arrangement, as a share of the type area's (the root of its area). */
export const OPTICAL = { corners: 0.46, on: 0.54, half: 0.58, edge: 0.55, diagonal: 0.52, curve: 0.5 }

/** The optical centre of the ink from its box's left top corner: half its box's centre, half its centre of mass. */
const opticalCentre = (ink: ArtInk) => ({ x: ((ink.r - ink.l) / 2 + ink.mx - ink.l) / 2, y: ((ink.b - ink.t) / 2 + ink.my - ink.t) / 2 })

/**
 * The picture at an optical size of `looks` among type that stands already, or as near under it as there is room: its ink keeps inside
 * `area` and a section step from every run. What counts is the silhouette, so type may stand in the empty room beside
 * a neck or under an arm. `at` is where it stands on each axis: with its ink on one side of the area, or with its
 * optical centre in the middle, moved along that axis by up to a tenth of the area where that lets it be larger.
 * `beside` gives the lines that start at its top, for a height of it, or none where they have no room.
 */
function fitArt(ink: ArtInk, runs: TypeRun[], area: Box, looks: number, at: { x: 'start' | 'middle' | 'end'; y: 'start' | 'middle' | 'end' }, least: number, beside?: (tall: number) => Box[] | undefined) {
  const [aw, ah] = [ink.r - ink.l, ink.b - ink.t]
  const [w, h] = [area.r - area.l, area.b - area.t]
  const clear = (box: Box) => ({ l: box.l - STEP.section, r: box.r + STEP.section, t: box.t - STEP.section, b: box.b + STEP.section })
  const boxes = runs.map(abs).map(clear)
  const centre = opticalCentre(ink)
  const places = (side: 'start' | 'middle' | 'end', from: number, room: number, own: number, mid: number) => {
    if (side !== 'middle') return [side === 'start' ? from : from + room - own]
    const shifts = Array.from({ length: 21 }, (_, i) => (i % 2 ? -1 : 1) * Math.ceil(i / 2) * (room / 100))
    return [...new Set(shifts.map((shift) => Math.min(from + room - own, Math.max(from, from + room / 2 - mid + shift))))]
  }
  for (let q = Math.min(looks / opticalSize(ink), w / aw, h / ah); q > 0 && q * ah >= least; q *= 0.985) {
    const lines = beside ? beside(q * ah)?.map(clear) : []
    if (!lines) return undefined
    for (const y of places(at.y, area.t, h, ah * q, centre.y * q)) {
      for (const x of places(at.x, area.l, w, aw * q, centre.x * q)) {
        const own = (box: Box) => ({ l: (box.l - x) / q + ink.l, r: (box.r - x) / q + ink.l, t: (box.t - y) / q + ink.t, b: (box.b - y) / q + ink.t })
        if (!boxes.some((box) => ink.inks(own(box))) && !lines.some((box) => ink.inks(own({ ...box, t: box.t + y, b: box.b + y })))) return { x, y, q }
      }
    }
  }
  return undefined
}

export const PICTURE_PLACES = [
  { art: 'above', align: 'axis' },
  { art: 'below', align: 'axis' },
  { art: 'above', align: 'edge' },
] as const
/** A picture between a title set in the page's four corners (`cornersPoster`). */
export const CORNERS_PLACE = { art: 'between', align: 'axis' } as const
export type PicturePlace = (typeof PICTURE_PLACES)[number] | typeof CORNERS_PLACE | { art: 'within'; align: 'axis' } | { art: 'corner'; align: 'end' } | { art: 'edge'; align: 'end' } | { art: 'diagonal'; align: 'start' } | { art: 'curve'; align: 'end' }

/** The lockup may take this share of the page's height; the picture never falls under PICTURE_MIN of it. */
export const LOCKUP_MAX = 0.46
export const PICTURE_MIN = 0.28

/** A title in one row: Han closes up over a break of the hand, Latin words keep their spaces. */
const titleRow = (title: string) => title.trim().replace(/\s+/gu, ' ').replace(/(?<=[\u2E80-\u9FFF\uF900-\uFAFF]) | (?=[\u2E80-\u9FFF\uF900-\uFAFF])/gu, '')

/** Running text as the blocks round a picture take it: a line at every break or ·. */
export const bodyLines = (body: string) => body.split(/\n|\s*[·|｜]\s*/u).map((line) => line.trim()).filter(Boolean)

export interface PicturePoster {
  runs: TypeRun[]
  /** The picture: its ink box's corner on the page and its scale from its own frame. */
  art: { x: number; y: number; q: number }
  place: PicturePlace
  margin: number
  layout: TypeLayout
}

/** The ranked lockups for a page with a picture: the widest that leaves the picture room. */
export function pictureLockups(text: TypeText, page: { width: number; height: number }, margin: number, keep = 4, faces: InterlockFaces = INTERLOCK_FACES): TypeLayout[] {
  const seed = hash(`picture|${text.title}|${text.subtitle}|${text.info}|${text.date}`) % 100000
  for (const width of [page.width - 2 * margin, 0.8 * page.width, 0.72 * page.width, 0.64 * page.width, 0.56 * page.width]) {
    const fit = interlockLockups(text, page, Math.min(width, page.width - 2 * margin), seed, 120, faces).filter((layout) => {
      const u = union(layout.runs.map(abs))
      return relationError(layout.runs, layout.relations) <= TOL / 2 && u.r - u.l <= page.width - 2 * margin + TOL && u.b - u.t <= LOCKUP_MAX * page.height
    })
    if (fit.length) return rank(fit, keep)
  }
  return []
}

/** The picture and the lockup placed on the page, or nothing when the picture would be an ornament. */
export function placePicture(layout: TypeLayout, ink: ArtInk, page: { width: number; height: number }, margin: number, place: PicturePlace): PicturePoster | undefined {
  const runs = layout.runs.map((run) => ({ ...run }))
  const boxes = runs.map((run) => ({ ...abs(run), ob: opticalBottom([run]) }))
  const U = union(boxes)
  let [tm, tx] = [0, 0]
  for (const run of runs) {
    const k = inkOf(run)
    tm += k.n
    tx += (run.x + k.cx) * k.n
  }
  const lockupAxis = ((U.l + U.r) / 2 + tx / tm) / 2
  const [aw, ah] = [ink.r - ink.l, ink.b - ink.t]
  // The nearest facing ink of the two, with the picture's ink box top at y = 0 and its left at ax.
  const facing = (q: number, ax: number) => {
    let near = Infinity
    for (let x = Math.ceil(Math.max(U.l, ax)); x < Math.min(U.r, ax + aw * q); x += 1) {
      const c0 = Math.max(0, Math.floor(ink.l + (x - 0.5 - ax) / q))
      const c1 = Math.min(ink.top.length - 1, Math.ceil(ink.l + (x + 0.5 - ax) / q))
      let [top, bottom] = [Infinity, -Infinity]
      for (let c = c0; c <= c1; c += 1) {
        if (ink.top[c] < 0) continue
        top = Math.min(top, ink.top[c])
        bottom = Math.max(bottom, ink.bottom[c])
      }
      if (!Number.isFinite(top)) continue
      const over = boxes.filter((b) => b.l <= x && b.r > x)
      if (!over.length) continue
      near = Math.min(near, place.art === 'above' ? Math.min(...over.map((b) => b.t)) - (bottom - ink.t) * q : (top - ink.t) * q - Math.max(...over.map((b) => b.ob)))
    }
    return near
  }
  // The optical axis of the picture: half its ink box's centre, half its centre of mass.
  const axOf = (q: number) => (place.align === 'axis' ? lockupAxis - ((aw * q) / 2 + (ink.mx - ink.l) * q) / 2 : U.l)
  const grouped = (q: number) => {
    const ax = axOf(q)
    const near = facing(q, ax)
    if (!Number.isFinite(near)) return undefined
    const ay = place.art === 'above' ? near - STEP.section : STEP.section - near
    return { ax, ay, box: { l: Math.min(U.l, ax), r: Math.max(U.r, ax + aw * q), t: Math.min(U.t, ay), b: Math.max(U.b, ay + ah * q) } }
  }
  const fits = (q: number) => {
    const g = grouped(q)
    return !!g && g.box.b - g.box.t <= page.height - 2 * margin && g.box.r - g.box.l <= page.width - 2 * margin + TOL
  }
  let [lo, hi] = [0.02, 8]
  if (!fits(lo)) return undefined
  for (let i = 0; i < 40; i += 1) {
    const q = (lo + hi) / 2
    if (fits(q)) lo = q
    else hi = q
  }
  const g = grouped(lo)
  if (!g || ah * lo < PICTURE_MIN * page.height) return undefined
  const dy = Math.round(margin - g.box.t)
  const dx = place.align === 'edge' ? Math.round(margin - g.box.l) : Math.round(page.width / 2 - (g.box.l + g.box.r) / 2)
  for (const run of runs) {
    run.x += dx
    run.y += dy
  }
  return { runs, art: { x: g.ax + dx, y: g.ay + dy, q: lo }, place, margin, layout }
}

/*
 * Four corners (四角; docs/LAYOUT_OPTICAL.md, "Four corners"): a title of exactly four characters, one in each
 * corner of the type area, and the picture between them. Type runs along the paper's edges and the middle is the picture's.
 *
 * 1. The four characters have one size and read top left, top right, bottom left, bottom right. Each one's two
 *    outer ink edges stand on the two margin lines of its corner.
 * 2. Their ink is a third of the type area wide, or less where the picture would then be left under
 *    CORNERS_PICTURE of the page's height.
 * 3. The picture stands on the middle of the type area by its optical centre, at its optical size (OPTICAL) or as near
 *    under it as a section step from the ink of the characters and the small lines allows.
 * 4. The subtitle is one small line between the top two characters, its ink top on the top margin; the small
 *    text and the date are one small line between the bottom two, its ink bottom on the bottom margin. Both
 *    stand on the axis and keep a section step from the characters, or the page has no four-corner poster.
 */
export const CORNERS_PICTURE = 0.4
const CORNER_SMALL = 16

export function cornersPoster(text: TypeText, ink: ArtInk, page: { width: number; height: number }, margin: number, faces: InterlockFaces = INTERLOCK_FACES): PicturePoster | undefined {
  const chars = [...text.title.replace(/\s/g, '')]
  if (chars.length !== 4 || chars.some((ch) => !/[\u3400-\u9FFF\uF900-\uFAFF]/u.test(ch))) return undefined
  const { width: W, height: H } = page
  const [L, R, T, B] = [margin, W - margin, margin, H - margin]
  const title: TypeRun[] = chars.map((ch) => ({ role: 'title', text: ch, face: faces.titles[0], wide: faces.wide, size: 100, x: 0, y: 0, group: 'title' }))
  const wide = () => Math.max(...title.map((run) => inkOf(run).r - inkOf(run).l))
  const tall = () => Math.max(...title.map((run) => inkOf(run).b - inkOf(run).t))
  const scale = (k: number) => { for (const run of title) run.size *= k }
  for (let i = 0; i < 4; i += 1) scale((R - L) / 3 / wide())
  const room = (B - T - 2 * STEP.section - CORNERS_PICTURE * H) / 2
  if (room <= 0) return undefined
  for (let i = 0; i < 4 && tall() > room; i += 1) scale(room / tall())
  if (text.most && title[0].size > text.most.title) scale(text.most.title / title[0].size)
  for (const run of title) run.size = Math.round(run.size * 100) / 100
  for (const [i, run] of title.entries()) {
    const k = inkOf(run)
    run.x = i % 2 === 0 ? L - k.l : R - k.r
    run.y = i < 2 ? T - k.t : B - k.b
  }
  const boxes = title.map(abs)
  const runs: TypeRun[] = [...title]
  const small = (line: string, face: TypeRun['face'], role: TypeRun['role'], top: boolean) => {
    if (!line) return true
    const run: TypeRun = { role, text: line, face, size: CORNER_SMALL, x: 0, y: 0, group: top ? 'head' : 'foot' }
    const k = inkOf(run)
    run.x = Math.round(W / 2 - (k.l + k.r) / 2)
    run.y = Math.round(top ? T - k.t : B - k.b)
    const at = abs(run)
    const [left, right] = top ? [boxes[0], boxes[1]] : [boxes[2], boxes[3]]
    if (at.l - left.r < STEP.section || right.l - at.r < STEP.section) return false
    runs.push(run)
    return true
  }
  if (!small(faces.caps ? text.subtitle.toUpperCase() : text.subtitle, faces.latin, 'latin', true)) return undefined
  const foot = [...text.info.split('　').filter(Boolean), text.date].filter(Boolean).join('　')
  if (!small(foot, /[\u2E80-\u9FFF]/u.test(foot) ? faces.info : faces.date, /[\u2E80-\u9FFF]/u.test(foot) ? 'info' : 'date', false)) return undefined
  const art = fitArt(ink, runs, { l: L, r: R, t: T, b: B }, OPTICAL.corners * Math.sqrt((R - L) * (B - T)), { x: 'middle', y: 'middle' }, PICTURE_MIN * H)
  if (!art) return undefined
  return { runs, art, place: CORNERS_PLACE, margin, layout: { runs, relations: [], width: W, height: H, sig: 'corners', score: 1 } }
}

/**
 * Surround 全包围 (docs/LAYOUT_OPTICAL.md, "Surround"): the picture in the middle of the page with type on all
 * four sides, as a designer sets it in layout software: four text frames, each against one margin line.
 *
 * 1. Top: the title, one row, one size, its ink on the top and left margins. This is the one reading start.
 * 2. Bottom: a small flat line (the first Han part of the small text, and the date) with its ink on the bottom
 *    and right margins: the foot, diagonally across from the title.
 * 3. Left: the rest of the Han small text, set vertically, its ink on the left margin.
 * 4. Right: the Latin name turned a quarter clockwise, its ink on the right margin. It grows until it is as long
 *    as the picture is tall, up to SURROUND_LATIN of the title's ink height; no tracking is added.
 * 5. The body's short lines (split at line breaks or ·) are small blocks in the two free corners: the first
 *    lines at the top right, flush right on the top and right margins, the rest at the bottom left, flush left
 *    on the bottom and left margins; a tight step between lines, a section step from the title and the foot.
 * 6. The picture stands between the title and the foot, in the middle by its optical centre, at its optical size
 *    (OPTICAL) or as near under it as a section step from all type allows, and keeps PICTURE_MIN of the page's
 *    height. The side lines start at its top.
 *
 * A text with no Latin name, or with one Han part only, has no four sides and gets none.
 */
export const SURROUND_PLACE = { art: 'within', align: 'axis' } as const
/** The title's ink is at most this share of the type area's width and of the page's height. */
export const SURROUND_TITLE = { wide: 7 / 12, tall: 0.12 }
/** The turned Latin line's ink is at most the title's ink height over this. */
export const SURROUND_LATIN = 2.5
/** A block of short lines holds this many at most. */
export const SURROUND_LINES = 3

export function surroundPoster(text: TypeText, ink: ArtInk, page: { width: number; height: number }, margin: number, faces: InterlockFaces = INTERLOCK_FACES): PicturePoster | undefined {
  const name = titleRow(text.title)
  const han = text.info.split('\u3000').filter(Boolean)
  const latin = faces.caps ? text.subtitle.toUpperCase() : text.subtitle
  if (!name || !latin || han.length < 2) return undefined
  const { width: W, height: H } = page
  const [L, R, T, B] = [margin, W - margin, margin, H - margin]
  const size = (run: TypeRun, k: number) => { run.size = Math.round(run.size * k * 100) / 100 }
  const title: TypeRun = { role: 'title', text: name, face: faces.titles[0], wide: faces.wide, size: 100, x: 0, y: 0, group: 'title' }
  for (let i = 0; i < 4; i += 1) {
    const k = inkOf(title)
    size(title, Math.min((SURROUND_TITLE.wide * (R - L)) / (k.r - k.l), (SURROUND_TITLE.tall * H) / (k.b - k.t), (text.most?.title ?? Infinity) / title.size))
  }
  const tk = inkOf(title)
  title.x = Math.round(L - tk.l)
  title.y = Math.round(T - tk.t)
  const foot: TypeRun = { role: 'info', text: [han[0], text.date].filter(Boolean).join('\u3000'), face: faces.info, size: CORNER_SMALL, x: 0, y: 0, group: 'foot' }
  const fk = inkOf(foot)
  foot.x = Math.round(R - fk.r)
  foot.y = Math.round(B - fk.b)
  const side: TypeRun = { role: 'info', text: han.slice(1).join('\u3000'), face: faces.info, size: CORNER_SMALL, x: 0, y: 0, vertical: true, group: 'side' }
  const turned: TypeRun = { role: 'latin', text: latin, face: faces.latin, size: CORNER_SMALL, x: 0, y: 0, vertical: true, group: 'turn' }
  // The short lines of the body: a block at the top right (ink on the top and right margins, lines flush right)
  // and one at the bottom left (ink on the bottom and left margins, flush left), a tight step between lines.
  const lines = bodyLines(text.body).slice(0, 2 * SURROUND_LINES)
  const block = (part: string[], at: 'head' | 'base'): TypeRun[] | undefined => {
    const set: TypeRun[] = part.map((line) => ({ role: 'info', text: line, face: faces.info, size: CORNER_SMALL, x: 0, y: 0, group: at === 'head' ? 'notes' : 'credits' }))
    let edge = at === 'head' ? T : B
    for (const run of at === 'head' ? set : [...set].reverse()) {
      const k = inkOf(run)
      run.x = Math.round(at === 'head' ? R - k.r : L - k.l)
      run.y = Math.round(at === 'head' ? edge - k.t : edge - k.b)
      edge = at === 'head' ? abs(run).b + STEP.tight : abs(run).t - STEP.tight
    }
    const box = union(set.map(abs))
    if (at === 'head' ? box.l - abs(title).r < STEP.section : abs(foot).l - box.r < STEP.section) return undefined
    return set
  }
  const cut = lines.length > SURROUND_LINES ? Math.ceil(lines.length / 2) : lines.length
  let notes = lines.length ? block(lines.slice(0, cut), 'head') : []
  let credits = lines.length > cut ? block(lines.slice(cut), 'base') : []
  // A block that has no room beside the title goes to the foot with the other.
  if (!notes) { notes = []; credits = block(lines.slice(0, SURROUND_LINES), 'base') }
  if (!notes || !credits) return undefined
  const band = {
    t: Math.max(abs(title).b, ...notes.map((run) => abs(run).b)) + STEP.section,
    b: Math.min(abs(foot).t, ...credits.map((run) => abs(run).t)) - STEP.section,
  }
  const high = ink.b - ink.t
  const [whole, line] = [inkOf(turned), inkOf(side)]
  // The side lines start at the picture's top and are no longer than it is tall, so its size sets the Latin line's.
  const beside = (tall: number): Box[] | undefined => {
    const k = Math.min(tall / (whole.b - whole.t), (tk.b - tk.t) / SURROUND_LATIN / (whole.r - whole.l), (text.most?.latin ?? Infinity) / CORNER_SMALL)
    turned.size = Math.round(CORNER_SMALL * Math.max(1, k) * 100) / 100
    const lk = inkOf(turned)
    if (line.b - line.t > tall || lk.b - lk.t > tall + TOL) return undefined
    return [{ l: L, r: L + line.r - line.l, t: 0, b: line.b - line.t }, { l: R - lk.r + lk.l, r: R, t: 0, b: lk.b - lk.t }]
  }
  const art = fitArt(ink, [title, ...notes, ...credits, foot], { l: L, r: R, ...band }, OPTICAL.on * Math.sqrt((R - L) * (B - T)), { x: 'middle', y: 'middle' }, PICTURE_MIN * H, beside)
  if (!art) return undefined
  beside(high * art.q)
  const lk = inkOf(turned)
  side.x = Math.round(L - line.l)
  side.y = Math.round(art.y - line.t)
  turned.x = Math.round(R - lk.r)
  turned.y = Math.round(art.y - lk.t)
  const runs = [title, ...notes, turned, side, ...credits, foot]
  return { runs, art, place: SURROUND_PLACE, margin, layout: { runs, relations: [], width: W, height: H, sig: 'surround', score: 1 } }
}

/**
 * Half surround 半包围 (docs/LAYOUT_OPTICAL.md, "Half surround"): the picture in the top right corner of the
 * type area, type in an L along the left and the bottom, on a grid of 12 columns and 15 rows, and more air than
 * the surround.
 *
 * 1. Bottom left: the title, one row, one size, its ink on the bottom and left margins, at most HALF_TITLE of the
 *    type area wide and of the page high. The Latin name is one line above it, flush left, an item step (16)
 *    from its ink, grown to the title's width up to the title's ink height over SURROUND_LATIN. Nothing is tracked.
 * 2. Bottom right: the foot, the first Han part of the small text and the date, its ink on the bottom and right
 *    margins. The second block of the body's short lines stands above it, flush right, a group step (32) away.
 * 3. Top left: the other Han parts of the small text and the first block of the body's short lines, flush left,
 *    their ink on the top and left margins: the reading start, diagonally across from the foot.
 * 4. The picture has its ink on the top and right margins, at its optical size (OPTICAL) or as near under it as a
 *    section step from all type allows, and keeps PICTURE_MIN of the page's height.
 *
 * A text with no Latin name, or with nothing for the top left, has no half surround.
 */
export const HALF_PLACE = { art: 'corner', align: 'end' } as const
export const HALF_TITLE = { wide: 8 / 12, tall: 0.12 }

export function halfSurroundPoster(text: TypeText, ink: ArtInk, page: { width: number; height: number }, margin: number, faces: InterlockFaces = INTERLOCK_FACES): PicturePoster | undefined {
  const name = titleRow(text.title)
  const han = text.info.split('\u3000').filter(Boolean)
  const latin = faces.caps ? text.subtitle.toUpperCase() : text.subtitle
  const lines = bodyLines(text.body).slice(0, 2 * SURROUND_LINES)
  const cut = lines.length > SURROUND_LINES ? Math.ceil(lines.length / 2) : lines.length
  const head = [...han.slice(1), ...lines.slice(0, cut)]
  if (!name || !latin || !han.length || !head.length) return undefined
  const { width: W, height: H } = page
  const [L, R, T, B] = [margin, W - margin, margin, H - margin]
  const size = (run: TypeRun, k: number) => { run.size = Math.round(run.size * k * 100) / 100 }
  const title: TypeRun = { role: 'title', text: name, face: faces.titles[0], wide: faces.wide, size: 100, x: 0, y: 0, group: 'title' }
  for (let i = 0; i < 4; i += 1) {
    const k = inkOf(title)
    size(title, Math.min((HALF_TITLE.wide * (R - L)) / (k.r - k.l), (HALF_TITLE.tall * H) / (k.b - k.t), (text.most?.title ?? Infinity) / title.size))
  }
  const tk = inkOf(title)
  title.x = Math.round(L - tk.l)
  title.y = Math.round(B - tk.b)
  const tb = abs(title)
  const above: TypeRun = { role: 'latin', text: latin, face: faces.latin, size: CORNER_SMALL, x: 0, y: 0, group: 'latin' }
  for (let i = 0; i < 4; i += 1) {
    const k = inkOf(above)
    size(above, Math.min((tb.r - tb.l) / (k.r - k.l), (tb.b - tb.t) / SURROUND_LATIN / (k.b - k.t), (text.most?.latin ?? Infinity) / above.size))
  }
  if (above.size < CORNER_SMALL) above.size = CORNER_SMALL
  const ak = inkOf(above)
  above.x = Math.round(L - ak.l)
  // A Latin line stands on its baseline: the step is from the baseline to the title's ink.
  above.y = Math.round(tb.t - STEP.item - baselineInk(above))
  const stack = (part: string[], group: string, at: 'head' | 'base', edge: number, flush: 'l' | 'r'): TypeRun[] => {
    const set: TypeRun[] = part.map((line) => ({ role: 'info', text: line, face: faces.info, size: CORNER_SMALL, x: 0, y: 0, group }))
    for (const run of at === 'head' ? set : [...set].reverse()) {
      const k = inkOf(run)
      run.x = Math.round(flush === 'l' ? L - k.l : R - k.r)
      run.y = Math.round(at === 'head' ? edge - k.t : edge - k.b)
      edge = at === 'head' ? abs(run).b + STEP.tight : abs(run).t - STEP.tight
    }
    return set
  }
  const foot = stack([[han[0], text.date].filter(Boolean).join('\u3000')], 'foot', 'base', B, 'r')
  const credits = lines.length > cut ? stack(lines.slice(cut), 'credits', 'base', abs(foot[0]).t - STEP.group, 'r') : []
  const notes = stack(head, 'notes', 'head', T, 'l')
  const low = [title, above, ...foot, ...credits]
  if (Math.min(...[...foot, ...credits].map((run) => abs(run).l)) - Math.max(tb.r, abs(above).r) < STEP.section) return undefined
  if (Math.max(...notes.map((run) => abs(run).b)) > Math.min(...low.map((run) => abs(run).t)) - STEP.section) return undefined
  const art = fitArt(ink, [...notes, ...low], { l: L, r: R, t: T, b: B }, OPTICAL.half * Math.sqrt((R - L) * (B - T)), { x: 'end', y: 'start' }, PICTURE_MIN * H)
  if (!art) return undefined
  const runs = [...notes, above, title, ...credits, ...foot]
  return { runs, art, place: HALF_PLACE, margin, layout: { runs, relations: [], width: W, height: H, sig: 'half-surround', score: 1 } }
}

/**
 * On the edge 贴边 (docs/LAYOUT_OPTICAL.md, "On the edge"): the type is small and stands on the margins, and the
 * picture is the page's one main visual (every page must have one). The type area is read as
 * three columns by three rows; the type keeps to the top row and the left column.
 *
 * 1. Bottom right: the picture, its ink on the bottom and right margins, at its optical size
 *    (OPTICAL) or as near under it as a section step from all type allows, and at least EDGE_PICTURE_MIN of the
 *    page's height.
 * 2. Top left: the title, one row, one size, its ink on the top and left margins, at most EDGE_TITLE of the type
 *    area wide and of the page high. The Latin name is one line under it, flush left, an item step (16) below
 *    its ink, grown to the title's width up to the title's ink height over SURROUND_LATIN. Nothing is tracked.
 * 3. Top right: the foot line, the first Han part of the small text and the date, its ink on the top and right
 *    margins, a section step or more from the title.
 * 4. Bottom left: the other Han parts of the small text and the body's short lines, flush left, a tight step
 *    apart, their ink on the bottom and left margins, a section step or more from the picture: the small weight
 *    diagonally across from the foot line (压脚).
 *
 * A text with no Latin name, or with nothing for the bottom left, has no such page.
 */
export const EDGE_PLACE = { art: 'edge', align: 'end' } as const
export const EDGE_TITLE = { wide: 1 / 2, tall: 0.08 }
export const EDGE_CELL = 1 / 3
/** The picture is at least this share of the page's height, or the page is not set: it is the main visual. */
export const EDGE_PICTURE_MIN = 0.3

export function edgePoster(text: TypeText, ink: ArtInk, page: { width: number; height: number }, margin: number, faces: InterlockFaces = INTERLOCK_FACES): PicturePoster | undefined {
  const name = titleRow(text.title)
  const han = text.info.split('\u3000').filter(Boolean)
  const latin = faces.caps ? text.subtitle.toUpperCase() : text.subtitle
  const lines = bodyLines(text.body).slice(0, 2 * SURROUND_LINES)
  const low = [...han.slice(1), ...lines].slice(0, 2 * SURROUND_LINES)
  if (!name || !latin || !han.length || !low.length) return undefined
  const { width: W, height: H } = page
  const [L, R, T, B] = [margin, W - margin, margin, H - margin]
  const cell = { w: EDGE_CELL * (R - L), h: EDGE_CELL * (B - T) }
  const size = (run: TypeRun, k: number) => { run.size = Math.round(run.size * k * 100) / 100 }
  const title: TypeRun = { role: 'title', text: name, face: faces.titles[0], wide: faces.wide, size: 100, x: 0, y: 0, group: 'title' }
  for (let i = 0; i < 4; i += 1) {
    const k = inkOf(title)
    size(title, Math.min((EDGE_TITLE.wide * (R - L)) / (k.r - k.l), (EDGE_TITLE.tall * H) / (k.b - k.t), (text.most?.title ?? Infinity) / title.size))
  }
  const tk = inkOf(title)
  title.x = Math.round(L - tk.l)
  title.y = Math.round(T - tk.t)
  const tb = abs(title)
  const under: TypeRun = { role: 'latin', text: latin, face: faces.latin, size: CORNER_SMALL, x: 0, y: 0, group: 'latin' }
  for (let i = 0; i < 4; i += 1) {
    const k = inkOf(under)
    size(under, Math.min((tb.r - tb.l) / (k.r - k.l), (tb.b - tb.t) / SURROUND_LATIN / (k.b - k.t), (text.most?.latin ?? Infinity) / under.size))
  }
  if (under.size < CORNER_SMALL) under.size = CORNER_SMALL
  const uk = inkOf(under)
  under.x = Math.round(L - uk.l)
  under.y = Math.round(tb.b + STEP.item - uk.t)
  const small = (line: string, group: string): TypeRun => ({ role: 'info', text: line, face: faces.info, size: CORNER_SMALL, x: 0, y: 0, group })
  const foot = small([han[0], text.date].filter(Boolean).join('\u3000'), 'foot')
  const fk = inkOf(foot)
  foot.x = Math.round(R - fk.r)
  foot.y = Math.round(T - fk.t)
  const notes = low.map((line) => small(line, 'notes'))
  let edge = B
  for (const run of [...notes].reverse()) {
    const k = inkOf(run)
    run.x = Math.round(L - k.l)
    run.y = Math.round(edge - k.b)
    edge = abs(run).t - STEP.tight
  }
  const head = [title, under].map(abs)
  if (abs(foot).l - Math.max(...head.map((k) => k.r)) < STEP.section) return undefined
  if (Math.max(...head.map((k) => k.b)) > T + cell.h || Math.min(...notes.map((run) => abs(run).t)) < B - cell.h) return undefined
  const runs = [title, under, foot, ...notes]
  const art = fitArt(ink, runs, { l: L, r: R, t: T, b: B }, OPTICAL.edge * Math.sqrt((R - L) * (B - T)), { x: 'end', y: 'end' }, EDGE_PICTURE_MIN * H)
  if (!art) return undefined
  return { runs, art, place: EDGE_PLACE, margin, layout: { runs, relations: [], width: W, height: H, sig: 'edge', score: 1 } }
}

/**
 * Diagonal 对角 (docs/LAYOUT_OPTICAL.md, "Diagonal"): the picture and the title face each other across the page,
 * and the two other corners each hold something small. The picture is the main visual; the title is the second
 * weight. The grid is 12 columns by 15 rows.
 *
 * 1. Top left: the picture, its ink on the top and left margins, at its optical size (OPTICAL) or
 *    as near under it as a section step from all type allows, at least PICTURE_MIN of the page's height.
 * 2. Bottom right: the title, one row, one size, its ink on the bottom and right margins, at most DIAGONAL_TITLE
 *    of the type area wide and of the page high. The Latin name is one line above it, flush right, an item step
 *    from its baseline to the title's ink, grown to the title's width up to the title's ink height over
 *    SURROUND_LATIN. Nothing is tracked.
 * 3. Top right: the foot line, the first Han part of the small text and the date, on the top and right margins.
 * 4. Bottom left: the other Han parts of the small text and the body's short lines, flush left, a tight step
 *    apart, on the bottom and left margins, a section step or more from the title: the small weight across from
 *    the foot line (压脚).
 *
 * A text with no Latin name, or with nothing for the bottom left, has no diagonal.
 */
export const DIAGONAL_PLACE = { art: 'diagonal', align: 'start' } as const
export const DIAGONAL_TITLE = { wide: 6 / 12, tall: 0.14 }

export function diagonalPoster(text: TypeText, ink: ArtInk, page: { width: number; height: number }, margin: number, faces: InterlockFaces = INTERLOCK_FACES): PicturePoster | undefined {
  const name = titleRow(text.title)
  const han = text.info.split('\u3000').filter(Boolean)
  const latin = faces.caps ? text.subtitle.toUpperCase() : text.subtitle
  const lines = bodyLines(text.body)
  const low = [...han.slice(1), ...lines].slice(0, 2 * SURROUND_LINES)
  if (!name || !latin || !han.length || !low.length) return undefined
  const { width: W, height: H } = page
  const [L, R, T, B] = [margin, W - margin, margin, H - margin]
  const size = (run: TypeRun, k: number) => { run.size = Math.round(run.size * k * 100) / 100 }
  const title: TypeRun = { role: 'title', text: name, face: faces.titles[0], wide: faces.wide, size: 100, x: 0, y: 0, group: 'title' }
  for (let i = 0; i < 4; i += 1) {
    const k = inkOf(title)
    size(title, Math.min((DIAGONAL_TITLE.wide * (R - L)) / (k.r - k.l), (DIAGONAL_TITLE.tall * H) / (k.b - k.t), (text.most?.title ?? Infinity) / title.size))
  }
  const tk = inkOf(title)
  title.x = Math.round(R - tk.r)
  title.y = Math.round(B - tk.b)
  const tb = abs(title)
  const above: TypeRun = { role: 'latin', text: latin, face: faces.latin, size: CORNER_SMALL, x: 0, y: 0, group: 'latin' }
  for (let i = 0; i < 4; i += 1) {
    const k = inkOf(above)
    size(above, Math.min((tb.r - tb.l) / (k.r - k.l), (tb.b - tb.t) / SURROUND_LATIN / (k.b - k.t), (text.most?.latin ?? Infinity) / above.size))
  }
  if (above.size < CORNER_SMALL) above.size = CORNER_SMALL
  const ak = inkOf(above)
  above.x = Math.round(R - ak.r)
  // A Latin line stands on its baseline: the step is from the baseline to the title's ink.
  above.y = Math.round(tb.t - STEP.item - baselineInk(above))
  const small = (line: string, group: string): TypeRun => ({ role: 'info', text: line, face: faces.info, size: CORNER_SMALL, x: 0, y: 0, group })
  const foot = small([han[0], text.date].filter(Boolean).join('\u3000'), 'foot')
  const fk = inkOf(foot)
  foot.x = Math.round(R - fk.r)
  foot.y = Math.round(T - fk.t)
  const notes = low.map((line) => small(line, 'notes'))
  let edge = B
  for (const run of [...notes].reverse()) {
    const k = inkOf(run)
    run.x = Math.round(L - k.l)
    run.y = Math.round(edge - k.b)
    edge = abs(run).t - STEP.tight
  }
  if (Math.min(tb.l, abs(above).l) - Math.max(...notes.map((run) => abs(run).r)) < STEP.section) return undefined
  const runs = [foot, above, title, ...notes]
  const art = fitArt(ink, runs, { l: L, r: R, t: T, b: B }, OPTICAL.diagonal * Math.sqrt((R - L) * (B - T)), { x: 'start', y: 'start' }, PICTURE_MIN * H)
  if (!art) return undefined
  return { runs, art, place: DIAGONAL_PLACE, margin, layout: { runs, relations: [], width: W, height: H, sig: 'diagonal', score: 1 } }
}

/**
 * Curve 曲线 (docs/LAYOUT_OPTICAL.md, "Curve"): four blocks down the page, left and right in turn, so the eye
 * swings from side to side. The picture is the main visual.
 *
 * 1. Left, top: the title, one row, one size, its ink on the top and left margins, at most CURVE_TITLE of the
 *    type area wide and of the page high. The Latin name is one line under it, flush left, an item step (16)
 *    below its ink, grown to the title's width up to the title's ink height over SURROUND_LATIN. Nothing is
 *    tracked.
 * 2. Right: the picture, its ink on the right margin and its optical centre in the middle of the
 *    page's height, at its optical size (OPTICAL) or as near under it as a section step from all type allows, at
 *    least PICTURE_MIN of the page's height.
 * 3. Left: the other Han parts of the small text and the body's short lines (CURVE_LINES at most), flush left, a
 *    tight step apart, a section step over the foot line.
 * 4. Right, bottom: the foot line, the first Han part of the small text and the date, on the bottom and right
 *    margins (压脚, diagonally across from the title).
 *
 * A text with no Latin name, or with nothing for the third block, has no curve.
 */
export const CURVE_PLACE = { art: 'curve', align: 'end' } as const
export const CURVE_TITLE = { wide: 8 / 12, tall: 0.12 }
export const CURVE_LINES = 4

export function curvePoster(text: TypeText, ink: ArtInk, page: { width: number; height: number }, margin: number, faces: InterlockFaces = INTERLOCK_FACES): PicturePoster | undefined {
  const name = titleRow(text.title)
  const han = text.info.split('\u3000').filter(Boolean)
  const latin = faces.caps ? text.subtitle.toUpperCase() : text.subtitle
  const lines = bodyLines(text.body)
  const low = [...han.slice(1), ...lines].slice(0, CURVE_LINES)
  if (!name || !latin || !han.length || !low.length) return undefined
  const { width: W, height: H } = page
  const [L, R, T, B] = [margin, W - margin, margin, H - margin]
  const size = (run: TypeRun, k: number) => { run.size = Math.round(run.size * k * 100) / 100 }
  const title: TypeRun = { role: 'title', text: name, face: faces.titles[0], wide: faces.wide, size: 100, x: 0, y: 0, group: 'title' }
  for (let i = 0; i < 4; i += 1) {
    const k = inkOf(title)
    size(title, Math.min((CURVE_TITLE.wide * (R - L)) / (k.r - k.l), (CURVE_TITLE.tall * H) / (k.b - k.t), (text.most?.title ?? Infinity) / title.size))
  }
  const tk = inkOf(title)
  title.x = Math.round(L - tk.l)
  title.y = Math.round(T - tk.t)
  const tb = abs(title)
  const under: TypeRun = { role: 'latin', text: latin, face: faces.latin, size: CORNER_SMALL, x: 0, y: 0, group: 'latin' }
  for (let i = 0; i < 4; i += 1) {
    const k = inkOf(under)
    size(under, Math.min((tb.r - tb.l) / (k.r - k.l), (tb.b - tb.t) / SURROUND_LATIN / (k.b - k.t), (text.most?.latin ?? Infinity) / under.size))
  }
  if (under.size < CORNER_SMALL) under.size = CORNER_SMALL
  const uk = inkOf(under)
  under.x = Math.round(L - uk.l)
  under.y = Math.round(tb.b + STEP.item - uk.t)
  const small = (line: string, group: string): TypeRun => ({ role: 'info', text: line, face: faces.info, size: CORNER_SMALL, x: 0, y: 0, group })
  const foot = small([han[0], text.date].filter(Boolean).join('\u3000'), 'foot')
  const fk = inkOf(foot)
  foot.x = Math.round(R - fk.r)
  foot.y = Math.round(B - fk.b)
  const notes = low.map((line) => small(line, 'notes'))
  let edge = abs(foot).t - STEP.section
  for (const run of [...notes].reverse()) {
    const k = inkOf(run)
    run.x = Math.round(L - k.l)
    run.y = Math.round(edge - k.b)
    edge = abs(run).t - STEP.tight
  }
  const runs = [title, under, ...notes, foot]
  const art = fitArt(ink, runs, { l: L, r: R, t: T, b: B }, OPTICAL.curve * Math.sqrt((R - L) * (B - T)), { x: 'end', y: 'middle' }, PICTURE_MIN * H)
  if (!art) return undefined
  return { runs, art, place: CURVE_PLACE, margin, layout: { runs, relations: [], width: W, height: H, sig: 'curve', score: 1 } }
}

/** The posters with the type all round the picture, by the name `layout.surround` and `layout.corners` ask for them with. */
export const AROUND = { corners: cornersPoster, on: surroundPoster, half: halfSurroundPoster, edge: edgePoster, diagonal: diagonalPoster, curve: curvePoster } as const
export type AroundKind = keyof typeof AROUND

/**
 * Every page has one main visual. In the arrangements whose type is small all through, that is the picture: its optical
 * size (`opticalSize`) is at least this share of the type area's, or it is so tall that a slim or open subject with
 * little ink leads the page too. A wide picture on a tall page does neither.
 */
export const MAIN_VISUAL = { looks: 0.42, tall: 0.45 }
const SMALL_TYPE: AroundKind[] = ['edge', 'diagonal', 'curve']

/** Whether a poster with the type round the picture has its main visual. */
export function hasMainVisual(kind: AroundKind, { art, margin }: PicturePoster, ink: ArtInk, page: { width: number; height: number }): boolean {
  return !SMALL_TYPE.includes(kind) || opticalSize(ink) * art.q >= MAIN_VISUAL.looks * Math.sqrt((page.width - 2 * margin) * (page.height - 2 * margin)) || (ink.b - ink.t) * art.q >= MAIN_VISUAL.tall * page.height
}
