import type { Rect } from '../page/grid'
import { TEXT_DEFAULTS } from '../page/resolve'
import { setText } from '../page/text'
import type { Align, LayoutText, ResolvedText, TextColor } from '../page/types'
import { drawChart, HALF, type Kind } from '../tools/data-chart/layouts'
import { readRows } from '../tools/data-chart/rows'
import { VOICES, type Voice } from '../tools/data-chart/type'
import type { FaceName } from '../tools/layout/face'
import { contrastRatio } from '../tools/layout/layer'
import { opticalSize, type ArtInk } from '../tools/layout/type/picture'
import { han, kindsOf, titleLines, type DenseWords } from './denseWords'

/*
 * The page a dense poster (dense.ts) is set on: it puts type by its ink, a picture by how large its silhouette looks
 * and the rows as large as they go, and knows what stands on what, so that it can choose colours and name faults.
 */

export interface DenseText {
  part: LayoutText
  text: ResolvedText
  frame: Rect
  align: Align
}

/** A flat area under the type, or a wash over a scene that lets type be read on it. */
export interface DensePanel {
  rect: Rect
  fill: TextColor
  opacity?: number
}

/** What comes with the words: one subject cut out, or a whole scene, and small things beside it. */
export interface DensePictures {
  main?: ArtInk
  scene?: boolean
  pieces?: ArtInk[]
  /** The darkest, the middle and the lightest of a part of the picture, shares of its ink's box, as relative luminance. */
  tones?: (part: Rect) => Tones
}

export type Tones = [number, number, number]

export interface DenseArt {
  /** Where the picture's ink stands. A scene fills it and is cropped by it. */
  ink: Rect
  /** Whether it lies over the title. */
  front: boolean
  scene?: boolean
}

export interface DenseChart {
  frame: Rect
  parameters: Record<string, string | number>
  /** Where its rows leave their middle to the picture that stands on them, from and to. */
  clear?: [number, number]
}

export interface Size {
  width: number
  height: number
}

/** A manner of speaking: the faces of the title, of the second title that answers it, and of the rows, Latin and Chinese. */
export interface Manner {
  id: string
  title: readonly [FaceName, FaceName]
  second: readonly [FaceName, FaceName]
  rows: Voice
}

/** Pairs that differ in more than their weight. */
export const MANNERS: Manner[] = [
  { id: 'light', title: ['interTight', 'hanText'], second: ['instrumentSans', 'hanText'], rows: 'sans' },
  { id: 'sans', title: VOICES.sans.main, second: ['newsreader', 'hanSong'], rows: 'sans' },
  { id: 'serif', title: VOICES.serif.main, second: ['interTight', 'hanText'], rows: 'serif' },
  { id: 'narrow', title: VOICES.narrow.main, second: ['specialElite', 'hanDin'], rows: 'narrow' },
  { id: 'wide', title: VOICES.wide.main, second: ['newsreader', 'hanWide'], rows: 'wide' },
]

export const GAP = 48
const NEAR = 20
const FAR = 100000
export const NOTES = [40, 35, 31, 27]
/** Words alone fill the page: the notes are set so much larger than the facts. */
const ALONE = [1.6, 1.6, 1.62, 1.7]
/** The fewest letters a line of a note holds, a share of its size. */
const MEASURE = 9
const LARGER = [60, 50, 42, 34]
/** How much of a letter of the title the picture may cover, and how small it may get for it, a share of the size asked for. */
const HIDDEN = 0.4
const LEAST = 0.55
/** The smallest type rows may be set in, px of a page 1600 wide. */
const READABLE = 23
/** Rows this large are read from a step away: the first kind that has them is taken. */
const CLEAR = 36
/** The rows are never much smaller than the notes, a share of their size: else the notes give way. */
const ROWS = 0.74
/** Type under this size, px, is small: it needs its ground clear, and more contrast. */
const LARGE = 90
/** The least contrast of small and of large type on a scene, and the most of it a wash may hide. */
const CONTRAST = { small: 3.4, large: 2.6 }
/** An accent may stand out by its hue: on a scene it needs less. */
const HUE = 2
const WASH = { light: 0.6, dark: 0.82 }

