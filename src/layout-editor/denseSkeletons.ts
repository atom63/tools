import type { Kind } from '../tools/data-chart/layouts'
import { figureOf, han, titleLines } from './denseWords'
import { faceOf, foot, GAP, right, type Page } from './densePage'

/*
 * The skeletons of the dense posters (dense.ts). Each says where the title, its second title, the picture, the rows
 * and the small groups stand, in shares of the page. Four sizes are on every page: the title, a second title, one
 * figure or date between, and the notes.
 */

/** `tight` counts up from 0 until the words have room: smaller notes, then lower rows. */
type Skeleton = (page: Page, m: number, tight: number) => void

const STRIP: Kind[] = ['bars', 'grid', 'lanes', 'table']
const COLUMN: Kind[] = ['timeline', 'bars', 'table']

/** What is set large beside the title: the number of the row that stands out, or the first fact; and the facts left. */
function lead(page: Page) {
  const [first = '', ...rest] = page.words.facts
  const figure = figureOf(page.words.rows)
  return figure ? { big: figure, small: [first, ...rest].filter(Boolean) } : { big: first, small: rest }
}

const area = (page: Page) => Math.sqrt(page.size.width * page.size.height)

export const SKELETONS = {
  /** The scene is the paper: titles, rows and one large figure stand on it. */
  ground(page, m, tight) {
    const { size: { width: W, height: H }, words } = page
    const wide = W - 2 * m
    const n = page.notesIn[tight]
    page.cover({ x: 0, y: 0, w: W, h: H })
    page.ground = 'scene'
    const { big, small } = lead(page)
    const line = small.length > 1 ? page.line(m, wide, { b: H - m }, small, n) : [page.stack(small, { l: m, b: H - m }, n)]
    const second = page.second({ l: m, t: m }, wide, H * 0.11, 1, 'loud')
    const end = page.columns(m, foot(second) + GAP, words.notes.length > 1 ? wide * 0.72 : wide * 0.42, n)
    const figure = page.lines('meta', [big], page.manner.second, { c: W / 2, b: line[0].y - GAP }, wide, H * (tight > 1 ? 0.1 : 0.14), 'loud')
    const deep = page.deep(H * (tight > 2 ? 0.13 : 0.16))
    page.rows({ x: m, y: figure.y - GAP - deep, w: wide, h: deep }, STRIP, false)
    const title = page.title(titleLines(words.title, 1), { c: W / 2, b: figure.y - GAP * 2 - deep }, wide, H * 0.25)
    page.apart(end, title)
  },
  /** Two fields: titles above, and below them the scene or a flat colour, with the date and the rows on it. */
  halves(page, m, tight) {
    const { size: { width: W, height: H }, words } = page
    const { scene } = page.pictures
    const wide = W - 2 * m
    const n = page.notesIn[tight]
    const { big, small } = lead(page)
    const y0 = Math.round(H * 0.47)
    const field = { x: 0, y: y0, w: W, h: H - y0 }
    if (scene) page.cover(field)
    else page.panel(field, page.field())
    const title = page.title(words.title, { l: m, t: m }, wide * 0.72, H * (tight > 1 ? 0.2 : 0.24))
    const second = page.second({ l: m, t: foot(title) + GAP * 0.9 }, wide * (scene ? 0.6 : 0.5), H * (scene ? 0.08 : 0.12), scene ? 1 : 2, 'loud')
    if (scene) {
      page.columns(m, foot(second) + GAP, wide, n)
      page.apart(page.columns(m, foot(second) + GAP, wide, n, []), { x: 0, y: y0, w: W, h: 0 })
    }
    page.ground = scene ? 'scene' : page.field()
    const foots = page.line(m, wide, { b: H - m }, small.length > 1 ? small.slice(1) : small, n)
    const top = small.length > 1 ? page.lines('meta', [small[0]], page.manner.title, { l: m, t: y0 + GAP }, wide * 0.52, H * 0.05, 'loud') : { x: m, y: y0 + GAP, w: 0, h: 0 }
    const w = wide * 0.46
    const b = foots[0].y - GAP
    if (scene) {
      page.lines('meta', [big], page.manner.title, { l: m, b }, w * 0.86, H * 0.12, 'loud')
      page.rows({ x: W - m - w, y: y0 + GAP, w, h: b - y0 - GAP }, COLUMN, false)
    } else {
      const figure = page.lines('meta', [big], page.manner.title, { l: m, t: foot(top) + GAP * 0.8 }, w * 0.8, H * 0.08)
      const end = page.notes(m, foot(figure) + GAP, w, n)
      page.through({ x: m, y: end + GAP, w: W - m, h: b - end - GAP }, 'start')
      // It crosses from one field into the other, and stands in the title where that leaves it no room beside it.
      const from = title.w > wide * 0.55 ? foot(title) - title.h * 0.15 : m * 0.6
      page.place({ x: m + w + GAP * 0.6, y: from, w: W - (m + w + GAP * 0.6) - m * 0.3, h: foots[0].y - GAP * 0.6 - from }, area(page) * 0.66, { x: 0.6, y: 1 }, true)
    }
  },
  /** The picture hangs from the top edge, the words beside it, the title across the foot. */
  hung(page, m, tight) {
    const { size: { width: W, height: H }, words } = page
    const wide = W - 2 * m
    const n = page.notesIn[tight]
    const { big, small } = lead(page)
    const w = wide * 0.52
    const title = page.title(words.title, { l: m, b: H - m }, wide, H * 0.31)
    const second = page.second({ l: m, b: title.y - GAP }, wide * 0.6, H * 0.07, 1, 'loud')
    const facts = page.stack(small, { l: m, t: m }, n * 1.45, w)
    const figure = page.lines('meta', [big], page.manner.title, { l: m, t: foot(facts) + GAP }, w * 0.72, H * 0.075, 'loud')
    const end = page.columns(m, foot(figure) + GAP, page.alone ? wide : w, n)
    if (page.alone) page.apart(end, second)
    page.through({ x: m, y: end + GAP, w: W - m, h: second.y - GAP * 1.2 - end - GAP }, 'start')
    page.place({ x: m + w + GAP * 0.6, y: 0, w: W - (m + w + GAP * 0.6) - m * 0.4, h: title.y - GAP * 0.6 }, area(page) * 0.62, { x: 0.6, y: page.squat() ? 0.4 : 0 }, true)
  },
  /** Lines of type down the page, each its own size, face and colour, with the picture standing in front of them. */
  stacked(page, m, tight) {
    const { size: { width: W, height: H }, words } = page
    const wide = W - 2 * m
    const n = page.notesIn[tight]
    const { big, small } = lead(page)
    // The rows are to be read: smaller notes come with a lower foot.
    const low = tight > 1 ? 0.052 : 0.072
    const [one, two] = titleLines(words.subtitle, 2)
    const top = page.lines('subtitle', [one], page.manner.second, { r: W - m, t: m }, wide, H * 0.13)
    const next = two ? page.lines('subtitle', [two], page.manner.second, { r: W - m, t: foot(top) + GAP * 0.7 }, wide * 0.68, H * 0.12) : top
    const title = page.title(words.title, { r: W - m, t: foot(next) + GAP }, wide * 0.6, H * (tight > 1 ? 0.2 : 0.24), 'loud')
    const last = page.lines('meta', [small.at(-1) ?? ''], page.manner.title, { r: W - m, b: H - m }, wide * 0.62, H * low, 'loud')
    page.stack(small.slice(1, -1), { l: m, b: H - m }, n, wide * 0.32)
    const figure = page.lines('meta', [big], page.manner.title, { l: m, b: last.y - GAP * 0.9 }, wide * 0.36, H * low, 'loud')
    const date = small.length > 1 ? page.lines('meta', [small[0]], page.manner.second, { r: W - m, b: last.y - GAP * 0.9 }, wide * 0.54, H * low) : figure
    const l = m + wide * 0.45
    const b = Math.min(date.y, figure.y) - GAP * 1.2
    const end = page.columns(l, foot(title) + GAP, W - m - l, n)
    page.through({ x: 0, y: end + GAP, w: W - m, h: b - end - GAP }, 'end')
    page.place({ x: m * 0.3, y: foot(top) - top.h * 0.1, w: l - GAP * 0.6 - m * 0.3, h: figure.y - GAP * 0.7 - foot(top) + top.h * 0.1 }, area(page) * 0.6, { x: 0.5, y: 1 }, true)
  },
  /** The title on two plates that step down the page, the second title turned along the edge. */
  plates(page, m, tight) {
    const { size: { width: W, height: H }, words } = page
    const n = page.notesIn[tight]
    const { big, small } = lead(page)
    const lines = titleLines(words.title, 2)
    const face = faceOf(page.manner.title, words.title)
    const more = { vertical: true, leading: 1 }
    const size = Math.min(...lines.map((line) => page.fit(line, face, W * 0.21, H * 0.37, more)))
    const deep = lines.map((line) => page.long(line, face, size, more))
    const across = Math.min(W * 0.21, size)
    const pad = size * 0.09
    const color = page.field()
    const x = m + W * 0.09
    const edge = page.put('subtitle', words.subtitle, faceOf(page.manner.second, words.subtitle), page.fit(words.subtitle, faceOf(page.manner.second, words.subtitle), W * 0.065, lines[1] ? deep[0] - m * 0.4 : H * 0.56, more), { l: m * 0.7, t: m }, undefined, more)
    // The first runs off the top edge, the second hangs from its corner.
    const first = { x, y: 0, w: across + 2 * pad, h: m * 0.6 + deep[0] + pad }
    const second = { x: right(first), y: foot(first) + H * 0.08, w: first.w, h: (deep[1] ?? 0) + 2 * pad }
    page.panel(first, color)
    if (lines[1]) page.panel(second, color)
    page.ground = color
    page.put('title', lines[0], face, size, { c: first.x + first.w / 2, t: m * 0.6 }, undefined, more)
    if (lines[1]) page.put('title', lines[1], face, size, { c: second.x + second.w / 2, t: second.y + pad }, undefined, more)
    page.ground = 'paper'
    // Under a second title that ends beside the first plate, the words have the width of both.
    const l0 = lines[1] ? m : x
    const left = { l: l0, w: second.x - GAP - l0 }
    const facts = page.stack(small, { l: left.l, t: foot(first) + GAP }, n, left.w)
    page.notes(left.l, foot(facts) + GAP, left.w, n)
    const l = right(second) + GAP
    const plate = { x: l, y: H - H * 0.13, w: W - l, h: H * 0.13 }
    page.panel(plate, color)
    page.ground = color
    page.lines('meta', [big], page.manner.title, { l: l + GAP * 0.7, t: plate.y + GAP * 0.7 }, W - l - m - GAP * 0.7, plate.h - GAP * 0.7 - m * 0.7)
    page.ground = 'paper'
    page.rows({ x: l, y: H * 0.56, w: W - m - l, h: plate.y - GAP - H * 0.56 }, COLUMN, false)
    page.place({ x: right(first) + GAP * 0.4, y: m * 0.6, w: W - right(first) - GAP * 0.4 - m * 0.3, h: H * 0.56 - GAP - m * 0.6 }, area(page) * 0.6, { x: 0.6, y: 0.7 }, true)
    page.apart(foot(edge), { x: 0, y: H, w: 0, h: 0 })
  },
  /** The picture stands through the rows: each runs across the page behind it, its name at one side and the rest at the other. */
  through(page, m, tight) {
    const { size: { width: W, height: H }, words } = page
    const wide = W - 2 * m
    const n = page.notesIn[tight]
    const { big, small } = lead(page)
    const title = page.title(words.title, { l: m, t: m }, wide, H * (tight > 1 ? 0.2 : 0.25), 'loud')
    const side = wide * 0.3
    const second = page.second({ l: m, t: foot(title) + GAP }, side, H * 0.1, 3)
    const facts = page.stack(small, { r: W - m, t: foot(title) + GAP }, n, side)
    const foots = page.measure((on) => Math.max(0, ...words.notes.map((note, i) => on.note(note, m + i, 0, side, n))))
    const beside = words.notes.length === 2
    const end = beside ? H - m - foots : H - m
    const deep = tight > 1 ? 0.34 : 0.4
    const from = Math.max(foot(second), foot(facts)) + GAP
    const last = beside ? end - GAP : H * 0.84
    const top = Math.max(from, last - H * deep)
    const clear = page.parted({ x: m, y: top, w: wide, h: last - top })
    if (beside) words.notes.forEach((note, i) => page.note(note, i ? W - m - side : m, end, side, n))
    else page.columns(m, last + GAP, wide, n)
    if (!beside) page.apart(last, { x: 0, y: last + GAP, w: 0, h: 0 })
    if (big && top - foot(second) > H * 0.09) page.lines('meta', [big], page.manner.second, { l: m, b: top - GAP }, side, H * 0.06)
    else if (big) page.put('meta', big, faceOf(page.manner.title, big), n * 1.6, { r: W - m, b: top - GAP * 0.7 })
    // It keeps clear of the type at the rows' ends, and of the words that stand beside it over and under them.
    const [l, r] = clear ? [Math.max(clear[0], right(second), beside ? m + side : 0), Math.min(clear[1], facts.x, beside ? W - m - side : W)] : [m + side, W - m - side]
    const head = foot(title) - title.h * 0.12
    page.place({ x: l + GAP * 0.5, y: head, w: r - l - GAP, h: (beside ? H - m * 0.5 : last) - head }, area(page) * 0.7, { x: 0.5, y: 1 }, true)
  },
  /** The title's lines each as wide as the paper lets them be, or its characters two in a row, and the words in what they leave. */
  wall(page, m, tight) {
    const { size: { width: W, height: H }, words } = page
    const wide = W - 2 * m
    const n = page.notesIn[tight]
    const { big, small } = lead(page)
    const chars = [...words.title.replace(/\s+/g, '')]
    const foots = page.line(m, wide, { b: H - m }, small, n)
    const low = foots[0].y - GAP
    if (chars.length <= 8 && chars.every(han)) {
      const lines = Array.from({ length: Math.ceil(chars.length / 2) }, (_, i) => chars.slice(i * 2, i * 2 + 2).join(''))
      const title = page.title(lines, { l: m, t: m }, wide * 0.62, (low - m) * 0.98, 'loud', 0.06)
      const l = right(title) + GAP
      const w = W - m - l
      const second = page.second({ l, t: m }, w, H * 0.14, 4)
      const figure = page.lines('meta', [big], page.manner.title, { l, b: low }, w, H * 0.07)
      const end = page.notes(l, foot(second) + GAP, w, n)
      page.rows({ x: l, y: end + GAP, w, h: page.deep(figure.y - GAP - end - GAP) }, COLUMN, false)
      page.apart(end, figure)
      return
    }
    const room = H * (words.rows.trim() ? 0.5 : 0.62)
    // As many lines as fill the most of that room.
    const set = Array.from({ length: 4 }, (_, i) => titleLines(words.title, i + 1))
      .map((lines) => ({ lines, h: page.measure((on) => lines.reduce((y, line) => foot(on.title([line], { l: 0, t: y }, wide, H)) + GAP * 0.6, 0)) }))
      .filter(({ h }) => h <= room)
      .reduce<string[]>((best, { lines }) => (lines.length > best.length ? lines : best), [words.title])
    const under = set.reduce((y, line, i) => foot(page.title([line], { l: m, t: y }, wide, H, i % 2 ? 'plain' : 'loud')) + GAP * 0.6, m) + GAP * 0.4
    const w = wide * 0.44
    const second = page.second({ l: m, t: under }, w, H * 0.12, 2)
    const figure = page.lines('meta', [big], page.manner.second, { l: m, b: low }, w, H * 0.11)
    page.apart(foot(second), figure)
    const end = page.columns(m + w + GAP * 1.5, under, wide - w - GAP * 1.5, n)
    page.apart(end, { x: 0, y: low + GAP, w: 0, h: 0 })
    page.rows({ x: m + w + GAP * 1.5, y: end + GAP, w: wide - w - GAP * 1.5, h: low - end - GAP }, COLUMN, false)
  },
  /** Bands of colour across the paper, each as deep as what it says, with the picture standing in front of them all. */
  bands(page, m, tight) {
    const { size: { width: W, height: H }, words } = page
    const wide = W - 2 * m
    const n = page.notesIn[tight]
    const { big, small } = lead(page)
    const color = page.field()
    const pad = GAP * 0.55
    const thin = n + 2 * pad
    const band = (y: number, h: number) => {
      page.panel({ x: 0, y: Math.round(y), w: W, h: Math.round(h) }, color)
      page.ground = color
    }
    band(0, thin + m * 0.3)
    page.line(m, wide, { b: thin + m * 0.3 - pad }, small, n)
    page.ground = 'paper'
    const title = page.title(words.title, { l: m, t: thin + m * 0.3 + GAP }, wide, H * 0.27, 'loud')
    const y1 = foot(title) + GAP
    band(y1, H * 0.09)
    page.second({ l: m, t: y1 + pad * 1.2 }, wide * 0.56, H * 0.09 - pad * 2.4, 1)
    page.ground = 'paper'
    const w = wide * 0.5
    const t = y1 + H * 0.09 + GAP
    const end = page.columns(m, t, page.alone ? wide : w, n)
    const y2 = H - H * 0.15
    page.through({ x: m, y: end + GAP, w: W - m, h: page.deep(y2 - GAP - end - GAP) }, 'start')
    page.apart(end, { x: 0, y: y2, w: 0, h: 0 })
    band(y2, H - y2)
    page.lines('meta', [big], page.manner.title, { l: m, b: H - m * 0.7 }, w * 0.9, H * 0.15 - m * 0.7 - pad)
    page.ground = 'paper'
    page.place({ x: m + w + GAP * 0.6, y: y1 - title.h * 0.1, w: W - (m + w + GAP * 0.6) - m * 0.3, h: H - m * 0.35 - y1 + title.h * 0.1 }, area(page) * 0.66, { x: 0.5, y: 1 }, true)
  },
  /** Everything about the middle axis: two titles, the picture, the rows across as a strip of steps. */
  axis(page, m, tight) {
    const { size: { width: W, height: H }, words } = page
    const { scene } = page.pictures
    const wide = W - 2 * m
    const n = page.notesIn[tight]
    const c = W / 2
    const { big, small } = lead(page)
    const foots = page.line(m, wide, { b: H - m }, small, n)
    const second = page.second({ c, t: m }, wide, H * 0.13, 1)
    const title = page.title([words.title], { c, t: foot(second) + GAP * 0.9 }, wide * 0.84, H * 0.16, 'loud')
    const figure = page.lines('meta', [big], page.manner.second, { c, b: foots[0].y - GAP }, wide, H * 0.085, 'loud')
    const t = figure.y - GAP - page.measure((on) => on.columns(m, 0, wide, n))
    page.columns(m, t, wide, n)
    const deep = page.deep(H * (tight > 1 ? 0.11 : 0.14))
    const strip = { x: m, y: t - GAP - deep, w: wide, h: deep }
    page.rows(strip, STRIP, false)
    const steps = page.steps(strip, H * 0.12)
    const b = steps ? strip.y - steps : strip.y
    if (scene) page.cover({ x: 0, y: foot(title) + GAP, w: W, h: b - 2 * GAP - foot(title) })
    else if (!steps) page.place({ x: m * 0.3, y: foot(title) - title.h * 0.12, w: W - m * 0.6, h: b - GAP * 0.6 - foot(title) + title.h * 0.12 }, area(page) * 0.6, { x: 0.5, y: 1 }, true)
    page.apart(foot(title), { x: 0, y: b - H * 0.02, w: 0, h: 0 })
  },
  /** Two titles side by side, the words in columns under them, and the picture as the foot of the page. */
  columns(page, m, tight) {
    const { size: { width: W, height: H }, words } = page
    const { scene } = page.pictures
    const wide = W - 2 * m
    const n = page.notesIn[tight]
    const { big, small } = lead(page)
    const w = (wide - GAP) / 2
    const second = page.second({ l: m, t: m }, w * 0.92, H * 0.19, 3)
    const title = page.title(words.title, { r: W - m, t: m }, w, H * 0.21, 'loud')
    const end = page.columns(m, Math.max(foot(second), foot(title)) + GAP * 1.2, wide, n)
    const t = end + GAP * 1.2
    const y0 = H * 0.66
    const side = wide * 0.36
    const date = page.lines('meta', [small[0] ?? ''], page.manner.title, { l: m, t }, side, H * 0.055, 'loud')
    const facts = page.stack(small.slice(1), { l: m, t: foot(date) + GAP * 0.8 }, n, side)
    page.apart(foot(facts), { x: 0, y: y0, w: 0, h: 0 })
    page.rows({ x: m + side + GAP * 1.5, y: t, w: wide - side - GAP * 1.5, h: y0 - GAP - t }, ['timeline', 'bars', 'table', 'grid'], false)
    if (scene) {
      page.cover({ x: 0, y: Math.round(y0), w: W, h: Math.round(H - y0) })
      page.ground = 'scene'
      page.lines('meta', [big], page.manner.second, { r: W - m, b: H - m }, wide * 0.6, H * 0.12, 'loud')
    } else {
      const l = page.wide() ? 0.3 : 0.42
      page.lines('meta', [big], page.manner.second, { l: m, b: H - m }, wide * l, H * 0.14)
      page.place({ x: m + wide * l + GAP, y: y0, w: W - (m + wide * l + GAP) - m * 0.2, h: H - y0 }, area(page) * 0.6, { x: 0.7, y: 1 })
    }
  },
  /** The title across the head, the picture hanging into it, words beside, rows across the foot. */
  masthead(page, m, tight) {
    const { size: { width: W, height: H }, words } = page
    const wide = W - 2 * m
    const n = page.notesIn[tight]
    const title = page.title(page.wide() ? [words.title] : words.title, { l: m, t: m }, wide, H * 0.33)
    const half = wide * 0.46
    const sub = page.second({ l: m, t: foot(title) + GAP }, half, H * 0.1, 2, 'loud')
    const top = page.deep(1) ? H * (tight > 1 || page.wide() ? 0.72 : 0.67) : H * 0.9
    // The picture's head is its face: it may stand over the title's foot, the title never over it.
    const from = foot(title) - title.h * 0.12
    if (page.wide()) {
      const end = page.columns(m, foot(sub) + GAP * 0.8, wide, n)
      page.place({ x: 0, y: end + GAP, w: W, h: top - GAP * 1.5 - end }, area(page) * 0.62, { x: 0.5, y: 0.5 }, true)
    } else {
      if (page.alone) page.columns(m, foot(sub) + GAP, wide, n)
      else page.notes(m, foot(sub) + GAP, half, n)
      page.place({ x: m + half + GAP, y: from, w: W - m * 0.4 - (m + half + GAP), h: top - GAP - from }, area(page) * 0.5, { x: 0.6, y: 1 }, true)
    }
    const foots = page.line(m, wide, { b: H - m }, words.facts, n)
    page.rows({ x: m, y: top, w: wide, h: foots[0].y - GAP - top }, ['timeline', 'bars', 'grid', 'table'], false)
  },
  /** The title down the left side, everything else in the column beside it. */
  spine(page, m, tight) {
    const { size: { width: W, height: H }, words } = page
    const n = page.notesIn[tight]
    const face = faceOf(page.manner.title, words.title)
    const said = page.manner.id === 'narrow' ? words.title.toUpperCase() : words.title
    const title = page.put('title', said, face, page.fit(said, face, W * 0.27, H - 2 * m, { vertical: true }), { l: m, t: m }, undefined, { vertical: true }, 'loud')
    const l = right(title) + GAP * 1.25
    const w = W - m - l
    const { big, small } = lead(page)
    const sub = page.second({ l, t: m }, w, H * 0.12, 2)
    const figure = page.lines('meta', [big], page.manner.title, { l, t: foot(sub) + GAP }, w * 0.5, H * 0.06, 'loud')
    const info = page.stack(small, { r: W - m, t: foot(sub) + GAP }, n)
    const from = Math.max(foot(figure), foot(info)) + GAP * 0.6
    const low = H * 0.62
    page.place({ x: l - GAP * 0.5, y: from, w: W - l + GAP * 0.5 - m * 0.2, h: low - GAP - from }, area(page) * 0.5, { x: 0.6, y: 0.8 })
    const end = page.columns(l, low, w, n)
    page.apart(end, { x: 0, y: H - m + GAP, w: 0, h: 0 })
    page.rows({ x: l, y: end + GAP, w, h: H - m - end - GAP }, COLUMN, false)
  },
  /** The rows hang from the paper's top edge over its whole width, the title stands under them. */
  hanging(page, m, tight) {
    const { size: { width: W, height: H }, words } = page
    const wide = W - 2 * m
    const n = page.notesIn[tight]
    const deep = H * (tight > 1 ? 0.3 : 0.36)
    page.rows({ x: 0, y: 0, w: W, h: deep }, ['lanes'], true, { 'chart.line': 0 })
    const { big, small } = lead(page)
    const title = page.title(words.title, { l: m, t: deep + GAP * 1.2 }, wide, H * 0.24, 'loud')
    const half = wide * 0.5
    const sub = page.second({ l: m, t: foot(title) + GAP }, half, H * 0.1, 2)
    const end = page.columns(m, foot(sub) + GAP * 0.8, half, n)
    const info = page.stack(small, { l: m, b: H - m }, n)
    const figure = page.lines('meta', [big], page.manner.title, { l: m, b: info.y - GAP * 0.8 }, half * 0.8, H * 0.07, 'loud')
    page.apart(end, figure)
    page.place({ x: m + half + GAP, y: title.y + title.h * 0.5, w: W - (m + half + GAP) - m * 0.3, h: H - m * 0.4 - title.y - title.h * 0.5 }, area(page) * 0.5, { x: 0.8, y: 1 }, true)
  },
  /** The picture larger than the page has room for, the words in one narrow column on its empty side. */
  giant(page, m, tight) {
    const { size: { width: W, height: H }, words } = page
    const wide = W - 2 * m
    const n = page.notesIn[tight]
    const w = wide * 0.42
    const count = Math.min(3, Math.max(2, words.title.trim().split(/\s+/).length))
    const title = page.title(titleLines(words.title, count), { l: m, t: m }, wide, H * 0.3, 'loud', 0.08)
    page.place({ x: m + w + GAP * 0.6, y: H * 0.18, w: W * (page.squat() ? 0.68 : 0.9), h: H * 0.8 }, area(page) * 0.76, { x: 0, y: 1 }, true)
    const sub = page.second({ l: m, t: foot(title) + GAP }, w, H * 0.09, 2)
    const end = page.alone ? page.columns(m, foot(sub) + GAP * 0.8, wide, n) : page.notes(m, foot(sub) + GAP * 0.8, w, n)
    const { big, small } = lead(page)
    const info = page.stack(small, { l: m, b: H - m }, n, w)
    const figure = page.lines('meta', [big], page.manner.title, { l: m, b: info.y - GAP * 0.8 }, w * 0.9, H * 0.065, 'loud')
    page.apart(end, figure)
    page.through({ x: m, y: end + GAP, w: W - m, h: figure.y - GAP - end - GAP }, 'start')
  },
  /** The title in two corners, the picture between them, words and rows on its two sides. */
  corners(page, m, tight) {
    const { size: { width: W, height: H }, words } = page
    const wide = W - 2 * m
    const n = page.notesIn[tight]
    const lines = titleLines(words.title, 2)
    const size = Math.min(...lines.map((line) => page.fit(line, faceOf(page.manner.title, line), wide * 0.72, H * 0.17)))
    const head = page.title([lines[0]], { l: m, t: m }, wide * 0.72, size)
    const end = lines[1] ? page.title([lines[1]], { r: W - m, b: H - m }, head.w * 1.4, head.h) : page.second({ r: W - m, b: H - m }, wide * 0.66, H * 0.12, 1, 'loud')
    const { big, small } = lead(page)
    const t = foot(head) + GAP
    const b = end.y - GAP
    const side = wide * 0.34
    const sub = lines[1] ? page.second({ l: m, t }, side, H * 0.13, 3, 'loud') : { x: m, y: t, w: 0, h: 0 }
    page.notes(m, foot(sub) + (lines[1] ? GAP : 0), side, n)
    page.stack(small, { r: W - m, t: m }, n)
    page.lines('meta', [big], page.manner.title, { l: m, b: H - m }, Math.min(side, end.x - m - GAP), H * 0.06, 'loud')
    const rows = { x: W - m - wide * 0.4, y: t, w: wide * 0.4, h: b - t }
    page.rows(rows, COLUMN, true)
    page.place({ x: m + side + GAP * 0.4, y: t, w: rows.x - GAP - m - side, h: b - t }, area(page) * 0.4, { x: 0.5, y: 0.6 })
  },
  /** The rows are the poster: a line of title, the rows across, and a foot of picture, date and words. */
  ledger(page, m, tight) {
    const { size: { width: W, height: H }, words } = page
    const wide = W - 2 * m
    const n = page.notesIn[tight]
    const { big, small } = lead(page)
    const top = page.line(m, wide, { t: m }, small, n)
    const title = page.title([words.title], { l: m, t: foot(top[0]) + GAP * 0.8 }, wide, H * 0.22, 'loud')
    const second = page.second({ l: m, t: foot(title) + GAP * 0.9 }, wide, H * 0.075, 1)
    const w = wide * 0.5
    const from = foot(second) + GAP
    const t = H * (tight > 1 ? 0.76 : 0.72)
    page.rows({ x: m, y: from, w: wide, h: t - GAP - from }, ['timeline', 'bars', 'table'], true)
    const figure = page.lines('meta', [big], page.manner.title, { l: m, t }, w, H * 0.085, 'loud')
    page.columns(m, foot(figure) + GAP, w, n)
    page.place({ x: m + w + GAP * 0.6, y: t - GAP * 0.5, w: W - m * 0.3 - (m + w + GAP * 0.6), h: H - m * 0.3 - t + GAP * 0.5 }, area(page) * 0.5, { x: 0.7, y: 1 })
  },
} satisfies Record<string, Skeleton>

export type DenseKind = keyof typeof SKELETONS
