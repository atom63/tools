import type { TextKit } from '../micrographics/text'
import { breakStrength } from './phrases'
import { staggerPieces } from './solver/geometry'
import type { Box, TextMeasure } from './solver/types'

/**
 * Poster structures (版式模板): layout trees for moves common in contemporary East Asian
 * poster design, as functions of the page, the text and the art's ink box. Each returns a plan: where
 * the art's ink goes (it may grow past the page and be cropped, or sit in front of the title), and every
 * run of type, placed by its ink box. Sizes follow the text: a title is as large as its slot allows.
 * Everything is in reference px (short side 1600); the layer scales the plan to the canvas.
 */

export interface PosterText {
  title: string
  subtitle: string
  body: string
  meta: string
}

export interface PosterInput {
  width: number
  height: number
  margin: number
  /** Body size, px. */
  body: number
  text: PosterText
  /** Measures and draws in reference px. */
  kit: TextKit
  measure: TextMeasure
}

interface RunBase {
  /** Ink box. */
  x: number
  y: number
  w: number
  h: number
  role: 'title' | 'subtitle' | 'body' | 'meta' | 'rule'
  accent?: boolean
}

/** One line; `turn` sets it a quarter turn clockwise, reading down. */
export interface LineRun extends RunBase {
  kind: 'line'
  text: string
  size: number
  bold?: boolean
  tracking?: number
  turn?: boolean
}

/** Characters stacked top to bottom, each centred in its square (竖排). */
export interface StackRun extends RunBase {
  kind: 'stack'
  chars: string[]
  size: number
  pitch: number
  bold?: boolean
}

/** Body lines set from (x, y) on a fixed leading. */
export interface BodyRun extends RunBase {
  kind: 'body'
  lines: string[]
  size: number
  lead: number
  bold?: boolean
}

export interface RuleRun extends RunBase {
  kind: 'rule'
}

export type Run = LineRun | StackRun | BodyRun | RuleRun

export interface PosterPlan {
  /** The art's ink box is fitted into `box` (contain), placed at the anchors (0 start, 1 end). */
  art: { box: Box; ax: number; ay: number }
  /** The art is drawn over the type (the title sits behind the object). */
  front: boolean
  runs: Run[]
}

/**
 * The structures a review of rendered samples kept:
 * type behind the object with a short title, and the cropped bleed on a portrait or square page.
 */
export const POSTER_STRUCTURES = ['stack', 'crop'] as const
export type PosterStructure = (typeof POSTER_STRUCTURES)[number]

const HAN = /[\u3400-\u9fff\uf900-\ufaff]/u
const HAN_TITLE = /^[\u3400-\u9fff\uf900-\ufaff\u3000-\u303f\uff01-\uff0f\uff1a-\uff1f]+$/u
const LATIN = /[A-Za-z0-9]/
/** Vertical body text: these sit in the top-right quarter of their square, as in 竖排. */
const VERTICAL_PUNCT = new Set([...'，。、．'])
const NO_START = new Set([...'，。、；：！？）」』》〉…'])
/** Opening brackets: never the end of a piece (clreq 行尾禁则). */
const NO_END = new Set([...'（「『《〈【〔'])

/** Splits a title into up to n pieces at word breaks, as even as the breaks allow. */
export function titlePieces(title: string, n: number): string[] {
  const text = title.trim()
  const chars = [...text]
  if (n <= 1 || chars.length < 2) return text ? [text] : []
  const cuts: { i: number; cost: number }[] = []
  // A title with Latin words breaks only at its spaces: a Han word beside them stays whole.
  const words = LATIN.test(text) && text.includes(' ')
  for (let i = 1; i < chars.length; i += 1) {
    if (words && chars[i - 1] !== ' ') continue
    if (LATIN.test(chars[i - 1]) && LATIN.test(chars[i])) continue
    if (chars[i] === ' ') continue
    if (NO_START.has(chars[i]) || NO_END.has(chars[i - 1])) continue
    const space = chars[i - 1] === ' '
    const strength = space ? 2 : breakStrength(text, i)
    if (strength >= 1 || HAN.test(chars[i - 1])) cuts.push({ i, cost: strength >= 1 ? 2 - Math.min(2, strength) : 4 })
  }
  const want = Math.min(n, cuts.length + 1)
  let best: number[] = []
  let bestCost = Infinity
  const choose = (from: number, picked: number[]) => {
    if (picked.length === want - 1) {
      const bounds = [0, ...picked.map((k) => cuts[k].i), chars.length]
      const lengths = bounds.slice(1).map((end, j) => chars.slice(bounds[j], end).join('').trim().length)
      const cost = Math.max(...lengths) - Math.min(...lengths) * 0.25 + picked.reduce((sum, k) => sum + 1.5 * cuts[k].cost, 0)
      if (cost < bestCost) [best, bestCost] = [picked.slice(), cost]
      return
    }
    for (let k = from; k < cuts.length; k += 1) choose(k + 1, [...picked, k])
  }
  choose(0, [])
  const bounds = [0, ...best.map((k) => cuts[k].i), chars.length]
  return bounds
    .slice(1)
    .map((end, j) => chars.slice(bounds[j], end).join('').trim())
    .filter(Boolean)
}

