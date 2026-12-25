import type { PageGrid, Rect } from '../page/grid'
import { frameRect } from '../page/grid'
import { INK_FROM, type Layer } from '../page/render'
import { TEXT_DEFAULTS } from '../page/resolve'
import { setText } from '../page/text'
import { LAYOUT_TEXTS, type Align, type AxisPage, type Frame, type LayoutText, type MadePart, type PageLayout, type ResolvedPage, type ResolvedText, type ShapeElement, type TextColor, type TextElement } from '../page/types'
import type { FaceName } from '../tools/layout/face'
import { artInk, artMask, contrastRatio } from '../tools/layout/layer'
import { cutPoster, overLockups, picturePoster, TYPE_FACES, typeLayouts, type ArtInk } from '../tools/layout/type'
import { AROUND, bodyLines, hasMainVisual, type AroundKind, type PicturePoster } from '../tools/layout/type/picture'
import { LAYERED, LAYERED_FACES, layeredLayouts } from '../tools/layout/type/layered'
import { interlockLockups } from '../tools/layout/type/interlock'
import { abs, hash, PAGE, rank, relationError, STEP, TOL, union, type Box } from '../tools/layout/type/common'
import { missingIn, type TypeRun } from '../tools/layout/type/setter'
import { typeText } from '../tools/layout/type/text'
import { createOccupancy, type Occupancy } from '../tools/occupancy'
import { RATIO_SIZES } from '../tools/ratios'
import { isCjk } from '../tools/layout/typeset'
import { copyTracks, dropLostTracks, elementOf } from '../page/motion'
import { DENSE_FACES, densePosters, denseWords, type DensePoster } from './dense'
import { lightness, type DensePictures } from './densePage'
import { freeId, isGraphic, without } from './document'
import { solid, specks, withLook } from './looks'

/*
 * The layout engine as the editor's "generate": the page's words and its picture go in, and the engine's
 * posters come out as elements, one text frame for every run of type and one frame for the picture, so each can
 * be moved by hand afterwards. The engine (src/tools/layout/type) keeps all the rules; this only gives it the
 * page, keeps its results clear of what stays, and writes them down. Pure: load `GENERATE_FACES` and the phrases first.
 */

/** The engine plans on a page whose short side is `PAGE` px; every canvas here is 1600. */
const scaleOf = (page: ResolvedPage) => Math.min(RATIO_SIZES[page.canvas].width, RATIO_SIZES[page.canvas].height) / PAGE

const TYPE_ONLY = ['interlock', 'stepped', 'vertical', 'foot'] as const
/** Running text: the size of the engine's small text, on a line step for reading. */
const BODY: ResolvedText = { ...TEXT_DEFAULTS, text: '', face: 'hanText', size: 16, leading: 1.6 }
export const GENERATE_FACES: FaceName[] = [...new Set<FaceName>([...TYPE_ONLY.flatMap((kind) => TYPE_FACES[kind]), ...LAYERED_FACES.titles, LAYERED_FACES.latin, LAYERED_FACES.info, BODY.face])]
/** How many arrangements a run goes through at most. */
export const MOST = 24
/** Widths of a lockup beside something that stays, as shares of the page's short side: the engine's own, then narrower. */
const NARROWER = [0.46, 0.4, 0.34, 0.28, 0.22]
/** The space running text keeps to the rest of the type, canvas px. */
export const BODY_GAP = STEP.section * 2
/** The columns running text may take. */
const BODY_COLUMNS = [4, 5, 3, 6]

/** A picture's pixels at its own size, RGBA. */
export interface Pixels {
  data: ArrayLike<number>
  width: number
  height: number
  background: string
}

/** Where a picture has ink, for the engine: whatever is not its ground, read as `inkBounds` reads it. */
export function pixelOccupancy({ data, width, height, background }: Pixels): Occupancy {
  const ground = [1, 3, 5].map((i) => parseInt(background.slice(i, i + 2), 16))
  // Inked pixels above and left of every corner, so any rectangle's coverage is four reads.
  const row = width + 1
  const sums = new Uint32Array(row * (height + 1))
  for (let y = 0; y < height; y += 1) {
    let line = 0
    for (let x = 0; x < width; x += 1) {
      const at = (y * width + x) * 4
      if (Math.abs(data[at] - ground[0]) + Math.abs(data[at + 1] - ground[1]) + Math.abs(data[at + 2] - ground[2]) >= INK_FROM) line += 1
      sums[(y + 1) * row + x + 1] = sums[y * row + x + 1] + line
    }
  }
  const clamp = (value: number, max: number) => Math.min(max, Math.max(0, Math.round(value)))
  const fine = (x0: number, y0: number, x1: number, y1: number) => {
    const [l, t, r, b] = [clamp(x0, width), clamp(y0, height), clamp(x1, width), clamp(y1, height)]
    if (r <= l || b <= t) return 0
    return (sums[b * row + r] - sums[t * row + r] - sums[b * row + l] + sums[t * row + l]) / ((r - l) * (b - t))
  }
  const occupancy = { ...createOccupancy(width, height), fine }
  const { cols, rows, cell, data: cells } = occupancy
  for (let r = 0; r < rows; r += 1) for (let c = 0; c < cols; c += 1) cells[r * cols + c] = fine(c * cell, r * cell, (c + 1) * cell, (r + 1) * cell)
  return occupancy
}