/** What the rows are measured in: their size has nothing to do with it. */
const PRINT = { ground: '#ffffff', ink: '#000000', accent: '#000000', secondary: '#000000' }

export const faceOf = (pair: readonly [FaceName, FaceName], text: string) => pair[han(text) ? 1 : 0]
const BOLD = ['interTightBold', 'hanSans'] as const
const PLAIN = ['interTight', 'hanText'] as const
export const DENSE_FACES: FaceName[] = [...new Set<FaceName>([...BOLD, ...PLAIN, ...MANNERS.flatMap(({ title, second, rows }) => [...title, ...second, ...VOICES[rows].main, ...VOICES[rows].small])])]

export const right = (box: Rect) => box.x + box.w
export const foot = (box: Rect) => box.y + box.h
const meets = (a: Rect, b: Rect, by = 0) => a.x < right(b) + by && b.x < right(a) + by && a.y < foot(b) + by && b.y < foot(a) + by
const around = (boxes: Rect[]): Rect => {
  const x = Math.min(...boxes.map((box) => box.x))
  const y = Math.min(...boxes.map((box) => box.y))
  return { x, y, w: Math.max(...boxes.map(right)) - x, h: Math.max(...boxes.map(foot)) - y }
}
const linear = (value: number) => (value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4)
/** How light a colour is, 0 to 1, as contrast is measured. */
export const lightness = (color: string) => [0.2126, 0.7152, 0.0722].reduce((sum, share, i) => sum + share * linear(parseInt(color.slice(1 + i * 2, 3 + i * 2), 16) / 255), 0)
const between = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)

/** Where the ink of a small piece stands, by its place in the list. */
interface Piece {
  index: number
  ink: Rect
}

interface Spot {
  l?: number
  r?: number
  /** The middle. */
  c?: number
  t?: number
  b?: number
}

/** What type stands on: the paper, the scene, or a panel. */
type Ground = 'paper' | 'scene' | TextColor
/** `loud` type takes the brightest colour that reads there. */
type Tone = 'plain' | 'loud'

interface Box {
  box: Rect
  part: LayoutText
  small: boolean
  ground: Ground
  tone: Tone
}

export type Roles = Record<TextColor, string>

export class Page {
  readonly texts: DenseText[] = []
  readonly panels: DensePanel[] = []
  private readonly boxes: Box[] = []
  private crowded = false
  private hidden = false
  private unread = false
  /** The smallest type of the rows, px. */
  rowType = Infinity
  chart?: DenseChart
  private chartOn: Ground = 'paper'
  art?: DenseArt
  private placed?: Piece[]
  /** What the next type stands on. */
  ground: Ground = 'paper'
  readonly manner: Manner
  readonly words: DenseWords
  readonly pictures: DensePictures
  readonly size: Size
  readonly roles: Roles
  /** Counts up from 0 until the words have room. */
  readonly tight: number

  constructor(manner: Manner, words: DenseWords, pictures: DensePictures, size: Size, roles: Roles, tight: number) {
    this.tight = tight
    this.manner = manner
    this.words = words
    this.pictures = pictures
    this.size = size
    this.roles = roles
  }

  /** The sizes of the notes, the largest first: none is left out, they get smaller. Without rows there is more room. */
  get notesIn() {
    return this.words.rows.trim() ? NOTES : LARGER
  }

  /** Whether the words are all there is: no picture and no rows. */
  get alone() {
    const { main, pieces } = this.pictures
    return !main && !pieces?.length && !this.words.rows.trim()
  }

  /** The height rows get: none where there are none. */
  deep(h: number) {
    return this.words.rows.trim() ? h : 0
  }

  /** How deep a part of the page is, before it is set. */
  measure(set: (page: Page) => number) {
    return set(new Page(this.manner, this.words, this.pictures, this.size, this.roles, this.tight))
  }