/** Builds plans with one page's measures. */
class Page {
  readonly W: number
  readonly H: number
  readonly s: number
  readonly m: number
  readonly c: Box
  readonly t: number
  readonly g: number
  readonly space: number
  readonly rule: number
  readonly meta: number
  readonly text: PosterText
  private readonly kit: TextKit
  private readonly measure: TextMeasure
  constructor(input: PosterInput) {
    this.W = input.width
    this.H = input.height
    this.s = Math.min(this.W, this.H)
    this.m = input.margin
    this.c = { x: this.m, y: this.m, w: this.W - 2 * this.m, h: this.H - 2 * this.m }
    this.t = input.body
    this.g = Math.round(0.02 * this.s)
    this.space = 2 * this.g
    this.rule = Math.max(2, 0.0016 * this.s)
    this.meta = 0.8 * this.t
    this.text = { title: input.text.title.trim(), subtitle: input.text.subtitle.trim(), body: input.text.body.trim(), meta: input.text.meta.trim() }
    this.kit = input.kit
    this.measure = input.measure
  }

  get hanTitle() {
    return HAN_TITLE.test(this.text.title.replace(/\s/g, ''))
  }

  /** The ink box of a line at the origin (baseline y = 0). */
  ink(text: string, size: number, bold = false, tracking = 0) {
    return this.kit.ink(text, 0, 0, size, { bold, tracking })
  }

  /** The size at which a line's ink is `w` wide. */
  fit(text: string, w: number, bold = true, tracking = 0) {
    const probe = this.ink(text, 100, bold, tracking).w
    return probe > 0 ? (100 * w) / probe : this.t
  }

  line(text: string, x: number, y: number, size: number, role: LineRun['role'], options: { bold?: boolean; tracking?: number; accent?: boolean; align?: 'start' | 'end' | 'centre'; valign?: 'top' | 'bottom' } = {}): LineRun {
    const ink = this.ink(text, size, options.bold, options.tracking)
    const left = options.align === 'end' ? x - ink.w : options.align === 'centre' ? x - ink.w / 2 : x
    const top = options.valign === 'bottom' ? y - ink.h : y
    return { kind: 'line', text, size, role, x: left, y: top, w: ink.w, h: ink.h, bold: options.bold, tracking: options.tracking, accent: options.accent }
  }

  /** A line turned to read down; (x, y) is its ink box's top-left. */
  turned(text: string, x: number, y: number, size: number, role: LineRun['role'], options: { bold?: boolean; tracking?: number; accent?: boolean; align?: 'start' | 'end'; valign?: 'top' | 'bottom' } = {}): LineRun {
    const ink = this.ink(text, size, options.bold, options.tracking)
    const left = options.align === 'end' ? x - ink.h : x
    const top = options.valign === 'bottom' ? y - ink.w : y
    return { kind: 'line', turn: true, text, size, role, x: left, y: top, w: ink.h, h: ink.w, bold: options.bold, tracking: options.tracking, accent: options.accent }
  }

  /** Stacked characters: a column `size` wide. */
  stack(text: string, x: number, y: number, size: number, role: StackRun['role'], options: { pitch?: number; accent?: boolean; bold?: boolean } = {}): StackRun {
    const chars = [...text].filter((ch) => ch !== ' ')
    const pitch = (options.pitch ?? 1) * size
    return { kind: 'stack', chars, size, pitch, role, x, y, w: size, h: chars.length * pitch, accent: options.accent, bold: options.bold ?? role === 'title' }
  }