/** What the engine is given for a page never generated before: its own words, read by their size, and its largest picture. */
export function readLayoutFrom(page: ResolvedPage, layers: Layer[]): PageLayout {
  const free = (id: string) => !page.overrides[id]?.locked && !page.overrides[id]?.hidden
  const layout: PageLayout = {}
  const made: Record<string, LayoutText> = {}
  const texts = page.elements.flatMap((element) => (element.kind === 'text' && free(element.id) ? [element] : [])).sort((a, b) => b.text.size - a.text.size)
  for (const { id, text } of texts) {
    const words = text.text.trim()
    const long = [...words].length > 30
    const part: LayoutText = !layout.title ? 'title' : long ? 'body' : !layout.subtitle ? 'subtitle' : 'meta'
    layout[part] = layout[part] ? `${layout[part]}${part === 'body' ? '\n' : ' · '}${words}` : words
    made[id] = part
  }
  if (texts.length) layout.made = made
  const area = (layer: Layer) => layer.box.w * layer.box.h
  const [largest] = layers.filter((layer) => layer.kind === 'graphic' && isFramed(page, layer.id) && !isPiece(page, layer.id)).sort((a, b) => area(b) - area(a))
  if (largest) layout.picture = largest.id
  return layout
}

const isFramed = (page: ResolvedPage, id: string) => !!(page.overrides[id]?.frame ?? page.elements.find((element) => element.id === id)?.frame)

const isPiece = (page: ResolvedPage, id: string) => page.elements.some((element) => element.id === id && element.kind === 'graphic' && !!element.config.tool.piece)

/** The layout's picture as the engine reads it: its ink, and the grid and size it is read from. */
interface Art {
  ink: ArtInk
  occupancy: Occupancy
  canvas: { width: number; height: number }
}

/** Something on the page the layout keeps clear of, engine px: a box, and what of it is ink where that is known. */
interface Stay {
  box: Box
  inks: (box: Box) => boolean
}

/** One arrangement the engine found, in engine px; `art` is the picture's ink corner and its scale. */
interface Arrangement {
  runs: TypeRun[]
  art?: { x: number; y: number; q: number }
  /** The picture lies over the type. */
  front?: boolean
  /** The running text is among the runs, a line each, so it needs no frame of its own. */
  whole?: boolean
}

const AROUND_KINDS = Object.keys(AROUND) as AroundKind[]
/** What the pages of a series share: one arrangement, and the largest title and subtitle, canvas px. */
export interface SeriesRule {
  kind: SeriesKind
  most?: { title: number; latin: number }
}
export const SERIES_KINDS = [...AROUND_KINDS, ...LAYERED]
export type SeriesKind = AroundKind | (typeof LAYERED)[number]

export type Refusal = 'title' | 'lockedTitle' | 'missing' | 'room' | 'dense' | 'look'
/** Every arrangement that fits, each written down when it is asked for, from 0. */
type Arranged = { count: number; at: (index: number) => AxisPage } | { refused: Refusal; missing?: string }
export type Generated = { page: AxisPage; pick: number; count: number } | { refused: Refusal; missing?: string }

const overlap = (a: Box, b: Box) => a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b
const grow = (box: Box, by: number): Box => ({ l: box.l - by, r: box.r + by, t: box.t - by, b: box.b + by })

/** A turned frame's box, upright. */
function reach({ box, frame, rotate }: Layer): Box {
  const [cx, cy] = [frame.x + frame.w / 2, frame.y + frame.h / 2]
  const turn = (rotate * Math.PI) / 180
  const corners = [box.x, box.x + box.w].flatMap((x) => [box.y, box.y + box.h].map((y) => [cx + (x - cx) * Math.cos(turn) - (y - cy) * Math.sin(turn), cy + (x - cx) * Math.sin(turn) + (y - cy) * Math.cos(turn)]))
  return { l: Math.min(...corners.map(([x]) => x)), r: Math.max(...corners.map(([x]) => x)), t: Math.min(...corners.map(([, y]) => y)), b: Math.max(...corners.map(([, y]) => y)) }
}

/** Takes one from each list in turn, so the first few picks differ in kind. */
function interleave<T>(lists: T[][]): T[] {
  return Array.from({ length: Math.max(0, ...lists.map((list) => list.length)) }, (_, i) => lists.flatMap((list) => list.slice(i, i + 1))).flat()
}

/** The nine places a lockup can stand on the type area. */
function placed(runs: TypeRun[], size: { width: number; height: number }, margin: number): TypeRun[][] {
  const box = union(runs.map(abs))
  const xs = [margin - box.l, size.width - margin - box.r, (size.width - box.l - box.r) / 2]
  const ys = [margin - box.t, size.height - margin - box.b, (size.height - box.t - box.b) / 2]
  return ys.flatMap((dy) => xs.map((dx) => runs.map((run) => ({ ...run, x: run.x + dx, y: run.y + dy }))))
}

/** The widest a line of the running text may be to stand in a block round the picture, as a share of the type area. */
const SHORT_LINE = 5 / 12

/**
 * The poster with the type all round the picture, of one kind: with the running text's lines in its blocks where
 * they are short and few enough for all of them to be set, else without it.
 */
function around(kind: AroundKind, words: Record<LayoutText, string>, size: { width: number; height: number }, margin: number, ink: ArtInk, most?: { title: number; latin: number }): Arrangement[] {
  const set = (body: string) => AROUND[kind]({ ...typeText({ ...words, body }), most }, ink, size, margin)
  const { info, date } = typeText({ ...words, body: '' })
  /** The blocks take so many lines: a poster that leaves one of the small text's out is none. */
  const says = (poster: PicturePoster | undefined, lines: string[]) => {
    const left = (poster?.runs ?? []).filter(({ role }) => role === 'info' || role === 'date').flatMap(({ text }) => text.split('\u3000'))
    return lines.every((line) => left.includes(line) && left.splice(left.indexOf(line), 1))
  }
  const small = [...info.split('\u3000'), date].filter(Boolean)
  const full = words.body ? set(words.body) : undefined
  const lines = bodyLines(words.body)
  // A sentence is running text, not a short line: it wraps in a frame of its own.
  const short = (poster: PicturePoster) => poster.runs.every((run) => !lines.includes(run.text) || abs(run).r - abs(run).l <= SHORT_LINE * (size.width - 2 * margin))
  const whole = !!full && short(full) && says(full, [...small, ...lines])
  const poster = whole ? full : set('')
  return poster && says(poster, small) && hasMainVisual(kind, poster, ink, size) ? [{ runs: poster.runs, art: poster.art, whole }] : []
}