  /** Sets text with its ink at a spot, in lines no wider than `w`. */
  put(part: LayoutText, value: string, face: FaceName, size: number, spot: Spot, w = FAR, more: Partial<ResolvedText> = {}, tone: Tone = 'plain'): Rect {
    // Type this small had no room left.
    if (value && !(size >= 8)) this.crowded = true
    // A part that is not written takes no room.
    if (!value || !(size >= 8)) return { x: spot.l ?? spot.r ?? spot.c ?? 0, y: spot.t ?? spot.b ?? 0, w: 0, h: 0 }
    const align: Align = spot.c !== undefined ? 'center' : spot.r !== undefined && spot.l === undefined ? 'end' : 'start'
    const text: ResolvedText = { ...TEXT_DEFAULTS, text: value, face, size: Math.round(size * 10) / 10, leading: 1.05, ...more }
    const measure = Math.ceil(w === FAR ? this.long(value, face, size, more) + size * 0.2 : w)
    const flat = text.vertical ? { x: 0, y: 0, w: 1, h: measure } : { x: 0, y: 0, w: measure, h: 1 }
    const set = setText(text, flat, align, 'start')
    // A word longer than its lines may be.
    if (set.over[text.vertical ? 'h' : 'w'] > 1) this.crowded = true
    const deep = Math.ceil(set.over[text.vertical ? 'w' : 'h'] + 1)
    const frame = text.vertical ? { ...flat, w: deep } : { ...flat, h: deep }
    const { box } = text.vertical ? setText(text, frame, align, 'start') : set
    const x = Math.round(spot.l !== undefined ? spot.l - box.x : spot.r !== undefined ? spot.r - right(box) : spot.c! - box.x - box.w / 2)
    const y = Math.round(spot.t !== undefined ? spot.t - box.y : spot.b! - foot(box))
    this.texts.push({ part, text, frame: { ...frame, x, y }, align })
    const ink = { x: x + box.x, y: y + box.y, w: box.w, h: box.h }
    this.boxes.push({ box: ink, part, small: size < LARGE, ground: this.ground, tone })
    return ink
  }

  private ink(value: string, face: FaceName, more: Partial<ResolvedText> = {}) {
    if (!value) return { x: 0, y: 0, w: 0, h: 0 }
    const frame = more.vertical ? { x: 0, y: 0, w: 1, h: FAR } : { x: 0, y: 0, w: FAR, h: 1 }
    return setText({ ...TEXT_DEFAULTS, text: value, face, size: 1000, leading: 1, ...more }, frame, 'start', 'start').box
  }

  long(value: string, face: FaceName, size: number, more: Partial<ResolvedText> = {}) {
    const box = this.ink(value, face, more)
    return ((more.vertical ? box.h : box.w) * size) / 1000
  }

  /** The largest size a line has in a box. */
  fit(value: string, face: FaceName, w: number, h = FAR, more: Partial<ResolvedText> = {}) {
    const box = this.ink(value, face, more)
    return 1000 * Math.min(w / box.w, h / box.h)
  }

  /** Lines of one size in one face, as large as the longest lets them be. */
  lines(part: LayoutText, said: string[], pair: readonly [FaceName, FaceName], spot: Spot, w: number, h: number, tone: Tone = 'plain', gap = 0.1): Rect {
    const lines = said.filter(Boolean).map((line) => (pair[0] === 'bebas' && !han(line) ? line.toUpperCase() : line))
    if (!lines.length) return this.put(part, '', pair[0], 1, spot)
    const face = faceOf(pair, lines.join(''))
    const boxes = lines.map((line) => this.ink(line, face))
    // Every line hangs from the first one's top: letters that reach higher or lower than others keep their line.
    const rise = Math.min(...boxes.map((box) => box.y))
    const tall = (Math.max(...boxes.map(foot)) - rise) / 1000
    const size = Math.min(...boxes.map((box) => (1000 * w) / box.w), h / (tall * (lines.length + gap * (lines.length - 1))))
    const step = size * tall * (1 + gap)
    const top = spot.t ?? spot.b! - size * tall * (lines.length + gap * (lines.length - 1))
    return around(lines.map((line, i) => this.put(part, line, face, size, { l: spot.l, r: spot.r, c: spot.c, t: top + i * step + ((boxes[i].y - rise) * size) / 1000 }, FAR, {}, tone)))
  }

