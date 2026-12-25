import type { Rect } from '../page/grid'
import { TEXT_DEFAULTS } from '../page/resolve'
import { setText } from '../page/text'
import type { Align, LayoutText, ResolvedText, TextColor } from '../page/types'
import { drawChart } from '../tools/data-chart/layouts'
import { isAmount, numberIn, readRows, readTimes } from '../tools/data-chart/rows'
import { VOICES, type Voice } from '../tools/data-chart/type'
import type { FaceName } from '../tools/layout/face'
import { phraseBreakAt } from '../tools/layout/phrases'
import { opticalSize, type ArtInk } from '../tools/layout/type/picture'
import { isCjk } from '../tools/layout/typeset'

/*
 * Posters that say a lot: a title, a picture, rows drawn as a structure, and every other word in a group of its
 * own. Each arrangement is a skeleton of the page; type is fitted to it by its ink, the picture by how large
 * its silhouette looks. An arrangement whose small type meets the picture, the rows or other type is none.
 */

export interface DenseWords {
  title: string
  subtitle: string
  /** Short facts: the first is the one that is set large. */
  facts: string[]
  /** A head and what it says, or only the latter. */
  notes: { head?: string; body: string }[]
  /** As a Data Chart is typed. */
  rows: string
}

export interface DenseText {
  part: LayoutText
  text: ResolvedText
  frame: Rect
  align: Align
}

export interface DensePoster {
  kind: DenseKind
  texts: DenseText[]
  chart: { frame: Rect; parameters: Record<string, string | number> }
  /** Where the picture's ink stands, and whether it lies over the title. A scene fills its frame and is cropped by it. */
  art?: { ink: Rect; front: boolean; scene?: boolean }
  /** Where the ink of the small pieces stands, by their place in the list; one without room has none. */
  pieces: { index: number; ink: Rect }[]
  /** How large the picture looks, as a share of the page; 1 without one. */
  looks: number
}

/** What comes with the words: one subject cut out, or a whole scene, and small things beside it. */
export interface DensePictures {
  main?: ArtInk
  scene?: boolean
  pieces?: ArtInk[]
}

export const DENSE_KINDS = ['masthead', 'spine', 'hanging', 'giant', 'corners', 'ledger'] as const
export type DenseKind = (typeof DENSE_KINDS)[number]

interface Size {
  width: number
  height: number
}

const GAP = 48
const NEAR = 20
const SMALL = 31
const LEAD = 42
const FAR = 100000
/** How much of a letter of the title the picture may cover, and how small it may get for it, a share of the size asked for. */
const HIDDEN = 0.4
const LEAST = 0.55
/** The smallest type rows may be set in, px of a page 1600 wide. */
const READABLE = 19
/** A picture that looks smaller than this share of the page is an afterthought. */
const SMALL_PICTURE = 0.24

const han = (text: string) => [...text].some(isCjk)
const faceOf = (pair: readonly [FaceName, FaceName], text: string) => pair[han(text) ? 1 : 0]
const BOLD = ['interTightBold', 'hanSans'] as const
const PLAIN = ['interTight', 'hanText'] as const
export const DENSE_FACES: FaceName[] = [...new Set<FaceName>([...BOLD, ...PLAIN, ...Object.values(VOICES).flatMap(({ main, small }) => [...main, ...small])])]

const right = (box: Rect) => box.x + box.w
const foot = (box: Rect) => box.y + box.h
const meets = (a: Rect, b: Rect, by = 0) => a.x < right(b) + by && b.x < right(a) + by && a.y < foot(b) + by && b.y < foot(a) + by

/** A title in `count` lines, broken where the longest is shortest: between words, or between characters where it has no words,
 * never inside a Latin word or a number, and by choice not inside a Chinese one. */