/** Every arrangement that fits the page and keeps clear of what stays on it. */
function arrangements(page: ResolvedPage, words: Record<LayoutText, string>, stays: Stay[], art?: Art, series?: SeriesRule): Arrangement[] {
  const c = scaleOf(page)
  const { width, height } = RATIO_SIZES[page.canvas]
  const size = { width: Math.round(width / c), height: Math.round(height / c) }
  const margin = Math.round(page.grid.margin / c)
  // Its layouts set running text into the lockup; here that has a frame of its own.
  const fields = { ...words, body: '' }
  const colours = { ink: '#000000', accent: '#000000' }
  const each = (at: (pick: number) => { found: Arrangement; count: number } | undefined) => {
    const out: Arrangement[] = []
    for (let pick = 1, count = 1; pick <= Math.min(count, MOST); pick += 1) {
      const next = at(pick)
      if (!next) break
      count = next.count
      out.push(next.found)
    }
    return out
  }

  const most = series?.most && { title: series.most.title / c, latin: series.most.latin / c }
  let lists: Arrangement[][]
  if (series) {
    lists = art
      ? AROUND_KINDS.filter((kind) => kind === series.kind).map((kind) => around(kind, words, size, margin, art.ink, most))
      : LAYERED.filter((kind) => kind === series.kind).map((kind) => layeredLayouts(kind, { ...typeText(fields), most }, size, margin, LAYERED_FACES, 2).map(({ runs }) => ({ runs })))
  } else if (art) {
    const mask = artMask(art.occupancy, art.canvas, art.ink)
    const cut = (kind: 'crop' | 'behind') =>
      each((pick) => {
        const got = cutPoster(kind, fields, size, margin, pick, art.ink, mask, colours)
        return got && { found: { runs: got.poster.runs, art: got.poster.art, front: got.poster.front }, count: got.count }
      })
    lists = [
      each((pick) => {
        const got = picturePoster(fields, size, margin, pick, art.ink, colours)
        return got && { found: { runs: got.poster.runs, art: got.poster.art }, count: got.count }
      }),
      cut('crop'),
      cut('behind'),
      ...AROUND_KINDS.map((kind) => around(kind, words, size, margin, art.ink)),
    ]
  } else {
    const text = typeText(fields)
    const whole = [
      ...TYPE_ONLY.map((kind) => typeLayouts(kind, fields, size.width / size.height).map(({ runs }) => ({ runs }))),
      ...LAYERED.map((kind) => layeredLayouts(kind, text, size, margin, LAYERED_FACES, 2).map(({ runs }) => ({ runs }))),
    ]
    // Beside something that stays, a lockup also stands at the edges of the type area.
    const narrow = NARROWER.flatMap((share) => rank(interlockLockups(text, size, share * PAGE, hash(`beside|${fields.title}|${share}`) % 100000).filter((layout) => relationError(layout.runs, layout.relations) <= TOL / 2), 2))
    const lockups = stays.length ? [...overLockups(fields, size, margin), ...narrow].map(({ runs }) => runs) : []
    lists = stays.length ? [...lockups.map((runs) => placed(runs, size, margin).map((at) => ({ runs: at }))), ...whole] : whole
  }

  const inside = grow({ l: margin, r: size.width - margin, t: margin, b: size.height - margin }, 2)
  const seen = new Set<string>()
  const fits = ({ runs, art: at }: Arrangement) => {
    const key = JSON.stringify([runs.map(({ text, x, y, size: em }) => [text, Math.round(x), Math.round(y), em]), at && [at.x, at.y, at.q].map((value) => Math.round(value * 20))])
    if (seen.has(key)) return false
    seen.add(key)
    const boxes = runs.map(abs)
    if (boxes.some((box) => box.l < inside.l || box.r > inside.r || box.t < inside.t || box.b > inside.b + STEP.item)) return false
    if (stays.some((stay) => boxes.some((box) => stay.inks(grow(box, STEP.section - 1))))) return false
    return !at || !art || !stays.some(({ box }) => pictureInks(art, at, grow(box, STEP.group)))
  }
  return interleave(lists.map((list) => list.filter(fits))).slice(0, MOST)
}

/** Whether a picture standing at `at` has ink in a box of the page, engine px. */
function pictureInks({ ink, occupancy, canvas }: Art, at: { x: number; y: number; q: number }, box: Box) {
  const own = Math.min(canvas.width, canvas.height) / PAGE
  const x = (value: number) => ((value - at.x) / at.q + ink.l) * own
  const y = (value: number) => ((value - at.y) / at.q + ink.t) * own
  return occupancy.fine!(x(box.l), y(box.t), x(box.r), y(box.b)) > 0
}

/** Words as the engine takes them: it breaks its own lines, and reads a break of the hand as the space it may break at. */
const oneLine = (text: string) => text.trim().replace(/\s+/gu, ' ')

const plain = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')

/** Which of the words a run carries: the engine may set them in capitals, split them or put a mark before them. */
function partOf(run: TypeRun, words: Record<LayoutText, string>): LayoutText {
  const text = plain(run.text)
  if (run.role === 'info' && bodyLines(words.body).includes(run.text) && !typeText({ ...words, body: '' }).info.split('\u3000').includes(run.text)) return 'body'
  const by = { title: 'title', latin: 'subtitle', info: 'meta', date: 'meta', row: undefined } as const
  return by[run.role] ?? (['title', 'subtitle', 'meta'] as const).find((part) => text && plain(words[part]).includes(text)) ?? 'meta'
}