  /** Words in at most so many lines: as many as set them largest in a box. */
  broken(said: string, most: number, pair: readonly [FaceName, FaceName], w: number, h: number) {
    const tries = Array.from({ length: most }, (_, i) => titleLines(said, i + 1)).map((lines) => {
      const boxes = lines.map((line) => this.ink(line, faceOf(pair, said)))
      return { lines, size: Math.min(...boxes.map((box) => w / box.w), h / ((Math.max(...boxes.map(foot)) - Math.min(...boxes.map((box) => box.y))) * (1.1 * lines.length - 0.1))) }
    })
    return tries.reduce((best, one) => (one.size > best.size * 1.05 ? one : best)).lines
  }

  title(said: string | string[], spot: Spot, w: number, h: number, tone: Tone = 'plain', gap = 0.1) {
    const lines = typeof said === 'string' ? this.broken(said, 2, this.manner.title, w, h) : said
    return this.lines('title', lines, this.manner.title, spot, w, h, tone, gap)
  }

  /** The second title answers the first in another face. */
  second(spot: Spot, w: number, h: number, most: number, tone: Tone = 'plain', gap = 0.12) {
    const lines = this.words.subtitle ? this.broken(this.words.subtitle, most, this.manner.second, w, h) : []
    return this.lines('subtitle', lines, this.manner.second, spot, w, h, tone, gap)
  }

  /** How much larger than the facts the notes are. */
  private get voice() {
    return this.alone ? ALONE[this.tight] : 1
  }

  /** One note, its head over it; where its ink ends. */
  note({ head, body }: DenseWords['notes'][number], l: number, t: number, w: number, facts: number) {
    const size = facts * this.voice
    let y = t
    if (head) y = foot(this.put('body', head, faceOf(BOLD, head), size * 1.12, { l, t: y }, w, { leading: 1.15 })) + NEAR
    return foot(this.put('body', body, faceOf(PLAIN, body), size, { l, t: y }, w, { leading: han(body) ? 1.5 : 1.3 }))
  }

  notes(l: number, t: number, w: number, size: number, notes = this.words.notes) {
    return notes.reduce((y, note, i) => this.note(note, l, i ? y + GAP * this.voice : y, w, size), t)
  }

  /** The notes side by side; where the longest ends. */
  columns(l: number, t: number, w: number, size: number, notes = this.words.notes): number {
    // Alone they are large, and as many stand side by side as leave each a line worth reading.
    const most = this.alone ? Math.max(1, Math.floor((w + GAP) / (size * this.voice * MEASURE + GAP))) : notes.length
    if (notes.length > most) return this.columns(l, this.columns(l, t, w, size, notes.slice(0, most)) + GAP * this.voice, w, size, notes.slice(most))
    const each = (w - GAP * (notes.length - 1)) / Math.max(1, notes.length)
    return Math.max(t, ...notes.map((note, i) => this.note(note, l + i * (each + GAP), t, each, size)))
  }

  /** Facts across the page, the first at one side and the last at the other. */
  line(l: number, w: number, spot: Spot, facts: string[], size: number) {
    if (!facts.some(Boolean)) return [this.put('meta', '', PLAIN[0], size, { ...spot, l })]
    const wide = facts.map((fact) => this.long(fact, faceOf(BOLD, fact), size))
    const gap = (w - wide.reduce((sum, one) => sum + one, 0)) / Math.max(1, facts.length - 1)
    let x = l
    return facts.map((fact, i) => {
      const box = this.put('meta', fact, faceOf(BOLD, fact), size, { ...spot, l: x })
      // A comma or a bracket hangs lower: the facts share the first one's line, not their ink's foot.
      this.texts.at(-1)!.frame.y = this.texts.at(-1 - i)!.frame.y
      x += wide[i] + gap
      return box
    })
  }

  /** Facts one under another. */
  stack(facts: string[], spot: Spot, size: number, w = FAR) {
    if (!facts.some(Boolean)) return this.put('meta', '', PLAIN[0], size, spot)
    return this.put('meta', facts.filter(Boolean).join('\n'), faceOf(PLAIN, facts.join('')), size, spot, w === FAR ? Math.max(...facts.map((fact) => this.long(fact, faceOf(PLAIN, facts.join('')), size))) + size : w, { leading: 1.4 })
  }