export function titleLines(title: string, count: number): string[] {
  const words = title.trim().split(/\s+/)
  const parts = words.length >= count ? words : (title.replace(/\s+/g, '').match(/[A-Za-zÀ-ɏ0-9.,:'’%+-]+|./gu) ?? [])
  const glue = words.length >= count ? ' ' : ''
  if (parts.length < count || (glue === '' && !han(title))) return words
  const long = (line: string[]) => [...line.join(glue)].reduce((sum, char) => sum + (isCjk(char) ? 1.8 : 1), 0)
  // How many of the breaks fall inside a phrase.
  const inside = (lines: string[][]) => {
    let at = 0
    return lines.slice(0, -1).filter((line) => !phraseBreakAt(parts.join(''), (at += [...line.join('')].length))).length
  }
  let best: { lines: string[][]; cost: number } | undefined
  const split = (from: number, left: number, lines: string[][]) => {
    if (left === 1) {
      const all = [...lines, parts.slice(from)]
      const cost = Math.max(...all.map(long)) - Math.min(...all.map(long)) / 100 + (glue ? 0 : inside(all) * 1.9)
      if (!best || cost < best.cost) best = { lines: all, cost }
      return
    }
    for (let to = from + 1; to <= parts.length - left + 1; to += 1) split(to, left - 1, [...lines, parts.slice(from, to)])
  }
  split(0, count, [])
  return best!.lines.map((line) => line.join(glue))
}

interface Spot {
  l?: number
  r?: number
  t?: number
  b?: number
}

class Page {
  readonly texts: DenseText[] = []
  private readonly boxes: { box: Rect; small: boolean }[] = []
  private crowded = false
  private hidden = false
  chart?: DensePoster['chart']
  art?: DensePoster['art']
  readonly voice: Voice
  readonly words: DenseWords
  readonly pictures: DensePictures
  readonly size: Size

  constructor(voice: Voice, words: DenseWords, pictures: DensePictures, size: Size) {
    this.voice = voice
    this.words = words
    this.pictures = pictures
    this.size = size
  }

  /** How deep a part of the page is, before it is set. */
  measure(set: (page: Page) => number) {
    return set(new Page(this.voice, this.words, this.pictures, this.size))
  }

  /** Sets text with its ink at a spot, in lines no wider than `w`. */
  put(part: LayoutText, value: string, face: FaceName, size: number, spot: Spot, w = FAR, more: Partial<ResolvedText> = {}): Rect {
    // A part that is not written takes no room.
    if (!value) return { x: spot.l ?? spot.r ?? 0, y: spot.t ?? spot.b ?? 0, w: 0, h: 0 }
    const align: Align = spot.r !== undefined && spot.l === undefined ? 'end' : 'start'
    const text: ResolvedText = { ...TEXT_DEFAULTS, text: value, face, size: Math.round(size * 10) / 10, leading: 1.05, ...more }
    const measure = Math.ceil(w === FAR ? this.long(value, face, size, more) + size * 0.2 : w)
    const flat = text.vertical ? { x: 0, y: 0, w: 1, h: measure } : { x: 0, y: 0, w: measure, h: 1 }
    const set = setText(text, flat, align, 'start')
    // A word longer than its lines may be.
    if (set.over[text.vertical ? 'h' : 'w'] > 1) this.crowded = true
    const deep = Math.ceil(set.over[text.vertical ? 'w' : 'h'] + 1)
    const frame = text.vertical ? { ...flat, w: deep } : { ...flat, h: deep }
    const { box } = text.vertical ? setText(text, frame, align, 'start') : set
    const x = Math.round(spot.l !== undefined ? spot.l - box.x : spot.r! - right(box))
    const y = Math.round(spot.t !== undefined ? spot.t - box.y : spot.b! - foot(box))
    this.texts.push({ part, text, frame: { ...frame, x, y }, align })
    const ink = { x: x + box.x, y: y + box.y, w: box.w, h: box.h }
    this.boxes.push({ box: ink, small: part !== 'title' })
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

  /** The title in lines of one size, as wide as the longest lets them be. */
  title(lines: string[], spot: Spot, w: number, h: number, color: TextColor = 'ink', gap = 0.1): Rect {
    const set = lines.map((line) => ({ line: this.voice === 'narrow' && !han(line) ? line.toUpperCase() : line }))
    const face = faceOf(VOICES[this.voice].main, this.words.title)
    const boxes = set.map(({ line }) => this.ink(line, face))
    const tall = Math.max(...boxes.map((box) => box.h)) / 1000
    const size = Math.min(...boxes.map((box) => (1000 * w) / box.w), h / (tall * (lines.length + gap * (lines.length - 1))))
    const step = size * tall * (1 + gap)
    const whole = size * tall * (lines.length + gap * (lines.length - 1))
    const top = spot.t ?? spot.b! - whole
    const rects = set.map(({ line }, i) => this.put('title', line, face, size, { l: spot.l, r: spot.r, ...(spot.b !== undefined ? { b: top + i * step + size * tall } : { t: top + i * step }) }, FAR, { color }))
    const x = Math.min(...rects.map((box) => box.x))
    const y = Math.min(...rects.map((box) => box.y))
    return { x, y, w: Math.max(...rects.map(right)) - x, h: Math.max(...rects.map(foot)) - y }
  }

  /** One note, its head over it; where its ink ends. */
  note({ head, body }: DenseWords['notes'][number], l: number, t: number, w: number, size = SMALL) {
    let y = t
    if (head) y = foot(this.put('body', head, faceOf(BOLD, head), size * 1.12, { l, t: y }, w, { leading: 1.15 })) + NEAR
    return foot(this.put('body', body, faceOf(PLAIN, body), size, { l, t: y }, w, { leading: han(body) ? 1.5 : 1.3 }))
  }

  notes(l: number, t: number, w: number, notes = this.words.notes, size = SMALL) {
    return notes.reduce((y, note, i) => this.note(note, l, i ? y + GAP : y, w, size), t)
  }

  /** The notes side by side; where the longest ends. */
  columns(l: number, t: number, w: number, notes = this.words.notes, size = SMALL) {
    const each = (w - GAP * (notes.length - 1)) / Math.max(1, notes.length)
    return Math.max(t, ...notes.map((note, i) => this.note(note, l + i * (each + GAP), t, each, size)))
  }

  /** Facts across the page, the first at one side and the last at the other. */
  line(l: number, w: number, spot: Spot, facts: string[], size = SMALL) {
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
  stack(facts: string[], spot: Spot, size = SMALL, w = FAR) {
    if (!facts.some(Boolean)) return this.put('meta', '', PLAIN[0], size, spot)
    return this.put('meta', facts.filter(Boolean).join('\n'), faceOf(PLAIN, facts.join('')), size, spot, w === FAR ? Math.max(...facts.map((fact) => this.long(fact, faceOf(PLAIN, facts.join('')), size))) + size : w, { leading: 1.4 })
  }

  rows(frame: Rect, shape: 'wide' | 'tall' | 'columns', solid: boolean, more: Record<string, string | number> = {}) {
    this.chart = { frame, parameters: { ...chartOf(this.words.rows, shape), 'chart.fill': solid ? 'solid' : 'open', 'chart.face': this.voice, ...more } }
  }

  /** The picture as large as `looks` or as near under it as leaves the title readable, inside a region, on one of its sides. */
  place(region: Rect, looks: number, at: { x: number; y: number }, front = false): Rect | undefined {
    const ink = this.pictures.main
    if (!ink) return undefined
    if (this.pictures.scene) {
      // A scene is a window: it runs off the paper where its region comes near the edge, and keeps clear of the title.
      const edge = 80
      const over = Math.max(region.y, ...this.boxes.filter(({ small, box }) => !small && meets(box, region)).map(({ box }) => foot(box) + GAP))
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

  /** The small pieces, each where the page has the most room left. */
  scatter(margin: number): DensePoster['pieces'] {
    const { width: W, height: H } = this.size
    const out: DensePoster['pieces'] = []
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

  /** What is wrong with the page, or undefined. */
  fault({ width, height }: Size): string | undefined {
    if (this.hidden) return 'the picture hides the title'
    if (this.crowded) return 'two groups are too close, or a word is too long'
    for (const [i, { box, small }] of this.boxes.entries()) {
      const { text } = this.texts[i].text
      if (box.x < 24 || box.y < 24 || right(box) > width - 24 || foot(box) > height - 24) return `off the page: ${text}`
      if ((small || this.art?.scene) && this.onArt(box, 16)) return `on the picture: ${text}`
      if (this.chart && meets(box, this.chart.frame, 12)) return `on the rows: ${text}`
      const other = this.boxes.findIndex((one, k) => k > i && meets(box, one.box, small && one.small ? 8 : 12))
      if (other >= 0 && !(!small && !this.boxes[other].small)) return `on each other: ${text} / ${this.texts[other].text.text}`
    }
    if (this.chart) {
      const { frame, parameters } = this.chart
      const colors = { ground: '#ffffff', ink: '#000000', accent: '#000000', secondary: '#000000' }
      const { smallest, over } = drawChart(parameters['chart.kind'] as never, readRows(this.words.rows), Math.max(1, frame.w), Math.max(1, frame.h), { voice: this.voice, down: parameters['chart.run'] === 'down', solid: false, line: 3, grow: 1, colors })
      if (frame.h < height * 0.12 || smallest < READABLE || over > 1) return 'the rows are too small'
    }
    if (this.chart && this.onArt(this.chart.frame, -8)) return 'the rows are on the picture'
    return undefined
  }
}

/** The words of a page's layout as a dense poster takes them: a short first line of a paragraph is its head. */
export function denseWords(words: Record<LayoutText, string>, rows: string): DenseWords {
  const notes = words.body.split(/\n\s*\n/).flatMap((paragraph) => {
    const [head, ...rest] = paragraph.trim().split('\n')
    if (!head) return []
    const short = head.length <= (han(head) ? 12 : 30)
    return [short && rest.length ? { head, body: rest.join('\n') } : { body: [head, ...rest].join('\n') }]
  })
  return { title: words.title, subtitle: words.subtitle, facts: words.meta.split(/\s*[·•|\n\u3000]\s*/).filter(Boolean), notes, rows }
}

/** What the rows are best drawn as in a frame of a shape. */
export function chartOf(rows: string, shape: 'wide' | 'tall' | 'columns'): Record<string, string> {
  const read = readRows(rows).rows
  const times = readTimes(read.map(({ cells }) => cells[0]))
  const run = shape === 'wide' ? 'across' : 'down'
  if (times && times.kind !== 'number' && times.spans.filter(Boolean).length > read.length / 2) return { 'chart.kind': 'timeline', 'chart.run': shape === 'tall' ? 'down' : 'across' }
  if (read.every(({ cells }) => !isAmount(cells[0]) && cells[1] !== undefined && numberIn(cells[1]) !== undefined)) return { 'chart.kind': 'bars', 'chart.run': shape === 'tall' ? 'across' : 'down' }
  return shape === 'columns' ? { 'chart.kind': 'lanes', 'chart.run': run } : { 'chart.kind': 'table', 'chart.run': 'across' }
}

/** `tight` counts up from 0 until the words have room: smaller notes, then lower rows. */
type Skeleton = (page: Page, size: Size, m: number, tight: number) => void
const TIGHTEST = 3
/** The size of the notes: no note is left out, they get smaller. */
const noteSize = (tight: number) => SMALL * (tight % 2 ? 0.84 : 0.95)

const SKELETONS: Record<DenseKind, Skeleton> = {
  /** The title across the head, the picture hanging into it, words beside, rows across the foot. */
  masthead(page, { width: W, height: H }, m, tight) {
    const { words } = page
    const wide = W - 2 * m
    const title = page.title(titleLines(words.title, page.wide() ? 1 : 2), { l: m, t: m }, wide, H * 0.33)
    const [first = '', ...rest] = words.facts
    const below = foot(title) + GAP
    const half = wide * 0.44
    const sub = page.put('subtitle', words.subtitle, faceOf(VOICES[page.voice].main, words.subtitle), Math.min(84, page.fit(words.subtitle, faceOf(VOICES[page.voice].main, words.subtitle), half)), { l: m, t: below })
    const top = H * (tight > 1 || page.wide() ? 0.7 : 0.64)
    // The picture's head is its face: it may stand over the title's foot, the title never over it.
    const from = foot(title) - title.h * 0.12
    if (page.wide()) {
      const end = page.columns(m, foot(sub) + GAP * 0.8, wide, words.notes, noteSize(tight))
      page.place({ x: 0, y: end + GAP, w: W, h: top - GAP * 1.5 - end }, Math.sqrt(W * H) * 0.62, { x: 0.5, y: 0.5 }, true)
    } else {
      page.notes(m, foot(sub) + GAP, half, words.notes, noteSize(tight))
      page.place({ x: m + half + GAP, y: from, w: W - m * 0.4 - (m + half + GAP), h: top - GAP - from }, Math.sqrt(W * H) * 0.46, { x: 0.6, y: 1 }, true)
    }
    page.rows({ x: m, y: top, w: wide, h: H - m - GAP - SMALL - top }, 'wide', false)
    page.line(m, wide, { b: H - m }, [first, ...rest])
  },
  /** The title down the left side, everything else in the column beside it. */
  spine(page, { width: W, height: H }, m, tight) {
    const { words } = page
    const face = faceOf(VOICES[page.voice].main, words.title)
    const said = page.voice === 'narrow' ? words.title.toUpperCase() : words.title
    const size = page.fit(said, face, W * 0.27, H - 2 * m, { vertical: true })
    const title = page.put('title', said, face, size, { l: m, t: m }, FAR, { vertical: true, color: 'accent' })
    const l = right(title) + GAP * 1.25
    const w = W - m - l
    const [first = '', ...rest] = words.facts
    const info = page.stack(rest, { r: W - m, t: m })
    const big = page.put('meta', first, faceOf(VOICES[page.voice].main, first), Math.min(150, page.fit(first, faceOf(VOICES[page.voice].main, first), Math.min(w * 0.62, w - info.w - GAP * 1.5))), { l, t: m })
    const sub = page.put('subtitle', words.subtitle, faceOf(BOLD, words.subtitle), LEAD * 1.2, { l, t: foot(big) + NEAR * 1.6 }, Math.min(w * 0.6, w - info.w - GAP), { leading: 1.15 })
    const low = H * 0.6
    page.place({ x: l, y: foot(sub) + GAP * 0.5, w: W - l + m * 0.3, h: low - GAP * 1.5 - foot(sub) }, Math.sqrt(W * H) * 0.42, { x: 0.75, y: 0.8 })
    const end = page.columns(l, low, w, words.notes, noteSize(tight))
    page.rows({ x: l, y: end + GAP, w, h: H - m - end - GAP }, 'tall', false)
  },
  /** The rows hang from the paper's top edge over its whole width, the title stands under them. */
  hanging(page, { width: W, height: H }, m, tight) {
    const { words } = page
    const wide = W - 2 * m
    const deep = H * (tight > 1 ? 0.36 : 0.43)
    // Lanes are flat colour and may run off the paper; bars and hours have words at their ends.
    const bleeds = chartOf(words.rows, 'columns')['chart.kind'] === 'lanes' && !readRows(words.rows).head
    page.rows(bleeds ? { x: 0, y: 0, w: W, h: deep } : { x: m, y: m, w: wide, h: deep - m }, 'columns', true, { 'chart.line': 0 })
    const lines = titleLines(words.title, 2)
    const [first = '', ...rest] = words.facts
    const title = page.title(lines, { l: m, t: deep + GAP }, wide, H * 0.26, 'accent')
    const t = foot(title) + GAP
    const half = wide * 0.5
    const sub = page.put('subtitle', words.subtitle, faceOf(BOLD, words.subtitle), LEAD * 1.25, { l: m, t }, half, { leading: 1.15 })
    const end = page.columns(m, foot(sub) + GAP * 0.8, half + GAP, words.notes, noteSize(tight))
    page.apart(end, page.stack([first, ...rest], { l: m, b: H - m }))
    page.place({ x: m + half + GAP * 1.5, y: title.y + title.h * 0.45, w: W - (m + half + GAP * 1.5) - m * 0.4, h: H - m * 0.6 - title.y - title.h * 0.45 }, Math.sqrt(W * H) * 0.4, { x: 1, y: 1 }, true)
  },
  /** The picture larger than the page has room for, the words in one narrow column on its empty side. */
  giant(page, { width: W, height: H }, m, tight) {
    const { words } = page
    const wide = W - 2 * m
    const w = wide * 0.4
    const count = Math.min(3, Math.max(2, words.title.trim().split(/\s+/).length))
    const title = page.title(titleLines(words.title, count), { l: m, t: m }, wide * 0.86, H * 0.36, 'accent', 0.08)
    const [first = '', ...rest] = words.facts
    page.place({ x: m + w + GAP, y: H * 0.2, w: W * (page.squat() ? 0.72 : 0.9), h: H * 0.78 }, Math.sqrt(W * H) * 0.72, { x: 0, y: 1 }, true)
    const sub = page.put('subtitle', words.subtitle, faceOf(BOLD, words.subtitle), LEAD * 1.15, { l: m, t: foot(title) + GAP }, w, { leading: 1.15 })
    const end = page.notes(m, foot(sub) + GAP * 0.8, w, words.notes, noteSize(tight))
    const info = page.stack([first, ...rest], { l: m, b: H - m })
    page.rows({ x: m, y: end + GAP, w, h: info.y - GAP - end - GAP }, 'tall', false)
  },
  /** The title in two corners, the picture between them, words and rows on its two sides. */
  corners(page, { width: W, height: H }, m, tight) {
    const { words } = page
    const wide = W - 2 * m
    const lines = titleLines(words.title, 2)
    const face = faceOf(VOICES[page.voice].main, words.title)
    const cased = lines.map((line) => (page.voice === 'narrow' ? line.toUpperCase() : line))
    const size = Math.min(...cased.map((line) => page.fit(line, face, wide * 0.74, H * 0.17)))
    const head = page.put('title', cased[0], face, size, { l: m, t: m })
    const end = cased[1] ? page.put('title', cased[1], face, size, { r: W - m, b: H - m }) : head
    const [first = '', ...rest] = words.facts
    page.stack(rest, { r: W - m, t: m })
    const t = foot(head) + GAP
    const b = end === head ? H - m : end.y - GAP
    const side = wide * 0.3
    const sub = page.put('subtitle', words.subtitle, faceOf(BOLD, words.subtitle), LEAD * 1.25, { l: m, t }, side, { leading: 1.12 })
    page.notes(m, foot(sub) + GAP, side, words.notes, noteSize(tight))
    const date = first.split(/\s+/)
    page.put('meta', date.join('\n'), faceOf(VOICES[page.voice].main, first), 88, { l: m, b: H - m }, wide * 0.24, { leading: 1.02 })
    const rows = { x: W - m - wide * 0.37, y: t, w: wide * 0.37, h: b - t }
    page.rows(rows, 'tall', true)
    page.place({ x: m + side + GAP * 0.5, y: t, w: rows.x - GAP - m - side, h: b - t }, Math.sqrt(W * H) * 0.4, { x: 0.5, y: 0.6 })
  },
  /** The rows are the poster: a line of title, the rows across, and a foot of picture, date and words. */
  ledger(page, { width: W, height: H }, m, tight) {
    const { words } = page
    const wide = W - 2 * m
    const [first = '', ...rest] = words.facts
    const top = page.line(m, wide, { t: m }, rest)
    const title = page.title([words.title], { l: m, t: foot(top[0]) + GAP * 0.8 }, wide, H * 0.24, 'accent')
    const from = foot(title) + GAP
    const face = faceOf(VOICES[page.voice].main, first)
    const w = wide * 0.5
    /** The words under the rows; where they end. */
    const under = (on: Page, t: number) => {
      const big = on.put('meta', first, face, on.fit(first, face, w, 210), { l: m, t })
      const sub = on.put('subtitle', words.subtitle, faceOf(BOLD, words.subtitle), LEAD * 1.25, { l: m, t: foot(big) + GAP * 0.7 }, w, { leading: 1.15 })
      return on.columns(m, foot(sub) + GAP * 0.7, w, words.notes, noteSize(tight))
    }
    // The words stand on the foot margin and the rows take all the height between.
    const t = H - m - page.measure((on) => under(on, 0))
    page.rows({ x: m, y: from, w: wide, h: t - GAP - from }, 'wide', true)
    under(page, t)
    page.place({ x: m + w + GAP, y: t, w: W - m * 0.3 - (m + w + GAP), h: H - m * 0.5 - t }, Math.sqrt(W * H) * 0.42, { x: 0.7, y: 1 })
  },
}

/** Every dense arrangement of the words that holds, and why the others do not. */
export function densePosters(words: DenseWords, size: Size, margin: number, voices: Voice[], pictures: DensePictures = {}): { posters: DensePoster[]; faults: string[] } {
  const faults: string[] = []
  // Notes that would fill a quarter of the paper leave no room for the rest, and trying takes long.
  const said = [...words.notes.map((note) => note.body).join('')].reduce((sum, char) => sum + (isCjk(char) ? 1 : 0.5), 0)
  if (said * (SMALL * 0.84) ** 2 * 1.5 > size.width * size.height * 0.25) return { posters: [], faults: ['the body is too long'] }
  // One kind after another, each in the next voice, so that the first few differ in both.
  const turns = Array.from({ length: DENSE_KINDS.length * voices.length }, (_, i) => ({ kind: DENSE_KINDS[i % DENSE_KINDS.length], voice: voices[(Math.floor(i / DENSE_KINDS.length) + i) % voices.length] }))
  const seen = new Set<string>()
  const posters = turns.flatMap(({ kind, voice }): DensePoster[] => {
    if (seen.has(`${kind}/${voice}`)) return []
    seen.add(`${kind}/${voice}`)
    let fault: string | undefined
    for (let tight = 0; tight <= TIGHTEST; tight += 1) {
      const page = new Page(voice, words, pictures, size)
      SKELETONS[kind](page, size, margin, tight)
      fault = page.fault(size)
      if (!fault && page.chart) return [{ kind, texts: page.texts, chart: page.chart, art: page.art, pieces: page.scatter(margin), looks: page.looks() }]
    }
    faults.push(`${kind}/${voice}: ${fault}`)
    return []
  })
  // Those that had little room for the picture come last.
  const small = (looks: number) => Number(looks < SMALL_PICTURE)
  return { posters: [...posters].sort((a, b) => small(a.looks) - small(b.looks)), faults }
}