  /** The title as a column: stacked when it is all Han, else turned to read down. */
  column(text: string, x: number, y: number, size: number, options: { accent?: boolean } = {}): Run {
    if (HAN_TITLE.test(text.replace(/\s/g, ''))) return this.stack(text, x, y, size, 'title', { accent: options.accent })
    return this.turned(text, x, y, size, 'title', { bold: true, accent: options.accent })
  }

  /** The height a title column takes at this size. */
  columnLength(text: string, size: number) {
    if (HAN_TITLE.test(text.replace(/\s/g, ''))) return [...text].filter((ch) => ch !== ' ').length * size
    return this.ink(text, size, true).w
  }

  body(x: number, y: number, w: number, options: { valign?: 'top' | 'bottom'; text?: string; size?: number; bold?: boolean } = {}): BodyRun | undefined {
    const size = options.size ?? this.t
    const value = options.text ?? this.text.body
    if (!value) return undefined
    const lines = this.measure.wrap(value, size, w)
    const lead = 1.7 * size
    const h = lines.length * lead
    return { kind: 'body', lines, size, lead, role: 'body', x, y: options.valign === 'bottom' ? y - h : y, w, h, bold: options.bold }
  }

  hr(x: number, y: number, w: number): RuleRun {
    return { kind: 'rule', role: 'rule', x, y, w, h: this.rule }
  }

  label(text: string, x: number, y: number, options: { bold?: boolean; align?: 'start' | 'end' | 'centre'; valign?: 'top' | 'bottom'; size?: number } = {}) {
    return this.line(text, x, y, options.size ?? this.meta, 'meta', { tracking: 0.12, ...options })
  }

  /** A body column width: a share of the content width, within 12 and 18 body sizes. */
  bodyWidth(share: number, min = 12, max = 18) {
    return Math.max(min * this.t, Math.min(max * this.t, share * this.c.w))
  }

  get landscape() {
    return this.W > this.H * 1.15
  }
}

function present<T>(items: (T | undefined | false | '')[]): T[] {
  return items.filter((item): item is T => Boolean(item))
}

/** 1 字在图后: the title in big lines filling the page, the object in front of it. */
function stack(p: Page): PosterPlan {
  const { c, t, g, space } = p
  const runs: Run[] = []
  let top = c.y
  if (p.text.subtitle) {
    const label = p.label(p.text.subtitle, c.x, c.y + p.rule + 0.6 * g)
    runs.push(p.hr(c.x, c.y, c.w), label, p.hr(c.x, label.y + label.h + 0.6 * g, c.w))
    top = label.y + label.h + 0.6 * g + p.rule + space
  }
  const bodyW = p.bodyWidth(0.32)
  const body = p.body(c.x, c.y + c.h, bodyW, { valign: 'bottom' })
  const bottom = (body ? body.y : c.y + c.h) - space
  // As many lines as set the title largest: the page's shape decides (a portrait page stacks, a wide one runs on).
  const chars = [...p.text.title.replace(/\s/g, '')].length
  const most = p.hanTitle ? Math.min(4, chars) : Math.min(3, p.text.title.split(/\s+/).length)
  const pitch = 1.02
  let pieces: string[] = []
  let size = 0
  for (let n = 1; n <= most; n += 1) {
    const option = titlePieces(p.text.title, n)
    const optionSize = Math.min(...option.map((piece) => p.fit(piece, c.w)), (bottom - top) / (option.length * pitch), 0.6 * p.s)
    if (optionSize > size * 1.08) [pieces, size] = [option, optionSize]
  }
  const titleRuns = pieces.map((piece, i) => p.line(piece, c.x, top + i * pitch * size, size, 'title', { bold: true, tracking: -0.02, accent: i === pieces.length - 1 && pieces.length > 1 }))
  runs.push(...titleRuns, ...present([body]))
  const titleBottom = titleRuns.length ? Math.max(...titleRuns.map((r) => r.y + r.h)) : top
  const artTop = titleRuns.length ? top + 0.25 * (titleBottom - top) : top
  if (p.text.meta) {
    // Down the right margin, centred in it.
    const meta = p.turned(p.text.meta, 0, c.y + c.h, p.meta, 'meta', { tracking: 0.12, valign: 'bottom' })
    meta.x = p.W - p.m / 2 - meta.w / 2
    runs.push(meta)
  }
  const artLeft = c.x + (p.landscape ? 0.45 : 0.34) * c.w
  return { art: { box: { x: artLeft, y: artTop, w: c.x + c.w - artLeft, h: c.y + c.h - artTop + 0 * t }, ax: 0.7, ay: 1 }, front: true, runs }
}