  /** The rows in a frame, as the first of `kinds` that sets them in about the largest type there. */
  rows(frame: Rect, kinds: Kind[], solid: boolean, more: Record<string, string | number> = {}) {
    if (!this.words.rows.trim()) return
    const { w, h } = frame
    const can = kindsOf(this.words.rows)
    const rows = readRows(this.words.rows)
    const tried = kinds.flatMap((kind) => {
      if (kind !== 'lanes' && !can.includes(kind)) return []
      const down = kind === 'lanes' || kind === 'bars' ? w > h : kind === 'timeline' && h > w * 1.1
      const { smallest, over } = w > 0 && h > 0 ? drawChart(kind, rows, w, h, { voice: this.manner.rows, down, solid, line: 2, grow: 1, colors: PRINT }) : { smallest: 0, over: 0 }
      return [{ kind, down, size: over > 1 ? 0 : smallest }]
    })
    const most = Math.max(...tried.map(({ size }) => size))
    const best = tried.find(({ size }) => size >= Math.min(CLEAR, most)) ?? { kind: 'table' as const, down: false, size: 0 }
    if (h < this.size.height * 0.08 || best.size < Math.max(READABLE, this.notesIn[this.tight] * ROWS)) this.unread = true
    this.rowType = best.size
    this.chart = { frame, parameters: { 'chart.kind': best.kind, 'chart.run': best.down ? 'down' : 'across', 'chart.fill': solid ? 'solid' : 'open', 'chart.face': this.manner.rows, 'chart.line': 2, ...more } }
    this.chartOn = this.ground
  }

  /**
   * The rows in one half of a frame that reaches to the picture's side of the paper: their lines run on behind the
   * picture, which stands on them. Amounts are drawn as bars in the half itself, and so is a page without a cut-out.
   */
  through(frame: Rect, half: 'start' | 'end') {
    const w = Math.round(frame.w * HALF)
    if (!this.words.rows.trim()) return
    if (!this.pictures.main || this.pictures.scene || kindsOf(this.words.rows).includes('bars')) return this.rows({ ...frame, x: half === 'end' ? right(frame) - w : frame.x, w }, ['timeline', 'bars', 'table'], false)
    const { smallest, over, clear } = drawChart('table', readRows(this.words.rows), frame.w, frame.h, { voice: this.manner.rows, down: false, half, solid: false, line: 3, grow: 1, colors: PRINT })
    if (frame.h < this.size.height * 0.08 || !clear || over > 1 || smallest < Math.max(READABLE, this.notesIn[this.tight] * ROWS)) this.unread = true
    this.rowType = smallest
    this.chart = { frame, parameters: { 'chart.kind': 'table', 'chart.run': half, 'chart.fill': 'open', 'chart.face': this.manner.rows, 'chart.line': 3 }, clear: [frame.x + (clear?.[0] ?? 0), frame.x + (clear?.[1] ?? 0)] }
    this.chartOn = this.ground
  }

  /** The rows across the page with their middle left to the picture, which stands on their lines: where it may stand. */
  parted(frame: Rect) {
    if (!this.words.rows.trim() || !this.pictures.main) return undefined
    const { smallest, over, clear } = drawChart('table', readRows(this.words.rows), frame.w, frame.h, { voice: this.manner.rows, down: false, parted: true, solid: false, line: 3, grow: 1, colors: PRINT })
    if (!clear || over > 1 || smallest < Math.max(READABLE, this.notesIn[this.tight] * ROWS)) this.unread = true
    this.rowType = smallest
    const [from, to] = clear ?? [0, 0]
    this.chart = { frame, parameters: { 'chart.kind': 'table', 'chart.run': 'parted', 'chart.fill': 'open', 'chart.face': this.manner.rows, 'chart.line': 3 }, clear: [frame.x + from, frame.x + to] }
    this.chartOn = this.ground
    return this.chart.clear
  }

  /** The scene over a part of the paper, off its edges: type may stand on it. */
  cover(rect: Rect) {
    this.art = { ink: rect, front: false, scene: true }
  }

  panel(rect: Rect, fill: TextColor) {
    this.panels.push({ rect, fill })
  }