/** What the runs of an arrangement are drawn in, on the page's palette. */
interface RunColours {
  /** The accent shows on the ground. */
  accent: boolean
  /** Of the text behind another, and how opaque it is there. */
  back: TextColor
  thinned?: number
  /** Of what a text shares with the one it crosses. */
  crossing: TextColor
}

function runColours(roles: ResolvedPage['palette']['roles']): RunColours {
  const { ink, background } = roles
  const between = (a: string, b: string) => contrastRatio(a, b) ?? 0
  const spare = (['accent', 'secondary'] as const).flatMap((role) => (roles[role] ? [{ role, color: roles[role] }] : []))
  // Text behind another shows on the ground and leaves the ink on it readable; with no such colour it is the ink, thinned.
  const back = spare.find(({ color }) => between(color, ink) >= 3 && between(color, background) >= 1.25)?.role
  const thinned = back ? undefined : ([0.5, 0.45, 0.4, 0.35, 0.3, 0.25, 0.2, 0.15].find((share) => between(mixed(background, ink, share), ink) >= 3) ?? 0.1)
  // The crossing is told from both the ink and the ground by its colour, or else it is the ground.
  const far = ({ color }: { color: string }) => Math.min(colourDistance(color, ink), colourDistance(color, background))
  const crossing = spare.filter((item) => far(item) > 0.2).sort((a, b) => far(b) - far(a))[0]?.role ?? 'background'
  return { accent: !!roles.accent && between(roles.accent, background) >= 3, back: back ?? 'ink', thinned, crossing }
}

/** How far apart two colours look: the distance in OKLab. */
function colourDistance(a: string, b: string) {
  const [p, q] = [a, b].map((hex) => {
    const [r, g, v] = [1, 3, 5].map((i) => {
      const s = parseInt(hex.slice(i, i + 2), 16) / 255
      return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
    })
    const [l, m, n] = [0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * v, 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * v, 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * v].map(Math.cbrt)
    return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * n, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * n, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * n]
  })
  return Math.hypot(...p.map((value, i) => value - q[i]))
}

/** The colour `b` leaves on `a` at an opacity of `share`. */
export const mixed = (a: string, b: string, share: number) => `#${[1, 3, 5].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - share) + parseInt(b.slice(i, i + 2), 16) * share).toString(16).padStart(2, '0')).join('')}`

/** The frame that sets a run where the engine set it: the text's ink on the run's ink, its frame no wider than one line needs. */
function frameRun(run: TypeRun, align: Align, c: number, colours: RunColours): Omit<TextElement, 'id'> {
  const ink = abs(run)
  const target: Rect = { x: ink.l * c, y: ink.t * c, w: (ink.r - ink.l) * c, h: (ink.b - ink.t) * c }
  const size = Math.round(run.size * c * 10) / 10
  const text: ResolvedText = { ...TEXT_DEFAULTS, text: run.text, face: run.face, size, tracking: Math.round(((run.tracking ?? 0) / run.size) * 1000), vertical: !!run.vertical, outline: !!run.outline, leading: 1.2, color: run.back ? colours.back : colours.accent && run.accent ? 'accent' : 'ink', textOver: run.crossed ? colours.crossing : undefined }
  const along = run.vertical ? target.h : target.w
  const set = (length: number) => setText(text, run.vertical ? { x: 0, y: 0, w: 1, h: length } : { x: 0, y: 0, w: length, h: 1 }, align, 'start')
  let length = Math.ceil(along) + 1
  let at = set(length)
  const lines = () => new Set(at.runs.map((piece) => (run.vertical ? piece.x : piece.y))).size
  while ((lines() > 1 || at.over[run.vertical ? 'h' : 'w'] > 0) && length < along + 4 * size) at = set((length += Math.ceil(size / 8)))
  // One line's own depth: what it runs past a frame of one px.
  const depth = Math.ceil(at.over[run.vertical ? 'w' : 'h'] + 1)
  if (run.vertical) at = setText(text, { x: 0, y: 0, w: depth, h: length }, align, 'start')
  const share = { start: 0, center: 0.5, end: 1 }[align]
  const x = target.x - at.box.x + (run.vertical ? 0 : (target.w - at.box.w) * share)
  const y = target.y - at.box.y + (run.vertical ? (target.h - at.box.h) * share : 0)
  const frame = { x: Math.round(x), y: Math.round(y), w: run.vertical ? depth : length, h: run.vertical ? length : depth }
  const { face, color, textOver, tracking, vertical, outline } = text
  return without({ text: run.text, face, size, color: color === 'ink' ? undefined : color, textOver, tracking: tracking || undefined, vertical: vertical || undefined, outline: outline || undefined, frame, align: align === 'start' ? undefined : align })
}

/** Which end of a line stands on the lockup's shared edge: the one that must not move when the words change. */
function alignOf(run: TypeRun, runs: TypeRun[]): Align {
  if (run.vertical) return 'start'
  const own = abs(run)
  const others = runs.filter((other) => other !== run && !other.vertical).map(abs)
  const near = (a: number, b: number) => Math.abs(a - b) <= 2
  if (others.some((other) => near(other.l, own.l))) return 'start'
  if (others.some((other) => near(other.r, own.r))) return 'end'
  return others.some((other) => near(other.l + other.r, own.l + own.r)) ? 'center' : 'start'
}

