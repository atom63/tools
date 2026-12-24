import { applyEase, applyFade, type Ease } from '../motion/curves'
import { alongOf, scatterOf, turnsIn, type LetterStyle, type LetterUnit, type Way } from '../motion/letters'
import { missingIn, type TypeDrawer, type TypeRun } from '../tools/layout/type/setter'
import { tokenize } from '../tools/layout/typeset'
import type { Rect } from './grid'

/*
 * Text drawn in pieces while it comes or goes. The pieces are the glyphs where the layout set them, so at the end
 * of an entrance the text stands exactly as it does at rest.
 */

/** Text on its way: from how much of it is there to how much, 0 none and 1 all, and how far between, before the curve. */
export interface LettersAt {
  style: LetterStyle
  way: Way
  from: number
  to: number
  x: number
  ease: Ease
}

interface Glyph {
  char: string
  use: string
  box: Rect
  run: number
  line: number
  word: number
}

interface Piece {
  glyphs: Glyph[]
  box: Rect
  line: number
}

function around(boxes: Rect[]): Rect {
  const [x, y] = [Math.min(...boxes.map((box) => box.x)), Math.min(...boxes.map((box) => box.y))]
  return { x, y, w: Math.max(...boxes.map((box) => box.x + box.w)) - x, h: Math.max(...boxes.map((box) => box.y + box.h)) - y }
}

/** The outline a glyph's drawing names. */
const OUTLINE = /href="#[^"]+"/
const fmt = (value: number) => Number(value.toFixed(3)).toString()
/** Room the edge a line comes out of keeps from the ink, as a share of the type size. */
const CLEAR = 0.02
/** How much wider than it is set text starts when it draws together. */
const SPREAD = 0.6
/** How far text that fades in rises, and how soft it starts, as shares of the type size. */
const LIFT = 0.5
const SOFT = 0.16
/** How often a piece changes before it settles, and what it changes to beside the text's own characters. */
const FLIPS = 7
const OTHERS = { han: '影光声夜山水風電東口日中人天大上下', other: 'ABCDEFGHKMNPRSTXYZ0123456789#%&*+IJLfjrt1!:;/|' }
const HAN = /\p{Script=Han}/u
/** Of the characters about as wide as the one they stand for, how many take turns, and how much wider they may be. */
const DECK = 12
const WIDER = 1.2
/** How far pieces scatter, as a share of the page, and how far they turn. */
const SCATTER = { away: 0.6, turn: 200 }

/** The page as an element sees it from inside its own move: the box round it, turned, scaled and shifted back. */
export function pageWithin({ width, height }: { width: number; height: number }, { frame, rotate, shift, zoom }: { frame: Rect; rotate: number; shift: { x: number; y: number }; zoom: number }): Rect {
  const [cx, cy] = [frame.x + frame.w / 2, frame.y + frame.h / 2]
  const turn = (-rotate * Math.PI) / 180
  // Next to nothing in size, it is seen nowhere.
  const scale = Math.max(1e-3, Math.abs(zoom))
  const corners = [0, width].flatMap((x) => [0, height].map((y) => ({ x: (x - cx - shift.x) / scale, y: (y - cy - shift.y) / scale })))
  return around(corners.map(({ x, y }) => ({ x: cx + x * Math.cos(turn) - y * Math.sin(turn), y: cy + x * Math.sin(turn) + y * Math.cos(turn), w: 0, h: 0 })))
}

/** A text's pieces, ready to be drawn at any moment. */
export class Letters {
  private readonly glyphs: Glyph[]
  private readonly vertical: boolean
  private readonly lines: Rect[]
  private readonly box: Rect
  private readonly clear: number
  private readonly pieces = new Map<LetterUnit, Piece[]>()
  /** What each glyph changes to while the text is scrambled: outlines, by glyph. */
  private readonly decks = new Map<Glyph, string[]>()

  private readonly runs: TypeRun[]
  private readonly drawer: TypeDrawer
  private readonly page: { width: number; height: number }

  /** `scrambles` = one of its ways changes characters, whose outlines then have to be at hand. */
  constructor(runs: TypeRun[], drawer: TypeDrawer, page: { width: number; height: number }, scrambles = false) {
    this.runs = runs
    this.drawer = drawer
    this.page = page
    this.vertical = !!runs[0]?.vertical
    this.clear = (runs[0]?.size ?? 0) * CLEAR
    // The runs of one line share their baseline, or their column.
    const starts = [...new Set(runs.map((run) => Math.round(this.vertical ? run.x : run.y)))]
    let words = 0
    this.glyphs = runs.flatMap((run, at) => {
      const line = starts.indexOf(Math.round(this.vertical ? run.x : run.y))
      const owners = tokenize(run.text).filter(({ space, newline }) => !space && !newline).flatMap(({ chars }, index) => chars.map(() => words + index))
      words = (owners.at(-1) ?? words) + 1
      let met = 0
      return drawer.glyphs(run).flatMap(({ char, use, box }) => {
        const word = /\s/u.test(char) ? 0 : (owners[met++] ?? words - 1)
        return use && box ? [{ char, use, box, run: at, line, word }] : []
      })
    })
    this.lines = starts.map((_, line) => this.glyphs.filter((glyph) => glyph.line === line)).map((list) => (list.length ? around(list.map(({ box }) => box)) : { x: 0, y: 0, w: 0, h: 0 }))
    if (scrambles) this.deal()
    this.box = this.glyphs.length ? around(this.glyphs.map(({ box }) => box)) : { x: 0, y: 0, w: 0, h: 0 }
  }