  /** The picture as large as `looks` or as near under it as leaves the title readable, inside a region, on one of its sides. */
  place(region: Rect, looks: number, at: { x: number; y: number }, front = false): Rect | undefined {
    const ink = this.pictures.main
    if (!ink) return undefined
    if (this.pictures.scene) {
      // A scene is a window: it runs off the paper where its region comes near the edge, and keeps clear of the title.
      const edge = 80
      const over = Math.max(region.y, ...this.boxes.filter(({ part, box }) => part === 'title' && meets(box, region)).map(({ box }) => foot(box) + GAP))
      const [l, t] = [region.x < edge ? 0 : region.x, over < edge ? 0 : over]
      const [r, b] = [right(region) > this.size.width - edge ? this.size.width : right(region), foot(region) > this.size.height - edge ? this.size.height : foot(region)]
      const box = { x: Math.round(l), y: Math.round(t), w: Math.round(r - l), h: Math.round(b - t) }
      this.art = { ink: box, front: false, scene: true }
      return box
    }
    const [w, h] = [ink.r - ink.l, ink.b - ink.t]
    const most = Math.min(looks / opticalSize(ink), region.w / w, region.h / h)
    for (let q = most; q > most * LEAST; q *= 0.97) {
      const box = { x: Math.round(region.x + (region.w - w * q) * at.x), y: Math.round(region.y + (region.h - h * q) * at.y), w: Math.round(w * q), h: Math.round(h * q) }
      this.art = { ink: box, front }
      if (this.readable()) return box
    }
    this.hidden = true
    return this.art?.ink
  }

  /** Whether the picture lies down, and wants the width of the paper. */
  wide() {
    const ink = this.pictures.main
    return !!ink && !this.pictures.scene && ink.r - ink.l > 1.6 * (ink.b - ink.t)
  }

  /** Whether it is wider than tall: run off the paper as far as a tall one, too little of it would be left. */
  squat() {
    const ink = this.pictures.main
    return !!ink && ink.r - ink.l > 1.15 * (ink.b - ink.t)
  }

  /** How large the picture looks, as a share of the page. */
  looks() {
    const { main: ink, scene } = this.pictures
    if (!ink || !this.art) return 1
    const { w, h } = this.art.ink
    return (scene ? Math.sqrt(w * h) : (opticalSize(ink) * w) / (ink.r - ink.l)) / Math.sqrt(this.size.width * this.size.height)
  }

  /** Whether the title reads though the picture stands on it: of every stretch as wide as a letter, most is seen. */
  private readable() {
    return this.boxes.every(({ box, small }) => {
      if (small || !this.art || !meets(box, this.art.ink)) return true
      const letter = Math.min(box.w, box.h * 0.5)
      const steps = Math.max(1, Math.round((box.w - letter) / (letter / 3)))
      return Array.from({ length: steps + 1 }, (_, i) => box.x + ((box.w - letter) * i) / steps).every((x) => {
        let hits = 0
        for (let c = 0; c < 6; c += 1) for (let r = 0; r < 10; r += 1) if (this.onArt({ x: x + (letter * c) / 6, y: box.y + (box.h * r) / 10, w: letter / 6, h: box.h / 10 }, 0)) hits += 1
        return hits / 60 <= HIDDEN
      })
    })
  }

  /** Whether the picture has ink in a box of the page. */
  private onArt(box: Rect, by: number) {
    const [ink, art] = [this.pictures.main, this.art]
    if (!ink || !art) return false
    if (art.scene) return meets(box, art.ink, by)
    const q = art.ink.w / (ink.r - ink.l)
    const x = (value: number) => (value - art.ink.x) / q + ink.l
    const y = (value: number) => (value - art.ink.y) / q + ink.t
    return ink.inks({ l: x(box.x - by), r: x(right(box) + by), t: y(box.y - by), b: y(foot(box) + by) })
  }

  /** The pictures over the columns of a strip of rows, one each, when there are as many: how much height they take. */
  steps(strip: Rect, most: number) {
    const { main, pieces = [] } = this.pictures
    const { rows } = readRows(this.words.rows)
    const all = pieces.length === rows.length ? pieces : undefined
    if (!all || main || this.chart?.parameters['chart.kind'] !== 'grid') return 0
    const each = strip.w / rows.length
    this.placed = all.map((ink, index) => {
      const q = Math.min((each * 0.84) / (ink.r - ink.l), most / (ink.b - ink.t))
      const [w, h] = [(ink.r - ink.l) * q, (ink.b - ink.t) * q]
      return { index, ink: { x: Math.round(strip.x + each * index + (each - w) / 2), y: Math.round(strip.y - NEAR - h), w: Math.round(w), h: Math.round(h) } }
    })
    return Math.max(...this.placed.map(({ ink }) => ink.h)) + NEAR
  }