/** A grid frame for running text, clear of everything: at the foot or the head of the page first, on an edge the lockup already has. */
function bodyFrame(grid: PageGrid, heights: Map<number, number>, edges: number[], blocked: (box: Rect) => boolean): { frame: Frame; low: boolean } | undefined {
  let best: { frame: Frame; low: boolean; cost: number } | undefined
  for (const [columns, height] of heights) {
    const rows = Math.max(1, Math.ceil((height + grid.gutter) / (grid.cell.h + grid.gutter)))
    for (let column = 1; column + columns - 1 <= grid.columns; column += 1) {
      for (let row = 1; row + rows - 1 <= grid.rows; row += 1) {
        const frame: Frame = { columns: [column, column + columns - 1], rows: [row, row + rows - 1] }
        const rect = frameRect(grid, frame)
        const below = grid.rows - (row + rows - 1)
        const on = column === 1 || column + columns - 1 === grid.columns || edges.some((edge) => Math.abs(edge - rect.x) <= 8)
        const cost = Math.min(below, 2 + row - 1) + (on ? 0 : 4) + BODY_COLUMNS.indexOf(columns) / 2
        if ((best && cost >= best.cost) || blocked(rect)) continue
        best = { frame, low: below < row - 1, cost }
      }
    }
  }
  return best
}

/**
 * The page with its words and picture arranged by the engine: the `pick`-th (from 1, wrapping) of what fits.
 * Locked elements, and every element the layout does not name, stay as they are and are kept clear of; a
 * picture without a frame is the page's ground and is set over. `pixels` are those of the layout's picture.
 */
export function generateLayout(source: AxisPage, page: ResolvedPage, layers: Layer[], pick: number, pixels?: Pixels, series?: SeriesRule): Generated {
  const all = arrange(source, page, layers, pixels, series)
  if ('refused' in all) return all
  const wrap = (count: number) => (((Math.round(pick) - 1) % count) + count) % count
  const { look, made = {} } = page.layout ?? {}
  // One part of a look that is locked keeps the rest of it.
  const looks = Object.entries(made).filter(([, part]) => part === 'look')
  const own = looks.some(([id]) => page.overrides[id]?.locked) ? looks : []
  // The pages of a series are arranged only; a look that is locked stays as it is.
  if (!look || series || own.length) {
    const index = wrap(all.count)
    const next = all.at(index)
    const kept = own.length ? { ...next, layout: { ...next.layout, made: { ...next.layout?.made, ...Object.fromEntries(own) } } } : next
    return { page: keepMoves(source, kept), pick: index + 1, count: all.count }
  }
  const chosen = page.layout?.picture
  const picture = chosen !== undefined && page.overrides[chosen]?.hidden ? undefined : chosen
  const size = RATIO_SIZES[page.canvas]
  const shown = layers.find(({ id }) => id === picture)
  const unplaced = source.elements.find(({ id }) => id === picture)
  const stood = shown ? { x: Math.round(shown.box.x), y: Math.round(shown.box.y), w: Math.round(shown.box.w), h: Math.round(shown.box.h) } : undefined
  const laid = Array.from({ length: all.count }, (_, index) => {
    const arranged = all.at(index)
    const left = !!unplaced && arranged.elements.includes(unplaced)
    return withLook(look, { page: arranged, grid: page.grid, size, picture, stood: left ? stood : undefined, turned: left && !!shown?.rotate, index }, page)
  }).filter((one) => one !== undefined)
  if (!laid.length) return { refused: 'look' }
  // Tiles too small to be seen are taken only where there is nothing else.
  const roomy = look === 'tiles' ? laid.filter((one) => !specks(one, size)) : laid
  const looked = roomy.length ? roomy : laid
  const index = wrap(looked.length)
  return { page: keepMoves(source, { ...looked[index], layout: { ...looked[index].layout, pick: index + 1 } }), pick: index + 1, count: looked.length }
}