  private deal() {
    this.runs.forEach((run, at) => {
      const own = this.glyphs.filter((glyph) => glyph.run === at)
      for (const script of ['han', 'other'] as const) {
        const ours = own.filter(({ char }) => HAN.test(char) === (script === 'han'))
        if (!ours.length) continue
        const missing = new Set(missingIn({ ...run, text: OTHERS[script] }))
        const text = [...new Set([...ours.map(({ char }) => char), ...OTHERS[script]])].filter((char) => !missing.has(char)).join('')
        const pool = this.drawer.glyphs({ ...run, text }).flatMap(({ use, box }) => (use && box ? [{ id: OUTLINE.exec(use)![0], w: box.w }] : []))
        for (const glyph of ours) {
          const fits = pool.filter(({ id, w }) => w <= glyph.box.w * WIDER && !glyph.use.includes(id))
          const near = fits.sort((a, b) => Math.abs(a.w - glyph.box.w) - Math.abs(b.w - glyph.box.w))
          this.decks.set(glyph, near.slice(0, DECK).map(({ id }) => id))
        }
      }
    })
  }

  private piecesBy(by: LetterUnit): Piece[] {
    const known = this.pieces.get(by)
    if (known) return known
    const groups = new Map<number, Glyph[]>()
    this.glyphs.forEach((glyph, index) => {
      const key = by === 'char' ? index : glyph[by]
      groups.set(key, [...(groups.get(key) ?? []), glyph])
    })
    const made = [...groups.values()].map((glyphs) => ({ glyphs, line: glyphs[0].line, box: around(glyphs.map(({ box }) => box)) }))
    this.pieces.set(by, made)
    return made
  }

  /** The text at one moment, on a page that lies at `page` for it. `name` starts the ids of its clip paths. */
  draw({ style, way, from, to, x, ease }: LettersAt, color: string, name: string, page: Rect): string {
    const pieces = this.piecesBy(style.by)
    const turns = turnsIn(style.order, pieces.length)
    const last = Math.max(0, ...turns)
    const edges = new Map<number, string>()
    const softs: string[] = []
    const drawn = pieces.map((piece, index) => {
      const along = alongOf(turns[index], last, style.move === 'type' ? 1 : style.stagger, x)
      const eased = along >= 1 ? 1 : applyEase(ease, along)
      const there = from + (to - from) * eased
      const seen = from + (to - from) * (along >= 1 ? 1 : applyFade(ease, along))
      // A typed piece is there or not, whatever the curve, and a scrambled one settles in even steps.
      const pose = style.move === 'scramble' ? (from + (to - from) * along > 0 ? {} : undefined) : style.move === 'type' ? ((along > 0 ? to : from) >= 0.5 ? {} : undefined) : this.pose(piece, index, style, way, there, seen, page)
      if (!pose) return ''
      const flip = style.move === 'scramble' ? Math.floor((1 - from - (to - from) * along) * FLIPS + 1 - 1e-9) : 0
      const body = this.paint(piece, color, flip)
      const soft = pose.soft && pose.soft > 0.05 ? `${name}__soft${index}` : undefined
      if (soft) {
        // Room for the blur on every side: a filter cuts what lies outside its own.
        const room = 3 * pose.soft!
        const { x: l, y: t, w, h } = piece.box
        softs.push(`<filter id="${soft}" filterUnits="userSpaceOnUse" x="${fmt(l - room)}" y="${fmt(t - room)}" width="${fmt(w + 2 * room)}" height="${fmt(h + 2 * room)}" color-interpolation-filters="sRGB"><feGaussianBlur stdDeviation="${fmt(pose.soft!)}" /></filter>`)
      }
      const placed = pose.transform || (pose.opacity ?? 1) < 1 ? `<g${soft ? ` filter="url(#${soft})"` : ''}${pose.transform ? ` transform="${pose.transform}"` : ''}${(pose.opacity ?? 1) < 1 ? ` opacity="${fmt(pose.opacity!)}"` : ''}>${body}</g>` : body
      if (!pose.edge) return placed
      const id = `${name}__line${piece.line}`
      edges.set(piece.line, `<clipPath id="${id}">${this.within(this.lines[piece.line], pose.edge)}</clipPath>`)
      return `<g clip-path="url(#${id})">${placed}</g>`
    })
    return `${edges.size || softs.length ? `<defs>${[...edges.values(), ...softs].join('')}</defs>` : ''}${drawn.join('')}`
  }