  /** The small pieces, each where the page has the most room left. */
  scatter(margin: number): Piece[] {
    if (this.placed) return this.placed
    const { width: W, height: H } = this.size
    const out: Piece[] = []
    const base = Math.sqrt(W * H)
    for (const [index, ink] of (this.pictures.pieces ?? []).entries()) {
      const [w, h] = [ink.r - ink.l, ink.b - ink.t]
      const free = (box: Rect) => !this.boxes.some((one) => meets(box, one.box, GAP * 0.6)) && !(this.chart && meets(box, this.chart.frame, GAP * 0.6)) && !this.onArt(box, GAP * 0.4) && !out.some((one) => meets(box, one.ink, GAP * 1.5))
      let found: Rect | undefined
      for (let looks = base * 0.17; looks > base * 0.06 && !found; looks *= 0.92) {
        const q = looks / opticalSize(ink)
        const own = { w: Math.round(w * q), h: Math.round(h * q) }
        // Far from the pieces that stand already, so that they do not gather in one corner.
        let most = -1
        for (let y = margin; y + own.h <= H - margin; y += 32) {
          for (let x = margin; x + own.w <= W - margin; x += 32) {
            const box = { x, y, ...own }
            if (!free(box)) continue
            const far = Math.min(W, ...out.map((one) => Math.hypot(one.ink.x - x, one.ink.y - y)))
            if (far > most) [most, found] = [far, box]
          }
        }
      }
      if (found) out.push({ index, ink: found })
    }
    return out
  }

  /** Two groups one over the other keep a gap, or the page has no room. */
  apart(end: number, below: Rect) {
    if (below.y - end < GAP * 0.75) this.crowded = true
  }

  /** What reads on a ground: its plain colour, and a loud one where the palette has one. */
  private readsOn(ground: string): Record<Tone, TextColor> {
    const ratio = (color: TextColor) => contrastRatio(this.roles[color], ground) ?? 1
    const plain = ratio('ink') >= ratio('background') ? 'ink' : 'background'
    const loud = (['accent', 'secondary'] as const).find((color) => ratio(color) >= 3 && (contrastRatio(this.roles[color], this.roles[plain]) ?? 1) >= 1.25)
    return { plain, loud: loud ?? plain }
  }

  /** The colour that is a panel's, and not the type's: the accent, else the second colour, else the ink. */
  field(): TextColor {
    return (['accent', 'secondary'] as const).find((color) => (contrastRatio(this.roles[color], this.roles.background) ?? 1) >= 1.4 && (contrastRatio(this.roles[color], this.roles.ink) ?? 1) >= 1.4) ?? 'ink'
  }

  /** What a scene shows under a box. Large type holds together over a few light or dark spots, so they count half there. */
  private under(box: Rect, small = true): Tones {
    const { main: ink, tones } = this.pictures
    const { ink: at } = this.art!
    if (!ink || !tones) return [0, 0.5, 1]
    const [w, h] = [ink.r - ink.l, ink.b - ink.t]
    const q = Math.max(at.w / w, at.h / h)
    // It fills its frame about its middle.
    const [low, middle, high] = tones({ x: 0.5 + (box.x - at.x - at.w / 2) / (w * q), y: 0.5 + (box.y - at.y - at.h / 2) / (h * q), w: box.w / (w * q), h: box.h / (h * q) })
    return small ? [low, middle, high] : [(low + middle) / 2, middle, (high + middle) / 2]
  }