/** 2 裁图出血: the object enlarged and cropped by the page edge, the title a column down the left. */
function crop(p: Page): PosterPlan {
  const { c, g, space } = p
  const runs: Run[] = []
  const [a, b] = staggerPieces(p.text.title) ?? [p.text.title, '']
  const length = p.columnLength(a + b, 1)
  const size = Math.min(length > 0 ? (0.68 * c.h) / length : p.s, 0.14 * c.w, 0.1 * p.s + (p.landscape ? 0 : 0.04 * p.s))
  let colW = 0
  // A long title takes two columns side by side rather than one too small.
  const paired = Boolean(b) && size < 3.5 * p.t
  const pairSize = Math.min((0.68 * c.h) / Math.max(p.columnLength(a, 1), p.columnLength(b, 1)), 0.12 * c.w)
  if (a) {
    const first = p.column(a, c.x, c.y, paired ? pairSize : size)
    runs.push(first)
    colW = first.w
    if (b && paired) {
      const second = p.column(b, c.x + first.w + 0.4 * g, c.y, pairSize, { accent: true })
      runs.push(second)
      colW = second.x + second.w - c.x
    } else if (b) runs.push(p.column(b, c.x, first.y + first.h + (first.kind === 'line' ? 0.3 * size : 0), size, { accent: true }))
  }
  let left = c.x + colW
  if (p.text.subtitle) {
    const sub = p.turned(p.text.subtitle, left + g, c.y + 0.04 * size, 1.15 * p.meta, 'subtitle', { bold: true, tracking: 0.12 })
    runs.push(sub)
    left = sub.x + sub.w
  }
  const bodyW = Math.max(p.bodyWidth(0.28, 11, 15), left - c.x)
  let bottom = c.y + c.h
  let meta: LineRun | undefined
  if (p.text.meta) {
    meta = p.label(p.text.meta, c.x, bottom, { valign: 'bottom' })
    runs.push(meta)
    bottom = meta.y - g
  }
  const body = p.body(c.x, bottom, bodyW, { valign: 'bottom' })
  if (body) runs.push(body, p.hr(c.x, body.y - g, bodyW))
  const artLeft = Math.max(left, c.x + (body ? bodyW : 0)) + space
  const artTop = c.y + 0.06 * c.h
  // The art bleeds off the foot, unless a long meta runs under it: then it stops above the meta.
  const artH = meta && meta.x + meta.w > artLeft - space ? meta.y - space - artTop : 1.32 * c.h
  return { art: { box: { x: artLeft, y: artTop, w: 1.35 * (p.W - artLeft), h: artH }, ax: 0, ay: 0 }, front: false, runs }
}

const BUILDERS: Record<PosterStructure, (p: Page) => PosterPlan> = { stack, crop }

function mirrorPlan(plan: PosterPlan, width: number): PosterPlan {
  const flip = <T extends RunBase>(run: T): T => ({ ...run, x: width - run.x - run.w })
  return {
    ...plan,
    art: { box: flip({ ...plan.art.box, role: 'rule' }), ax: 1 - plan.art.ax, ay: plan.art.ay },
    // Text keeps reading left to right; only its box moves.
    runs: plan.runs.map((run) => flip(run)),
  }
}

/** The plan for one structure; `mirror` flips it left to right. */
export function posterPlan(structure: PosterStructure, input: PosterInput, mirror = false): PosterPlan {
  const plan = BUILDERS[structure](new Page(input))
  return mirror ? mirrorPlan(plan, input.width) : plan
}

/** Text as the checks compare it: no spaces, and none of the marks the structures add or swap in. */
/** The longest title (characters, spaces aside) that type behind the object keeps readable. */
export const STACK_MAX_TITLE = 8

export function bareText(value: string) {
  return value.replace(/[\s★〈〉「」·|/→\-–—~]/gu, '')
}

const runChars = (run: Run) => (run.kind === 'line' ? run.text : run.kind === 'stack' ? run.chars.join('') : run.kind === 'body' ? run.lines.join('') : '')