  /** A piece as it is written, or with other characters in the places of its own: another set for every `flip`. */
  private paint({ glyphs }: Piece, color: string, flip = 0): string {
    const written = (glyph: Glyph) => {
      const deck = flip ? this.decks.get(glyph) : undefined
      // One further along for each glyph, so that two beside each other are seldom the same.
      return deck?.length ? glyph.use.replace(OUTLINE, deck[(Math.floor(scatterOf(flip, 3) * deck.length) + this.glyphs.indexOf(glyph)) % deck.length]) : glyph.use
    }
    const runs = [...new Set(glyphs.map(({ run }) => run))]
    return runs.map((run) => this.drawer.paint(this.runs[run], color, glyphs.filter((glyph) => glyph.run === run).map(written).join(''))).join('')
  }

  /** Everything on the line's side of one of its edges, so that a piece past it is out of sight and an accent never cut. */
  private within({ x, y, w, h }: Rect, edge: 'l' | 'r' | 't' | 'b'): string {
    const far = 2 * (this.page.width + this.page.height)
    const [l, t] = [edge === 'l' ? x - this.clear : x - far, edge === 't' ? y - this.clear : y - far]
    const [r, b] = [edge === 'r' ? x + w + this.clear : x + w + far, edge === 'b' ? y + h + this.clear : y + h + far]
    return `<rect x="${fmt(l)}" y="${fmt(t)}" width="${fmt(r - l)}" height="${fmt(b - t)}" />`
  }

  /** Where a piece is when `there` of it has come; `seen` is the same for its opacity. None when it is out of sight. */
  private pose({ box, line }: Piece, index: number, { move, by: unit, order }: LetterStyle, way: Way, there: number, seen: number, page: Rect): { transform?: string; opacity?: number; edge?: 'l' | 'r' | 't' | 'b'; soft?: number } | undefined {
    const { vertical } = this
    const away = 1 - there
    const entering = way === 'in'
    /** What leaves goes on the way it came. */
    const side = entering ? 1 : -1
    const on = this.lines[line]
    const centre = { x: box.x + box.w / 2, y: box.y + box.h / 2 }
    const about = (x: number, y: number, what: string) => `translate(${fmt(x)} ${fmt(y)}) ${what} translate(${fmt(-x)} ${fmt(-y)})`
    const still = Math.abs(away) < 1e-6
    const gone = there <= 1e-4
    const opacity = Math.min(1, Math.max(0, seen))
    if (gone) return undefined
    switch (move) {
      case 'rise': {
        const by = side * away * ((vertical ? on.w : on.h) + this.clear)
        if (still) return {}
        return vertical ? { transform: `translate(${fmt(by)} 0)`, edge: entering ? 'r' : 'l' } : { transform: `translate(0 ${fmt(by)})`, edge: entering ? 'b' : 't' }
      }
      case 'stretch': {
        // A column is drawn down from each piece's top, a line up from its foot.
        const from = vertical ? (entering ? box.y : box.y + box.h) : entering ? on.y + on.h : on.y
        return still ? {} : { transform: about(0, from, `scale(1 ${Number(there.toFixed(5))})`) }
      }
      case 'turn': {
        if (still) return {}
        const turn = `rotate(${fmt(side * away * 90)})`
        return vertical ? { transform: about(on.x, entering ? box.y : box.y + box.h, turn), edge: 'l' } : { transform: about(entering ? box.x : box.x + box.w, on.y + on.h, turn), edge: 'b' }
      }
      case 'pop':
        return still ? {} : { transform: about(centre.x, centre.y, `scale(${Number(there.toFixed(5))})`) }
      case 'slide': {
        // From just off the page: whole lines from its two sides in turn, parts of one from the side where none crosses another.
        const before = (unit === 'line' ? line % 2 === 0 : order === 'end') === entering
        const by = away * (vertical ? (before ? page.y - on.y - on.h : page.y + page.h - on.y) : before ? page.x - on.x - on.w : page.x + page.w - on.x)
        return still ? {} : { transform: vertical ? `translate(0 ${fmt(by)})` : `translate(${fmt(by)} 0)` }
      }
      case 'spread': {
        const by = away * SPREAD * (vertical ? centre.y - this.box.y - this.box.h / 2 : centre.x - this.box.x - this.box.w / 2)
        return { opacity, ...(still ? {} : { transform: vertical ? `translate(0 ${fmt(by)})` : `translate(${fmt(by)} 0)` }) }
      }
      case 'scatter': {
        const share = (salt: number) => side * away * (scatterOf(index, salt) * 2 - 1)
        const [x, y] = [share(1) * SCATTER.away * this.page.width, share(2) * SCATTER.away * this.page.height]
        return { opacity, ...(still ? {} : { transform: `translate(${fmt(x)} ${fmt(y)}) ${about(centre.x, centre.y, `rotate(${fmt(share(3) * SCATTER.turn)})`)}` }) }
      }
      case 'lift':
      case 'blur': {
        const size = this.runs[0].size
        const by = side * away * LIFT * size * (move === 'blur' ? 0.5 : 1)
        return { opacity, ...(still ? {} : { transform: vertical ? `translate(${fmt(by)} 0)` : `translate(0 ${fmt(by)})` }), ...(move === 'blur' ? { soft: Math.max(0, away) * SOFT * size } : {}) }
      }
      default:
        return { opacity }
    }
  }
}