  /** Gives every text its colour; on a scene, the one that needs the least of a wash between the two. */
  private paint() {
    const on = this.boxes.map((box) => box.ground)
    const scene = this.boxes.filter(({ ground }) => ground === 'scene').map(({ box, small }) => ({ tones: this.under(box, small), least: small ? CONTRAST.small : CONTRAST.large }))
    if (this.chart && this.chartOn === 'scene') scene.push({ tones: this.under(this.chart.frame), least: CONTRAST.small })
    let reads = this.readsOn(this.roles.background)
    if (scene.length) {
      const ways = (['ink', 'background'] as const).map((color) => {
        const wash: TextColor = color === 'ink' ? 'background' : 'ink'
        const [type, over] = [lightness(this.roles[color]), lightness(this.roles[wash])]
        for (let opacity = 0; opacity <= (over > type ? WASH.light : WASH.dark); opacity += 0.06) {
          if (scene.every(({ tones, least }) => tones.every((tone) => between(type, tone + (over - tone) * opacity) >= least))) return { color, wash, opacity }
        }
        return { color, wash, opacity: 1 }
      })
      // A light wash makes a photo milky and a dark one only later in the day; light type is a photo's first choice.
      const cost = ({ wash, color, opacity }: (typeof ways)[number]) => (lightness(this.roles[wash]) > lightness(this.roles[color]) ? 0.4 + opacity * 2 : opacity)
      const best = cost(ways[1]) < cost(ways[0]) ? ways[1] : ways[0]
      if (best.opacity >= 1) this.unread = true
      if (best.opacity > 0) this.panels.unshift({ rect: this.art!.ink, fill: best.wash, opacity: Math.round(best.opacity * 100) / 100 })
      const large = this.boxes.filter(({ ground, small, tone }) => ground === 'scene' && !small && tone === 'loud').map(({ box }) => this.under(box, false))
      const over = lightness(this.roles[best.wash])
      const loud = (['accent', 'secondary'] as const).find((color) => large.every((tones) => tones.every((tone) => between(lightness(this.roles[color]), tone + (over - tone) * best.opacity) >= (color === 'accent' ? HUE : CONTRAST.large))) && (contrastRatio(this.roles[color], this.roles[best.color]) ?? 1) >= 1.25)
      reads = { plain: best.color, loud: loud ?? best.color }
    }
    const paper = this.readsOn(this.roles.background)
    const colours = (ground: Ground) => (ground === 'scene' ? reads : ground === 'paper' ? paper : this.readsOn(this.roles[ground]))
    this.texts.forEach(({ text }, i) => {
      text.color = colours(on[i])[this.boxes[i].tone]
    })
    // The row that stands out takes the accent, which on a panel or a photo may be what it stands on.
    if (this.chart?.parameters['chart.fill'] === 'open' && this.chartOn !== 'paper') this.chart.parameters['chart.fill'] = colours(this.chartOn).plain === 'background' ? 'reversed' : 'mono'
  }

  /** Gives the page its colours, and says what is wrong with it, or undefined. */
  finish(): string | undefined {
    const { width, height } = this.size
    if (this.hidden) return 'the picture hides the title'
    if (this.crowded) return 'two groups are too close, or a word is too long'
    if (this.unread) return 'the rows are too small'
    for (const [i, { box, small, part, ground }] of this.boxes.entries()) {
      const { text } = this.texts[i].text
      if (box.x < 24 || box.y < 24 || right(box) > width - 24 || foot(box) > height - 24) return `off the page: ${text}`
      if (ground !== 'scene' && (small || this.art?.scene) && this.onArt(box, 16)) return `on the picture: ${text}`
      if (this.chart && meets(box, this.chart.frame, 12)) return `on the rows: ${text}`
      const other = this.boxes.findIndex((one, k) => k > i && meets(box, one.box, small && one.small ? 8 : 12) && !(part === one.part && !small && !one.small))
      if (other >= 0) return `on each other: ${text} / ${this.texts[other].text.text}`
    }
    const { frame, clear } = this.chart ?? {}
    // On parted rows the picture stands on the lines, never on the type at their ends.
    if (frame && clear && [{ ...frame, w: clear[0] - frame.x }, { ...frame, x: clear[1], w: right(frame) - clear[1] }].some((side) => side.w > 0 && this.onArt(side, 12))) return 'the rows are on the picture'
    if (frame && !clear && this.chartOn !== 'scene' && this.onArt(frame, -8)) return 'the rows are on the picture'
    this.paint()
    return this.unread ? 'the scene is too restless for type' : undefined
  }
}