/**
 * What keeps a plan from meeting the layout standard's hard rules (docs/LAYOUT_STANDARD.md): type off the
 * safe area (a third of the margin from the trim), type on type, small type on the
 * art's box, a title under three body sizes or not the largest type, type under 0.75 body size, text left
 * out, or an art box under four body sizes a side. Empty when the plan passes.
 */
export function posterIssues(plan: PosterPlan, input: PosterInput, structure: PosterStructure): string[] {
  const issues: string[] = []
  const { width: W, height: H, margin, body: t } = input
  const safe = margin / 3
  const text = plan.runs.filter((run) => run.kind !== 'rule')
  plan.runs.forEach((run) => {
    const edge = run.kind === 'rule' ? 0 : safe
    if (run.x < edge - 1 || run.y < edge - 1 || run.x + run.w > W - edge + 1 || run.y + run.h > H - edge + 1) issues.push(`${run.role} off the safe area`)
  })
  for (let i = 0; i < text.length; i += 1)
    for (let j = i + 1; j < text.length; j += 1) {
      const [a, b] = [text[i], text[j]]
      if (a.w > 0 && b.w > 0 && a.x < b.x + b.w - 1.5 && b.x < a.x + a.w - 1.5 && a.y < b.y + b.h - 1.5 && b.y < a.y + a.h - 1.5) issues.push(`${a.role} on ${b.role}`)
    }
  const art = plan.art.box
  for (const run of text)
    if (run.role !== 'title' && run.x < art.x + art.w - 1.5 && art.x < run.x + run.w - 1.5 && run.y < art.y + art.h - 1.5 && art.y < run.y + run.h - 1.5) issues.push(`${run.role} on the art`)
  const size = (run: Run) => ('size' in run ? run.size : 0)
  const titles = text.filter((run) => run.role === 'title').map(size)
  if (titles.length) {
    const top = Math.max(...titles)
    if (top < 3 * t) issues.push(`title ${top.toFixed(0)} under three body sizes`)
    if (text.some((run) => run.role !== 'title' && size(run) >= top)) issues.push('title not the largest type')
  }
  if (text.some((run) => size(run) > 0 && size(run) < 0.75 * t - 0.01)) issues.push('type under 0.75 body size')
  const shown = bareText(plan.runs.map(runChars).join(''))
  for (const field of ['title', 'subtitle', 'body', 'meta'] as const) {
    const want = bareText(input.text[field])
    if (want && !shown.includes(want)) issues.push(`${field} left out`)
  }
  // Where the review rejected a structure: type behind the object only with a short title (a long one is
  // hidden by the object), and the crop only on a page that is not wide (on a wide page the object fills it).
  const chars = [...input.text.title.replace(/\s/g, '')].length
  if (structure === 'stack' && chars > STACK_MAX_TITLE) issues.push(`review: title of ${chars} characters too long to sit behind the object`)
  if (structure === 'crop' && W > H * 1.15) issues.push('review: crop on a wide page')
  if (art.w < 4 * t || art.h < 4 * t) issues.push('art box too small')
  // The art box mostly on the page, and a real share of it (a crop may bleed, not leave).
  const shownW = Math.max(0, Math.min(W, art.x + art.w) - Math.max(0, art.x))
  const shownH = Math.max(0, Math.min(H, art.y + art.h) - Math.max(0, art.y))
  if (shownW * shownH < 0.08 * W * H || shownW * shownH < 0.4 * art.w * art.h) issues.push('art box off the page')
  return issues
}

/**
 * The plan for layout pick `index` (0-based; the second half mirrored): its structure when that passes
 * the hard rules for this text and page, else the next structure that does, else the one that breaks the
 * fewest hard rules (a structure the review would not pick for this text counts less than a broken rule). So a long title never sits behind the object where the crop can take it.
 */
export function choosePoster(index: number, input: PosterInput): { plan: PosterPlan; structure: PosterStructure; asked: PosterStructure; mirror: boolean; issues: string[] } {
  const n = POSTER_STRUCTURES.length
  const mirror = Math.floor(index / n) % 2 === 1
  const asked = POSTER_STRUCTURES[index % n]
  // Hard rules first: a structure the review would not pick for this text still beats one that breaks a rule.
  const weight = (issues: string[]) => issues.reduce((sum, issue) => sum + (issue.startsWith('review:') ? 1 : 100), 0)
  let fallback: { plan: PosterPlan; structure: PosterStructure; issues: string[] } | undefined
  for (let step = 0; step < n; step += 1) {
    const structure = POSTER_STRUCTURES[(index + step) % n]
    const plan = posterPlan(structure, input, mirror)
    const issues = posterIssues(plan, input, structure)
    if (!issues.length) return { plan, structure, asked, mirror, issues }
    if (!fallback || weight(issues) < weight(fallback.issues)) fallback = { plan, structure, issues }
  }
  return { ...fallback!, asked, mirror }
}