function arrange(source: AxisPage, page: ResolvedPage, layers: Layer[], pixels?: Pixels, series?: SeriesRule): Arranged {
  const c = scaleOf(page)
  const layout = page.layout ?? {}
  const locked = (id: string) => !!page.overrides[id]?.locked
  const made = Object.entries(layout.made ?? {})
  if (made.some(([id, part]) => part === 'title' && locked(id))) return { refused: 'lockedTitle' }
  // Words that a locked element carries are on the page already.
  const kept = new Set(made.filter(([id]) => locked(id)).map(([, part]) => part))
  const words = Object.fromEntries(LAYOUT_TEXTS.map((part) => [part, kept.has(part) ? '' : part === 'body' ? (layout.body ?? '').trim() : oneLine(layout[part] ?? '')])) as Record<LayoutText, string>
  if (!words.title) return { refused: 'title' }
  const said = { ...words }
  // The engine's subtitle is a Latin line in a Latin face: a Chinese one is set with the small text.
  if ([...words.subtitle].some(isCjk)) {
    words.meta = kept.has('meta') ? '' : [words.subtitle, words.meta].filter(Boolean).join(' · ')
    words.subtitle = ''
  }

  // One line of a part that is locked keeps the part's other lines too, or they would be lost.
  const replaced = new Set(made.filter(([, part]) => part !== 'rows' && !(kept as Set<string>).has(part)).map(([id]) => id))
  const picture = layout.picture !== undefined && pixels && isFramed(page, layout.picture) && !page.overrides[layout.picture]?.hidden ? layout.picture : undefined
  let art: Art | undefined
  if (picture && pixels) {
    const canvas = { width: pixels.width, height: pixels.height }
    let occupancy = pixelOccupancy(pixels)
    let ink = artInk(occupancy, canvas)
    if (ink && layout.look === 'tiles' && !series) {
      const own = Math.min(canvas.width, canvas.height) / PAGE
      occupancy = pixelOccupancy(solid(pixels, scaled(ink, own)))
      ink = artInk(occupancy, canvas)
    }
    if (ink) art = { ink, occupancy, canvas }
  }
  const read = art
  // What stays is a box, but the layout's own picture is its silhouette: words may stand in the room beside it.
  const standing = (without?: string): Stay[] =>
    layers
      .filter(({ id }) => !replaced.has(id) && id !== without && isFramedOrText(page, id))
      .map((layer) => {
        const box = scaled(reach(layer), 1 / c)
        if (!read || layer.id !== picture || layer.kind !== 'graphic' || layer.rotate || layer.clipped) return { box, inks: (other) => overlap(box, other) }
        const q = (layer.scale * Math.min(read.canvas.width, read.canvas.height)) / PAGE / c
        const at = { x: layer.x / c + read.ink.l * q, y: layer.y / c + read.ink.t * q, q }
        return { box, inks: (other) => pictureInks(read, at, other) }
      })
  if (picture && locked(picture)) art = undefined
  // The pages of a series share where the picture stands as well: none keeps its own, and none goes without.
  if (series && (series.kind in AROUND ? !art : picture)) return { refused: 'room' }
  // Asked for by name, or because the page has rows, which the plain arrangements have no place for.
  const dense = series || layout.style === 'plain' ? undefined : denseLayout(source, page, layers, said, replaced, picture, art, pixels)
  if (dense && 'missing' in dense) {
    if (layout.style === 'dense') return { refused: 'missing', missing: dense.missing }
  } else if (dense) {
    return { count: dense.length, at: (index) => setDense(source, dense[index], replaced, index + 1) }
  }
  if (layout.style === 'dense' && !series) return { refused: 'dense' }
  let stays = standing(art && picture)
  let found = arrangements(page, words, stays, art, series)
  // Where the engine has no poster for the picture (a wide page), it stays and the words go round it.
  if (!found.length && art && !series) {
    art = undefined
    stays = standing()
    found = arrangements(page, words, stays, undefined, series)
  }
  const clean = found.filter(({ runs }) => !runs.some((run) => missingIn(run).length))
  if (found.length && !clean.length) return { refused: 'missing', missing: [...new Set(found[0].runs.flatMap(missingIn))].join(' ') }

  // Running text takes what is left; an arrangement that leaves it nothing is passed over.
  const body: ResolvedText = { ...BODY, text: words.body, size: BODY.size * c }
  const heights = new Map(words.body ? BODY_COLUMNS.filter((columns) => columns <= page.grid.columns).map((columns) => {
    const { w } = frameRect(page.grid, { columns: [1, columns], rows: [1, 1] })
    return [columns, setText(body, { x: 0, y: 0, w, h: 1 }, 'start', 'start').over.h + 1]
  }) : [])
  // Tiles would hide a title that stands behind the picture.
  const all = clean.filter(({ front }) => !front || layout.look !== 'tiles').flatMap((item): (Arrangement & { body?: { frame: Frame; low: boolean } })[] => {
    if (!words.body || item.whole) return [item]
    const boxes = item.runs.map(abs)
    const blocked = (rect: Rect) => {
      const box = scaled({ l: rect.x, r: rect.x + rect.w, t: rect.y, b: rect.y + rect.h }, 1 / c)
      const clear = grow(box, STEP.section - 1)
      return boxes.some((other) => overlap(other, clear)) || stays.some((stay) => stay.inks(clear)) || !!(art && item.art && pictureInks(art, item.art, grow(box, STEP.group)))
    }
    const at = bodyFrame(page.grid, heights, item.runs.map((run) => abs(run).l * c), blocked)
    return at ? [{ ...item, body: at }] : []
  })
  if (!all.length) return { refused: 'room' }

  return { count: all.length, at: (index) => write(all[index], index) }

  function write(chosen: (typeof all)[number], index: number): AxisPage {
    const { roles } = page.palette
    const colours = runColours(roles)

    const overrides = { ...source.overrides }
    for (const id of replaced) delete overrides[id]
    // A chart that was drawn for a dark panel or a photo goes back to the page's own ink.
    const dressed = new Set(made.filter(([, part]) => part === 'rows').map(([id]) => id))
    let elements = source.elements.filter(({ id }) => !replaced.has(id)).map((element) => (dressed.has(element.id) && isGraphic(element) ? { ...element, parameters: { ...element.parameters, 'chart.fill': 'open' } } : element))
    if (art && picture && pixels && chosen.art) {
      const own = Math.min(pixels.width, pixels.height) / PAGE
      const { x, y, q } = chosen.art
      const { x: left, y: top, w, h } = layers.flatMap((layer) => (layer.id === picture && layer.kind === 'graphic' ? [layer.picture.ink] : []))[0]
      const frame = { x: Math.round((x + (left / own - art.ink.l) * q) * c), y: Math.round((y + (top / own - art.ink.t) * q) * c), w: Math.round((w / own) * q * c), h: Math.round((h / own) * q * c) }
      elements = elements.map((element) => (element.id === picture && isGraphic(element) ? without({ ...element, frame, fit: undefined }) : element))
      // The engine places the picture whole and upright.
      const { opacity } = overrides[picture] ?? {}
      delete overrides[picture]
      if (opacity !== undefined) overrides[picture] = { opacity }
    }

    const names: Record<string, MadePart> = Object.fromEntries(made.filter(([, part]) => (kept as Set<string>).has(part)))
    const texts: TextElement[] = []
    const add = (part: LayoutText, element: Omit<TextElement, 'id'>) => {
      const id = freeId({ ...source, elements: [...elements, ...texts] }, part)
      names[id] = part
      // What the printer does to the title stays with the title.
      const was = Object.entries(source.layout?.made ?? {}).findLast(([, made]) => made === part)?.[0]
      const { finish, overprint } = source.elements.find((item) => item.id === was) ?? {}
      texts.push({ id, ...element, ...(finish ? { finish } : {}), ...(overprint ? { overprint } : {}) })
    }
    for (const run of chosen.runs) {
      add(partOf(run, words), frameRun(run, alignOf(run, chosen.runs), c, colours))
      if (run.back && colours.thinned) overrides[texts.at(-1)!.id] = { opacity: colours.thinned }
    }
    if (chosen.body) add('body', without({ text: words.body, face: body.face, size: body.size, leading: body.leading, frame: chosen.body.frame, anchor: chosen.body.low ? ('end' as const) : undefined }))

    const at = chosen.front ? elements.findIndex(({ id }) => id === picture) : elements.length
    const next: AxisPage = without({
      ...source,
      elements: elements.toSpliced(at, 0, ...texts),
      overrides: Object.keys(overrides).length ? overrides : undefined,
      layout: { ...layout, pick: index + 1, made: names },
    })
    return next
  }
}