function fmt(value: number) {
  return Number(value.toFixed(2)).toString()
}

/** The plan's type as SVG in reference px; `ink` and `accent` colour it. */
export function drawPosterType(kit: TextKit, plan: PosterPlan, colours: { ink: string; accent: string; text?: string }): string {
  const parts: string[] = []
  for (const run of plan.runs) {
    const fill = run.accent ? colours.accent : run.kind !== 'rule' && run.size < 24 ? colours.text ?? colours.ink : colours.ink
    if (run.kind === 'rule') {
      parts.push(`<rect x="${fmt(run.x)}" y="${fmt(run.y)}" width="${fmt(run.w)}" height="${fmt(run.h)}" fill="${fill}" />`)
    } else if (run.kind === 'line') {
      const probe = kit.ink(run.text, 0, 0, run.size, { bold: run.bold, tracking: run.tracking })
      if (run.turn) {
        // Turned a quarter clockwise: ink x-range [X - (py + ph), X - py], y-range [Y + px, Y + px + pw].
        const X = run.x + probe.y + probe.h
        const Y = run.y - probe.x
        parts.push(`<g transform="translate(${fmt(X)} ${fmt(Y)}) rotate(90)">${kit.draw(run.text, 0, 0, run.size, { bold: run.bold, tracking: run.tracking, fill })}</g>`)
        kit.record(run.role, { x: run.x, y: run.y, w: run.w, h: run.h }, { x: run.x, y: run.y, w: run.w, h: run.h }, 'y')
      } else {
        parts.push(kit.draw(run.text, run.x - probe.x, run.y - probe.y, run.size, { bold: run.bold, tracking: run.tracking, fill }))
        kit.record(run.role, { x: run.x, y: run.y, w: run.w, h: run.h }, { x: run.x, y: run.y, w: run.w, h: run.h }, 'y')
      }
    } else if (run.kind === 'stack') {
      run.chars.forEach((ch, i) => {
        const cell = { x: run.x, y: run.y + i * run.pitch, w: run.size, h: run.pitch }
        if (run.role === 'body' && VERTICAL_PUNCT.has(ch)) {
          // Vertical punctuation sits in the top-right quarter of its square.
          const probe = kit.ink(ch, 0, 0, run.size, {})
          parts.push(kit.draw(ch, cell.x + 0.62 * run.size - probe.x, cell.y + 0.1 * run.size - probe.y, run.size, { fill }))
        } else if (ch === '★') {
          parts.push(kit.fit(ch, cell, 0.7 * run.size, { fill }))
        } else parts.push(kit.fit(ch, cell, run.size, { bold: run.bold, fill, what: run.role }))
      })
    } else {
      run.lines.forEach((value, i) => {
        if (value) parts.push(kit.draw(value, run.x, run.y + i * run.lead + 0.5 * run.lead + 0.36 * run.size, run.size, { bold: run.bold, fill }))
      })
    }
  }
  return parts.join('\n')
}

/** Every run's box, for the checks: type should stay on the page and clear of the other runs. */
export function planBoxes(plan: PosterPlan): (Box & { role: Run['role'] })[] {
  return plan.runs.map((run) => ({ x: run.x, y: run.y, w: run.w, h: run.h, role: run.role }))
}

/** The characters of the plan's type that no face has (they would be drawn as nothing). */
export function posterMissing(kit: TextKit, plan: PosterPlan): string[] {
  const out = new Set<string>()
  for (const run of plan.runs) {
    if (run.kind === 'line') for (const ch of kit.missing(run.text, run.size, { bold: run.bold })) out.add(ch)
    else if (run.kind === 'stack') for (const ch of kit.missing(run.chars.join(''), run.size, { bold: run.bold })) out.add(ch)
    else if (run.kind === 'body') for (const ch of kit.missing(run.lines.join(''), run.size, { bold: run.bold })) out.add(ch)
  }
  return [...out]
}