const CHART = 'data-chart'

/** The faces a page needs to be arranged: those of the dense posters only where it is one or has rows. */
export const generateFaces = (page: AxisPage): FaceName[] => (page.layout?.style === 'dense' || page.elements.some((element) => isGraphic(element) && element.tool === CHART) ? [...new Set([...GENERATE_FACES, ...DENSE_FACES])] : GENERATE_FACES)

/** A picture known by its box alone. */
function boxInk({ w, h }: Rect): ArtInk {
  return { l: 0, t: 0, r: w, b: h, top: new Float32Array(), bottom: new Float32Array(), n: w * h * 0.6, mx: w / 2, my: h / 2, inks: () => true }
}

/** The darkest, the middle and the lightest of a part of a picture, without its few extremes. */
function tonesOf({ data, width, height }: Pixels, engine: ArtInk): DensePictures['tones'] {
  const own = Math.min(width, height) / PAGE
  const ink = scaled({ l: engine.l, r: engine.r, t: engine.t, b: engine.b }, own)
  return ({ x, y, w, h }) => {
    const all: number[] = []
    for (let i = 0; i < 24; i += 1) {
      for (let j = 0; j < 24; j += 1) {
        const at = (from: number, size: number, share: number, most: number) => Math.min(most - 1, Math.max(0, Math.round(from + size * share)))
        const p = 4 * (at(ink.t, ink.b - ink.t, y + (h * (i + 0.5)) / 24, height) * width + at(ink.l, ink.r - ink.l, x + (w * (j + 0.5)) / 24, width))
        all.push(lightness(`#${[0, 1, 2].map((k) => data[p + k].toString(16).padStart(2, '0')).join('')}`))
      }
    }
    all.sort((a, b) => a - b)
    return [all[Math.floor(all.length * 0.09)], all[Math.floor(all.length / 2)], all[Math.floor(all.length * 0.91)]]
  }
}

const lacks = ({ text }: DensePoster['texts'][number]) => missingIn({ role: 'row', text: text.text, face: text.face, size: text.size, x: 0, y: 0 })

interface Dense {
  poster: DensePoster
  /** The page's Data Chart; without one, a poster with rows gets its own. */
  chart?: string
  rows: string
  picture?: string
  pieces: string[]
}

/**
 * A page with rows says a lot: its words stand in groups round them (dense.ts), and so does one that asks
 * for it. Every other picture on it is a small piece. Undefined where it is neither, has something else that stays, or no such poster holds.
 */
function denseLayout(source: AxisPage, page: ResolvedPage, layers: Layer[], words: Record<LayoutText, string>, replaced: Set<string>, picture?: string, art?: Art, pixels?: Pixels): Dense[] | { missing: string } | undefined {
  // What is left of a look is one that is locked.
  const locked = (id: string) => !!page.overrides[id]?.locked || page.layout?.made?.[id] === 'look'
  const shown = layers.filter(({ id }) => !replaced.has(id) && isFramedOrText(page, id))
  const graphics = shown.filter((layer) => layer.kind === 'graphic')
  const charts = source.elements.flatMap((element) => (isGraphic(element) && element.tool === CHART && shown.some(({ id }) => id === element.id) ? [element] : []))
  if (charts.length > 1 || (!charts.length && page.layout?.style !== 'dense') || shown.some((layer) => locked(layer.id) || layer.kind !== 'graphic')) return undefined
  const chart = charts.at(0)
  // The rows are not the picture.
  if (chart && picture === chart.id) [picture, art] = [undefined, undefined]
  const rows = chart ? (page.elements.flatMap((element) => (element.id === chart.id && element.kind === 'graphic' ? [element.config.texts.rows ?? ''] : []))[0] ?? '') : (page.layout?.rows ?? '')
  if (picture && !art) return undefined
  const small = graphics.filter(({ id }) => id !== chart?.id && id !== picture)
  const { width, height } = RATIO_SIZES[page.canvas]
  const { roles } = page.palette
  const ink = art?.ink
  // A whole photo is a scene, not a subject, and so is a picture with ink all over.
  const shows = page.elements.flatMap((element) => (element.id === picture && element.kind === 'graphic' ? [element.config.parameters] : []))[0]
  const scene = !!ink && page.layout?.look !== 'tiles' && (shows?.['mask.view'] === 'photo' || shows?.['print.area'] === 'whole' || ink.n > 0.97 * (ink.r - ink.l) * (ink.b - ink.t))
  const pieces = small.flatMap((layer) => (layer.kind === 'graphic' ? [boxInk(layer.picture.ink)] : []))
  const { posters } = densePosters(denseWords(words, rows), { width, height }, page.grid.margin, { ...roles, accent: roles.accent ?? roles.ink, secondary: roles.secondary ?? roles.ink }, { main: ink, scene, pieces, tones: scene && ink && pixels ? tonesOf(pixels, ink) : undefined }, MOST)
  const whole = posters.filter((poster) => !(poster.art?.front && page.layout?.look === 'tiles') && poster.pieces.length === pieces.length && !poster.texts.some((text) => lacks(text).length))
  // Every arrangement fails for a character that no face of it has: say which.
  const missing = [...new Set(posters.flatMap(({ texts }) => texts.flatMap(lacks)))]
  if (!whole.length && missing.length) return { missing: missing.join(' ') }
  return whole.length ? whole.slice(0, MOST).map((poster) => ({ poster, chart: chart?.id, rows, picture, pieces: small.map(({ id }) => id) })) : undefined
}

/** The page with a dense poster's frames: the pictures under the words, unless the main one lies over the title. */
function setDense(from: AxisPage, { poster, chart: own, rows, picture, pieces }: Dense, replaced: Set<string>, pick: number): AxisPage {
  const chart = own ?? freeId(from, 'rows')
  const source: AxisPage = own || !poster.chart ? from : { ...from, elements: [...from.elements, { id: chart, tool: CHART, inputs: { rows } }] }
  const overrides = { ...source.overrides }
  for (const id of replaced) delete overrides[id]
  const frames = new Map<string, Rect>([...(poster.chart ? [[chart, poster.chart.frame] as const] : []), ...(picture && poster.art ? [[picture, poster.art.ink] as const] : []), ...poster.pieces.map(({ index, ink }) => [pieces[index], ink] as const)])
  for (const id of frames.keys()) {
    const { opacity } = overrides[id] ?? {}
    delete overrides[id]
    if (opacity !== undefined) overrides[id] = { opacity }
  }
  const elements = source.elements.flatMap((element) => {
    if (replaced.has(element.id)) return []
    const frame = frames.get(element.id)
    if (!frame || !isGraphic(element)) return [element]
    const fit = element.id === picture && poster.art?.scene ? ('cover' as const) : undefined
    return [without({ ...element, frame, fit, ...(element.id === chart ? { parameters: { ...element.parameters, ...poster.chart?.parameters } } : {}) })]
  })
  const made: Record<string, MadePart> = {}
  const panels: ShapeElement[] = []
  for (const { rect: { x, y, w, h }, fill, opacity } of poster.panels) {
    const id = freeId({ ...source, elements: [...elements, ...panels] }, 'panel')
    made[id] = 'shape'
    panels.push({ id, shape: [{ d: `M${Math.round(x)} ${Math.round(y)}h${Math.round(w)}v${Math.round(h)}h${-Math.round(w)}z`, fill }] })
    if (opacity !== undefined) overrides[id] = { opacity }
  }
  const texts: TextElement[] = []
  for (const { part, text, frame, align } of poster.texts) {
    const id = freeId({ ...source, elements: [...elements, ...panels, ...texts] }, part)
    made[id] = part
    const was = Object.entries(source.layout?.made ?? {}).findLast(([, one]) => one === part)?.[0]
    const finish = source.elements.find((item) => item.id === was)?.finish
    texts.push(without({ id, text: text.text, face: text.face, size: text.size, leading: text.leading, color: text.color === 'ink' ? undefined : text.color, vertical: text.vertical || undefined, align: align === 'start' ? undefined : align, frame, finish }) as TextElement)
  }
  const is = (id?: string) => elements.filter((element) => element.id === id)
  if (poster.chart) made[chart] = 'rows'
  const placed = new Set([chart, picture, ...pieces])
  // What the arrangement has no place for keeps its side of the picture: a sticker on a photo stays on it.
  const at = elements.findIndex(({ id }) => (picture ? id === picture : placed.has(id)))
  const rest = (over: boolean) => elements.filter(({ id }, i) => !placed.has(id) && i > at === over)
  const main = is(picture)
  const front = !!poster.art?.front
  return without({
    ...source,
    elements: [...rest(false), ...(poster.art?.scene ? main : []), ...panels, ...(front || poster.art?.scene ? [] : main), ...is(chart), ...texts, ...(front ? main : []), ...pieces.flatMap((id) => is(id)), ...rest(true)],
    overrides: Object.keys(overrides).length ? overrides : undefined,
    layout: without({ ...source.layout, rows: own || !poster.chart ? source.layout?.rows : undefined, pick, made }),
  })
}

/** The new elements move as those they replace: one more line of the title than before enters as the title's last did. */
function keepMoves(source: AxisPage, next: AxisPage): AxisPage {
  const moving = new Set(source.timeline?.tracks.map(({ target }) => elementOf(target)))
  if (!moving.size) return next
  const before = Object.entries(source.layout?.made ?? {}).filter(([id]) => moving.has(id))
  // A new look has the id of the one before: what moved a parameter of another tool goes.
  const toolOf = (from: AxisPage, id: string) => from.elements.flatMap((element) => (element.id === id && isGraphic(element) ? [element.tool] : []))[0]
  const other = new Set(Object.entries(next.layout?.made ?? {}).flatMap(([id, part]) => (part === 'look' && toolOf(source, id) !== toolOf(next, id) ? [id] : [])))
  let page = other.size && next.timeline ? { ...next, timeline: { ...next.timeline, tracks: next.timeline.tracks.filter(({ target }) => !other.has(elementOf(target) ?? '')) } } : next
  for (const [id, part] of Object.entries(next.layout?.made ?? {})) {
    const like = moving.has(id) || part === 'look' ? undefined : before.findLast(([, was]) => was === part)
    if (like) page = copyTracks(page, like[0], id)
  }
  return dropLostTracks(page)
}

/** What words keep clear of. A shape is their ground, so they may stand on it; a piece lies over the finished page, unless it is printed on it. */
const isFramedOrText = (page: ResolvedPage, id: string) => page.elements.some((element) => element.id === id && (element.kind === 'text' || (element.kind === 'graphic' && (!element.config.tool.piece || element.config.tool.piece.printed) && isFramed(page, id))))
const scaled = (box: Box, by: number): Box => ({ l: box.l * by, r: box.r * by, t: box.t * by, b: box.b * by })
