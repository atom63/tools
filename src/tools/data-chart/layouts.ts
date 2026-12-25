import { contrast, fmt, readable, type Box } from '../pieces/draw'
import { TypeDrawer } from '../layout/type/setter'
import { isAmount, isFigure, nameAt, numberIn, readTimes, sayTime, sideBySide, ticks, timesAt, withAmounts, type Row, type Rows, type Span } from './rows'
import { breakCell, highOf, LEADING, longOf, setLine, type Line, type Voice } from './type'

/*
 * Five ways to set the same rows, each in px of the frame it fills. Every line parts two things or measures one: none
 * is there for its looks. Type is as large as all the rows allow, so nothing ever runs out of the frame.
 */

export const KINDS = ['table', 'timeline', 'bars', 'lanes', 'grid'] as const
export type Kind = (typeof KINDS)[number]

export interface Look {
  voice: Voice
  /** The rows run down the page: upright bars, lanes and a line of time from top to foot. */
  down: boolean
  /** A table's names stand at one side and the rest at the other, its middle clear. */
  parted?: boolean
  /** A table's words stand in this half, and its lines run on through the other. */
  half?: 'start' | 'end'
  solid: boolean
  /** How thick a line is, px; 0 = none. */
  line: number
  /** How much of it has been drawn, 0 to 1. */
  grow: number
  colors: { ground: string; ink: string; accent: string; secondary: string }
}

/** The small voice beside the large one, and the room between them, shares of the large size. */
const SMALL = 0.5
const GAP = 0.45
/** The least room between two columns of a table. */
const COLUMN = 0.7
/** The most room there may be between them, a share of the large size. */
const APART = 6
/** How much larger than the rest of its cell the first line of a grid's cell may be. */
const LEADS = 2.4
/** The share of its width that the type of a parted table may take. */
const PARTED = 0.58
/** The share of its width that the words of a table in one half take. */
export const HALF = 0.48
/** A note under its name, and the room between them, shares of the name's size. */
const NOTE = 0.62
const UNDER = 0.22
/** How far a letter may reach under its line. */
const HANG = 0.12
/** The type may not be so large that a short list looks like a title: a share of the frame's short side. */
const MOST = 0.3

/** Under this share of the frame's short side type is too small, and long cells are broken into lines if that makes it larger. */
const LITTLE = 0.03

/** One part of a chart, drawn along its own way: `box` is what it covers. */
interface Part {
  box: Box
  down: boolean
  body: string
}

export interface Chart {
  defs: string
  body: string
  /** The smallest type in it, px. */
  smallest: number
  /** The smallest type of the rows themselves, without a heading, a timeline's scale or what stands under it. */
  words: number
  /** The px that the type runs past the frame. */
  over: number
  /** Where a parted table, or one in one half, has no type, from and to, px from its left. */
  clear?: [number, number]
}

class Board {
  readonly drawer = new TypeDrawer()
  readonly parts: Part[] = []
  smallest = Infinity
  words = Infinity
  clear?: [number, number]
  over = 0
  /** Where the structure starts under its headings, and how high it may be. */
  top = 0
  h: number
  private body = ''
  readonly w: number
  readonly whole: number
  readonly look: Look

  constructor(w: number, whole: number, look: Look) {
    this.w = w
    this.whole = whole
    this.look = look
    this.h = whole
  }

  type(line: Line, x: number, y: number, color: string, align: 'start' | 'center' | 'end' = 'start', anchor: 'start' | 'center' | 'end' = 'start') {
    const lines = line.text.split('\n')
    if (lines.length > 1) {
      // Under each other, or from right to left where they run down.
      const [by, from] = [line.size * LEADING, { start: 0, center: (lines.length - 1) / 2, end: lines.length - 1 }]
      lines.forEach((text, i) => {
        const part = { ...line, text, whole: line.text }
        if (line.down) this.type(part, x + (from[align] - i) * by, y, color, align, anchor)
        else this.type(part, x, y + (i - from[anchor]) * by, color, align, anchor)
      })
      return
    }
    const set = setLine(this.look.voice, line, x, y + this.top, align, anchor)
    if (!set) return
    this.smallest = Math.min(this.smallest, line.size)
    if (!line.aside) this.words = Math.min(this.words, line.size)
    const { box } = set
    this.over = Math.max(this.over, -box.x, -box.y, box.x + box.w - this.w, box.y + box.h - this.whole)
    this.body += set.runs.map((run) => this.drawer.draw(run, color)).join('')
  }

  rect({ x, y, w, h }: Box, fill: string) {
    if (w > 0 && h > 0) this.body += `<rect x="${fmt(x)}" y="${fmt(y + this.top)}" width="${fmt(w)}" height="${fmt(h)}" fill="${fill}" />`
  }

  /** A box's edge, inside it. */
  edge({ x, y, w, h }: Box, color: string, line = this.look.line) {
    const by = Math.min(line, w, h)
    if (by > 0) this.body += `<rect x="${fmt(x + by / 2)}" y="${fmt(y + this.top + by / 2)}" width="${fmt(Math.max(0, w - by))}" height="${fmt(Math.max(0, h - by))}" fill="none" stroke="${color}" stroke-width="${fmt(by)}" />`
  }

  /** Ends a part of the chart: what was drawn since the last one. */
  part(box: Box, down: boolean) {
    this.parts.push({ box: { ...box, y: box.y + this.top }, down, body: this.body })
    this.body = ''
  }

  done(): Chart {
    const { grow } = this.look
    const { length } = this.parts
    let clips = ''
    const body = this.parts.map(({ box, down, body }, i) => {
      if (grow >= 1) return body
      // Each part starts a little after the one before it, and the last is whole at the end.
      const shown = Math.min(1, Math.max(0, grow * (1 + (0.6 * (length - 1)) / length) - (0.6 * i) / length) / 1)
      if (shown <= 0) return ''
      if (shown >= 1) return body
      const cut = down ? { ...box, h: box.h * shown } : { ...box, w: box.w * shown }
      clips += `<clipPath id="part${i}"><rect x="${fmt(cut.x)}" y="${fmt(cut.y)}" width="${fmt(cut.w)}" height="${fmt(cut.h)}" /></clipPath>`
      return `<g clip-path="url(#part${i})">${body}</g>`
    }).join('')
    return { defs: this.drawer.defsSvg() + clips, body, smallest: Number.isFinite(this.smallest) ? this.smallest : 0, words: this.words, over: this.over, clear: this.clear }
  }
}

const sum = (values: number[]) => values.reduce((all, value) => all + value, 0)
/** How many times a length holds the longest of these; no limit when they are empty. */
const fit = (room: number, longs: number[]) => {
  const long = Math.max(0, ...longs)
  return long > 0 ? Math.max(0, room) / long : Infinity
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

/** The colour that reads best on a ground. */
const typeOn = (ground: string, { colors: { ink, ground: paper } }: Look) => readable(ground, [ink, paper])
/** A ground of its own: it shows on `ground`, and type reads on it. */
const stands = (color: string, ground: string, look: Look) => contrast(color, ground) >= 1.5 && contrast(typeOn(color, look), color) >= 3

/** The ground of a marked row on `ground`: the accent where that stands, else the row is turned round. */
const markOf = (look: Look, ground: string) => (!same(look.colors.accent, look.colors.ink) && stands(look.colors.accent, ground, look) ? look.colors.accent : same(look.colors.ink, ground) ? look.colors.ground : look.colors.ink)

/** How bars are filled. When they are solid a marked one needs a colour that is not theirs: the accent, else theirs is the second colour, else they are only outlined. */
function fills(look: Look, anyMarked: boolean): { plain?: string; marked: string } {
  const { solid, colors: { ink, accent, secondary, ground } } = look
  const own = (color: string) => contrast(color, ink) >= 1.6 && stands(color, ground, look)
  if (!solid) return { marked: markOf(look, ground) }
  if (own(accent)) return { plain: ink, marked: accent }
  if (!anyMarked) return { plain: ink, marked: ink }
  return own(secondary) ? { plain: secondary, marked: ink } : { marked: ink }
}

/** The columns' own words in one small line. */
const inLine = (cells: string[]) => cells.filter(Boolean).join(' · ')
const unbroken = (text: string) => text.replace(/\n/g, ' ')

/** A line above or under the chart, over the width: a long one is broken in two or more where that makes it larger. */
function aside({ w, whole, look: { voice } }: Board, text: string, most: number, high = Infinity): Line {
  const set = (text: string) => ({ text, main: false, aside: true, size: Math.min(most, high / highOf(text), fit(w, [longOf(voice, text, false)])) })
  const flat = set(text)
  const little = Math.min(w, whole) * LITTLE
  if (flat.size >= little) return flat
  const broken = set(breakCell(voice, text, false, w / little))
  return broken.size > flat.size * 1.15 ? broken : flat
}

function table(board: Board, { head, rows }: Rows) {
  const { h, look } = board
  const { voice, solid, half } = look
  const w = half ? board.w * HALF : board.w
  const start = half === 'end' ? board.w - w : 0
  const all = [...(head ? [head] : []), ...rows.map(({ cells }) => cells)]
  const every = Array.from({ length: Math.max(...all.map((cells) => cells.length)) }, (_, i) => i)
  // The column that is read first: the first one that says more than a number.
  const lead = Math.max(0, every.findIndex((i) => !rows.every(({ cells }) => !cells[i] || isFigure(cells[i]))))
  const figures = every.map((i) => i !== lead && rows.every(({ cells }) => !cells[i] || isFigure(cells[i])))
  const banded = solid || rows.some(({ marked }) => marked)
  // A row with a ground needs room at its ends; bare ones stand on the frame's own edges.
  const pad = banded ? GAP : 0
  const headed = head ? 0.7 * Math.max(...head.map(highOf)) : 0
  const step = h / (rows.length + headed)
  const line = Math.min(look.line, step * 0.15)
  const most = Math.min(w, h) * MOST
  const tall = Math.min((step - line) * 0.62, most) / Math.max(...rows.flatMap(({ cells }) => cells.map((cell, i) => highOf(cell) * (i === lead || highOf(cell) === 1 ? 1 : 0.86))))
  const setIn = (columns: number[], small: number) => columns.map((i) => Math.max(...rows.map(({ cells }) => longOf(voice, cells[i] ?? '', i === lead) * (i === lead ? 1 : small)), head?.[i] ? longOf(voice, head[i], false) * small : 0))
  const fits = (long: number[]) => w / (sum(long) + COLUMN * (long.length - 1) + 2 * pad)
  // Where the rows leave width over, the small columns are set larger and not only further apart.
  const share = (columns: number[]) => [0.86, 0.72, 0.64, 0.56].find((small) => fits(setIn(columns, small)) >= tall * 1.25) ?? SMALL
  // In a narrow frame a last column of words stands under the name, where that makes the type larger: under a name with
  // another column after it, it would run into that.
  const last = every.length - 1
  const parted = !!look.parted && !half && every.length > 1
  const under = !parted && every.length > 1 && lead === last - 1 && !figures[last] && !head && rows.every(({ cells }) => cells.every((cell) => highOf(cell) === 1)) ? last : -1
  const beside = every.filter((i) => i !== under)
  const [whole, part] = [share(every), share(beside)]
  const flat = Math.min(tall, fits(setIn(every, whole))) * whole
  const high = 1 + UNDER + NOTE
  const below = under < 0 ? 0 : Math.max(...rows.map(({ cells }) => longOf(voice, cells[under] ?? '', false))) * NOTE
  const noted = under < 0 ? 0 : Math.min(((step - line) * 0.8) / high, most, fits(setIn(beside, part)), w / (below + sum(setIn(beside, part).slice(0, lead)) + COLUMN * lead + 2 * pad))
  const stacked = noted * Math.min(part, NOTE) > flat * 1.15
  const columns = stacked ? beside : every
  const small = stacked ? part : whole
  const long = setIn(columns, small)
  const size = (stacked ? noted : Math.min(tall, fits(long))) * (parted ? Math.min(1, PARTED / (Math.min(tall, fits(long)) / fits(long))) : 1)
  const room = (w - size * (sum(long) + 2 * pad)) / Math.max(1, columns.length - 1)
  // Columns so far apart that a row is not read across any more stand together at the start.
  const loose = !parted && !solid && room > size * APART && (!stacked || size * (sum(long.slice(0, lead)) + below + 2 * lead + 2 * pad) <= w)
  const spare = loose ? size * 2 : room
  // A parted one keeps its middle clear: the names at one side, what is said of them at the other.
  const cut = lead < last ? lead + 1 : last
  const from = columns.map((_, i) => {
    if (!parted) return size * (pad + sum(long.slice(0, i))) + spare * i
    return i < cut ? size * (pad + sum(long.slice(0, i)) + COLUMN * i) : w - size * (pad + sum(long.slice(i)) + COLUMN * (last - i))
  })
  if (half) board.clear = half === 'end' ? [0, start] : [w, board.w]
  else if (parted) board.clear = [from[cut - 1] + size * long[cut - 1], from[cut]]
  const ground = solid ? look.colors.ink : look.colors.ground
  const say = (cells: string[], middle: number, color: string, heading: boolean) =>
    columns.forEach((at, i) => {
      const text = cells[at] ?? ''
      // Numbers stand under each other by their last figure, and the last column by the frame's edge.
      const ends = columns.length > 1 && (figures[at] || (i === columns.length - 1 && !loose)) && i > 0
      const main = at === lead && !heading
      const x = start + (ends ? from[i] + long[i] * size : from[i])
      const note = main && stacked ? (cells[under] ?? '') : ''
      board.type({ text, main, size: size * (main ? 1 : small) }, x, note ? middle - ((high - 1) * size) / 2 : middle, color, ends ? 'end' : 'start', 'center')
      if (note) board.type({ text: note, main: false, size: size * NOTE }, x, middle + ((high - NOTE) * size) / 2, color, ends ? 'end' : 'start', 'center')
    })
  const put = (cells: string[], y: number, high: number, marked: boolean, heading: boolean, last: boolean) => {
    const box = { x: 0, y, w: board.w, h: high }
    const under = marked ? markOf(look, ground) : ground
    if (solid || marked) board.rect(box, under)
    say(cells, y + (high - (last ? 0 : line)) / 2, typeOn(under, look), heading)
    if (!last) board.rect({ x: 0, y: y + high - line, w: board.w, h: line }, typeOn(ground, look))
    board.part(box, false)
  }
  if (head) put(head, 0, headed * step, false, true, false)
  rows.forEach(({ cells, marked }, i) => put(cells, (headed + i) * step, step, marked, false, i === rows.length - 1))
}

/** A row without its time or its number: what it is, and the rest of it in one line. */
function said(cells: string[], without: number) {
  const named = nameAt(cells, without)
  return { name: cells[named] ?? '', note: inLine(cells.filter((_, i) => i !== without && i !== named)) }
}

/** Name over note, in sizes of the name: how high they are, and how long. */
const stack = (voice: Voice, name: string, note: string) => ({ high: (name ? highOf(name) : 0) + (note ? NOTE * highOf(note) + (name ? UNDER : 0) : 0), long: Math.max(longOf(voice, name, true), longOf(voice, note, false) * NOTE) })

function putStack(board: Board, name: string, note: string, size: number, x: number, y: number, color: string, align: 'start' | 'center' | 'end' = 'start') {
  board.type({ text: name, main: true, size }, x, y + (size * highOf(name)) / 2, color, align, 'center')
  if (note) board.type({ text: note, main: false, size: size * NOTE }, x, y + size * (stack(board.look.voice, name, note).high - (NOTE * highOf(note)) / 2), color, align, 'center')
}

function timeline(board: Board, { rows }: Rows) {
  const { w, look } = board
  const { voice, down, line, colors } = look
  const typed = rows.map(({ cells }) => cells.map(unbroken))
  const column = timesAt(typed)
  const times = readTimes(typed.map((cells) => cells[column]))
  const known = rows.flatMap((row, i) => (times.spans[i] ? [{ row, span: times.spans[i] as Span }] : []))
  // Without a time a row has no place on a line of time; its words are still said, as a table's.
  if (!known.length) return table(board, { rows })
  // What has no time yet stands under the scale, in words only.
  const loose = rows.filter((_, i) => !times.spans[i]).map(({ cells }) => unbroken(inLine(cells)))
  const strip = Math.min(board.h * 0.07, w * 0.06, (board.h * 0.35) / Math.max(1, loose.length))
  const h = board.h - loose.length * strip
  loose.forEach((text, i) => {
    board.type(aside(board, text, strip * 0.55, strip * 0.85), 0, h + (i + 0.65) * strip, colors.ink, 'start', 'center')
    board.part({ x: 0, y: h + i * strip, w, h: strip }, false)
  })
  const [first, last] = [Math.min(...known.map(({ span }) => span.from)), Math.max(...known.map(({ span }) => span.to))]
  const items = known.map(({ row, span }) => ({ span, marked: row.marked, time: row.cells[column], ...said(row.cells, column) }))
  const long = Math.max(last - first, 1e-9)
  // A thick line in a small frame would take the words' room.
  const hair = Math.max(Math.min(line, Math.min(w, h) * 0.02), 1.5)
  const mark = Math.max(hair * 2, Math.min(w, h) * 0.012)
  const filled = fills(look, items.some(({ marked }) => marked))
  const fillOf = (marked: boolean) => (marked ? filled.marked : filled.plain)
  const block = (box: Box, marked: boolean, { from, to }: Span) => {
    // The lines of time stop at a bar that is only an outline; a moment is a mark, too slight to have one.
    const color = fillOf(marked) ?? (from === to ? colors.ink : undefined)
    board.rect(box, color ?? colors.ground)
    if (!color) board.edge(box, colors.ink, Math.max(line, 2))
  }
  const inside = (marked: boolean) => typeOn(fillOf(marked) ?? colors.ground, look)

  if (!down) {
    const axis = Math.min(h * 0.12, w * 0.035) * 1.6
    const step = (h - axis) / items.length
    const bar = step * 0.82
    const at = (time: number) => mark / 2 + ((time - first) / long) * (w - mark)
    const scale = ticks(first, last, times.kind, Math.max(2, Math.min(9, Math.floor(w / (axis * 1.9)))))
    scale.forEach((time) => {
      const x = at(time)
      board.rect({ x: x - hair / 2, y: 0, w: hair, h: h - axis * 0.75 }, colors.ink)
      const text = sayTime(time, times)
      const half = (longOf(voice, text, false) * axis * 0.42) / 2
      board.type({ text, main: false, aside: true, size: axis * 0.42 }, Math.min(w - half, Math.max(half, x)), h, colors.ink, 'center', 'end')
    })
    board.part({ x: 0, y: 0, w, h }, false)
    const placed = items.map((item, i) => {
      const box = { x: at(item.span.from), y: i * step + (step - bar) / 2, w: Math.max(0, at(item.span.to) - at(item.span.from)), h: bar }
      const moment = item.span.to === item.span.from
      if (moment) Object.assign(box, { x: at(item.span.from) - mark / 2, w: mark })
      const note = inLine([item.time, item.note])
      const set = stack(voice, item.name, note)
      const pad = Math.min(bar * 0.16, w * 0.02)
      const rooms = [{ side: 'in', room: moment ? 0 : box.w - 2 * pad }, { side: 'after', room: w - box.x - box.w - pad }, { side: 'before', room: box.x - pad }] as const
      const tall = (bar * 0.86) / set.high
      const best = rooms.find(({ room }) => room >= tall * set.long) ?? rooms.reduce((a, b) => (b.room > a.room ? b : a))
      return { ...item, box, note, set, pad, side: best.side, size: Math.min(tall, fit(best.room, [set.long])) }
    })
    const size = Math.min(Math.min(w, h) * MOST, ...placed.map((item) => item.size))
    placed.forEach(({ box, span, name, note, set, pad, side, marked }, i) => {
      const x = side === 'in' ? box.x + pad : side === 'after' ? box.x + box.w + pad : box.x - pad
      // The lines of time stop where type stands on them.
      if (side !== 'in') board.rect({ x: side === 'after' ? box.x + box.w : x - set.long * size - pad / 2, y: box.y, w: set.long * size + pad * 1.5, h: box.h }, colors.ground)
      block(box, marked, span)
      putStack(board, name, note, size, x, box.y + (box.h - set.high * size) / 2, side === 'in' ? inside(marked) : colors.ink, side === 'before' ? 'end' : 'start')
      board.part({ x: 0, y: i * step, w, h: step }, false)
    })
    return
  }

  const axisType = Math.min(h * 0.03, w * 0.045)
  const scale = ticks(first, last, times.kind, Math.max(2, Math.min(13, Math.floor(h / (axisType * 3.2)))))
  const axis = Math.max(...scale.map((time) => longOf(voice, sayTime(time, times), false))) * axisType + axisType * 0.8
  const gap = Math.min(w, h) * 0.012
  /** Everything in its column, when each has at least `room` of the time for its words. */
  const arrange = (room: number) => {
    const taken = items.map(({ span }) => ({ from: span.from, to: Math.max(span.to, span.from + room * long) }))
    const columns = sideBySide(taken)
    const wide = (w - axis + gap) / (Math.max(...columns) + 1) - gap
    const reach = Math.max(last, ...taken.map(({ to }) => to)) - first || 1
    const at = (time: number) => mark / 2 + ((time - first) / reach) * (h - mark)
    const placed = items.map((item, i) => {
      const y = at(item.span.from)
      const moment = item.span.to === item.span.from
      const box = { x: axis + columns[i] * (wide + gap), y: moment ? y - mark / 2 : y, w: wide, h: moment ? mark : at(item.span.to) - y }
      const next = Math.min(h, ...items.flatMap(({ span }, j) => (j !== i && columns[j] === columns[i] && span.from > item.span.from ? [at(span.from) - mark / 2] : [])))
      const note = inLine([item.time, item.note])
      const set = stack(voice, item.name, note)
      // In its block when there is room for it there, else under it, up to the next.
      const under = next - box.y - box.h
      const within = !moment && box.h >= under
      const pad = Math.max(0, Math.min(wide * 0.05, (within ? box.h : under) * 0.12))
      return { ...item, box, set, within, pad, note, size: Math.min(((within ? box.h : under) - 2 * pad) / set.high, fit(wide - 2 * pad, [set.long])) }
    })
    return { at, placed, size: Math.min(...placed.map((item) => item.size)) }
  }
  /** The largest type at which every name still starts beside its own block. */
  const beside = () => {
    const wide = (w - axis) * 0.16
    const pad = (w - axis) * 0.04
    const spot = (time: number) => mark / 2 + ((time - first) / long) * (h - mark)
    const own = items
      .map((item, typed) => {
        const moment = item.span.to === item.span.from
        const y = spot(item.span.from) - (moment ? mark / 2 : 0)
        const note = inLine([item.time, item.note])
        return { ...item, typed, note, set: stack(voice, item.name, note), box: { x: axis, y, w: wide, h: moment ? mark : spot(item.span.to) - y } }
      })
      .sort((a, b) => a.box.y - b.box.y)
    const most = Math.min(Math.min(w, h) * MOST, fit(w - axis - wide - pad, own.map(({ set }) => set.long)))
    for (let size = most; size > most * 0.2; size *= 0.97) {
      const gap = size * 0.55
      // From the foot up, how low each may start and leave the ones after it their room.
      const latest: number[] = []
      for (let i = own.length - 1; i >= 0; i -= 1) latest[i] = Math.min(h, (latest[i + 1] ?? h + gap) - gap) - own[i].set.high * size
      let free = 0
      const placed = own.map((item, i) => {
        const y = Math.max(free, Math.min(latest[i], item.box.y))
        free = y + item.set.high * size + gap
        return { ...item, y }
      })
      const holds = placed.every(({ y, box }, i) => y <= latest[i] + 0.01 && y + size / 2 >= box.y && y + size / 2 <= box.y + box.h)
      if (holds) return { size, wide, pad, spot, placed: placed.sort((a, b) => a.typed - b.typed) }
    }
    return undefined
  }
  // What is close in time stands side by side, as far as that makes the type larger.
  const { at, placed, size: largest } = [0, 0.03, 0.05, 0.08, 0.12, 0.18, 0.25].map(arrange).reduce((best, one) => (one.size > best.size * 1.02 ? one : best))
  // Blocks too low for their words stand in one slim column, each with its words beside it.
  const slim = Math.max(...sideBySide(items.map(({ span }) => span))) ? undefined : beside()
  const besides = slim && slim.size > Math.min(Math.min(w, h) * MOST, largest) * (placed.every(({ within }) => within) ? 1.25 : 0.6) ? slim : undefined
  scale.forEach((time) => {
    const y = besides ? besides.spot(time) : at(time)
    board.rect({ x: axis, y: y - hair / 2, w: besides ? besides.wide : w - axis, h: hair }, colors.ink)
    const half = axisType * 0.4
    board.type({ text: sayTime(time, times), main: false, aside: true, size: axisType }, 0, Math.min(h - half, Math.max(half, y)), colors.ink, 'start', 'center')
  })
  if (besides) {
    board.part({ x: 0, y: 0, w: axis + besides.wide, h }, true)
    besides.placed.forEach(({ box, y, name, note, set, span, marked }) => {
      block(box, marked, span)
      putStack(board, name, note, besides.size, box.x + box.w + besides.pad, y, colors.ink)
      board.part({ x: box.x + box.w, y, w: w - box.x - box.w, h: set.high * besides.size }, true)
    })
    return
  }
  board.part({ x: 0, y: 0, w, h }, true)
  const size = Math.min(Math.min(w, h) * MOST, largest)
  // One margin for all of them, so that the names stand under each other.
  const pad = Math.min(...placed.map((item) => item.pad))
  placed.forEach(({ box, span, name, note, set, within, marked }) => {
    if (!within) board.rect({ x: box.x, y: box.y + box.h, w: set.long * size + pad * 2, h: set.high * size + pad * 1.5 }, colors.ground)
    block(box, marked, span)
    putStack(board, name, note, size, box.x + (within ? pad : 0), within ? box.y + pad : box.y + box.h + pad, within ? inside(marked) : colors.ink)
    board.part({ ...box, h: within ? box.h : box.h + set.high * size + pad * 2 }, true)
  })
}

function bars(board: Board, { rows }: Rows) {
  const { w, h, look } = board
  const { voice, down, line, colors } = look
  const read = rows.map(({ cells, marked }) => {
    const named = nameAt(cells, -1)
    // What is measured is the first number after the name, before a name's own number.
    const after = (is: (cell: string) => boolean) => cells.findIndex((cell, i) => i > named && is(cell))
    const found = after(isAmount) >= 0 ? after(isAmount) : after((cell) => numberIn(unbroken(cell)) !== undefined)
    const at = found < 0 && cells.length === 1 && isAmount(cells[0]) ? 0 : found
    return { ...said(cells, at), value: cells[at] ?? '', amount: numberIn(unbroken(cells[at] ?? '')), marked }
  })
  // Without one number there is nothing to measure; what the rows say is still said, as a table's.
  if (read.every(({ amount }) => amount === undefined)) return table(board, { rows })
  const items = read.map((item) => ({ ...item, amount: item.amount ?? 0 }))
  const [low, top] = [Math.min(0, ...items.map(({ amount }) => amount)), Math.max(0, ...items.map(({ amount }) => amount))]
  const most = top - low || 1
  const filled = fills(look, items.some(({ marked }) => marked))
  const fill = (box: Box, marked: boolean) => {
    const color = marked ? filled.marked : filled.plain
    if (color) board.rect(box, color)
    else board.edge(box, colors.ink, Math.max(line, 2))
  }
  const names = items.map(({ name, note }) => stack(voice, name, note))
  const values = items.map(({ value }) => longOf(voice, value, true))
  const deep = Math.max(...items.map(({ value }) => highOf(value)))
  const base = Math.max(line, 0)
  if (!down) {
    const step = h / rows.length
    const bar = step * 0.78
    const high = Math.max(...names.map((set) => set.high))
    const long = Math.max(...names.map((set) => set.long))
    // The names and the numbers may take half of the width, so that the bars can still be told apart.
    const size = Math.min((bar * 0.8) / Math.max(deep, high), (w * 0.5) / (long + Math.max(...values) + 2 * GAP), Math.min(w, h) * MOST)
    const from = long ? (long + GAP) * size : 0
    const room = w - from - (Math.max(...values) + GAP) * size
    items.forEach(({ name, note, value, amount, marked }, i) => {
      const y = i * step + (step - bar) / 2
      putStack(board, name, note, size, 0, y + (bar - names[i].high * size) / 2, colors.ink)
      // Less than nothing goes the other way from the line of nothing.
      const long = Math.max(base, (Math.abs(amount) / most) * room)
      const zero = from + (-low / most) * room
      fill({ x: amount < 0 ? zero - long : zero, y, w: long, h: bar }, marked)
      board.type({ text: value, main: true, size }, zero + (amount < 0 ? 0 : long) + (GAP / 1.5) * size, y + bar / 2, colors.ink, 'start', 'center')
      board.part({ x: 0, y: i * step, w, h: step }, false)
    })
    if (low < 0) {
      board.rect({ x: from + (-low / most) * room - 1, y: 0, w: Math.max(2, line), h }, colors.ink)
      board.part({ x: 0, y: 0, w, h }, true)
    }
    return
  }
  const step = w / rows.length
  const bar = step * 0.82
  const high = Math.max(...names.map((set) => set.high))
  const size = Math.min(fit(bar, [...names.map((set) => set.long), ...values]), (h * 0.4) / (high + deep + 2 * GAP + HANG), Math.min(w, h) * MOST)
  // A g under a name's line, or a wide sign's edge, keeps inside the frame as well.
  const foot = h - (high ? (high + GAP + HANG) * size : 0)
  const room = foot - (deep + GAP) * size
  items.forEach(({ name, note, value, amount, marked }, i) => {
    const x = i * step + (step - bar) / 2
    const tall = Math.max(base, (Math.abs(amount) / most) * room)
    const zero = foot + (low / most) * room
    fill({ x, y: amount < 0 ? zero : zero - tall, w: bar, h: tall }, marked)
    board.type({ text: value, main: true, size }, x, zero - (amount < 0 ? 0 : tall) - GAP * size, colors.ink, 'start', 'end')
    putStack(board, name, note, size, x, foot + GAP * size, colors.ink)
    board.part({ x: i * step, y: 0, w: step, h }, true)
  })
  if (low < 0) {
    board.rect({ x: 0, y: foot + (low / most) * room - 1, w, h: Math.max(2, line) }, colors.ink)
    board.part({ x: 0, y: 0, w, h }, false)
  }
}

function lanes(board: Board, { rows }: Rows) {
  const { w, h, look } = board
  const { voice, down, solid, colors } = look
  const [length, step] = down ? [h, w / rows.length] : [w, h / rows.length]
  const line = Math.min(look.line, step * 0.15)
  // Its number or its first word stands at the start, what it is runs along it, and the rest stands at the far end.
  // A lane that runs down is narrow, so only short numbers stand upright in them: in all of them, or in none.
  const short = !down || rows.every(({ cells }) => cells.length < 2 || !isFigure(cells[0]) || cells[0].length <= 8)
  const items = rows.map(({ cells, marked }) => {
    const headed = cells.length > 1 && isFigure(cells[0]) && short
    return { lead: headed ? cells[0] : '', name: cells[headed ? 1 : 0] ?? '', rest: cells.slice(headed ? 2 : 1), marked }
  })
  const pad = Math.min(step * 0.2, length * 0.05)
  const leads = items.map(({ lead }) => longOf(voice, lead, true))
  // Across the lane a number is as wide as it is long when the lane runs down, and one line high when it does not.
  const big = Math.min(step * 0.62, fit(down ? step - 2 * pad : length * 0.3, leads), length * 0.2)
  const leadLong = Math.max(...leads) > 0 ? (down ? big : big * Math.max(...leads)) + pad : 0
  const two = (rest: string[]) => [rest.filter((_, i) => i % 2 === 0).join('  '), rest.filter((_, i) => i % 2).join('  ')]
  const most = Math.min(step * 0.62, ...items.map(({ name, rest }) => {
    const small = Math.max(...two(rest).map((text) => longOf(voice, text, false, down)), 0) * SMALL
    const deep = sum(two(rest).filter(Boolean).map(highOf))
    return Math.min((step * 0.8) / highOf(name), deep > 2 ? (step * 0.8) / (deep * SMALL * 1.25) : Infinity, fit(length - 2 * pad - leadLong - pad, [longOf(voice, name, true, down) + small]))
  }))
  const size = Math.min(most, Math.min(w, h) * MOST)
  const mark = markOf(look, colors.ground)
  const kept = items.some(({ marked }) => marked) ? [mark] : []
  // A colour that marks a lane is no other lane's.
  const cycle = [colors.ink, colors.accent, colors.secondary].filter((color, i, all) => ![...kept, ...all.slice(0, i)].some((other) => same(color, other)) && stands(color, colors.ground, look))
  items.forEach(({ lead, name, rest, marked }, i) => {
    const box = down ? { x: i * step, y: 0, w: step, h } : { x: 0, y: i * step, w, h: step }
    // Every other lane has a ground of its own, each in turn another colour.
    const own = solid && i % 2 === 0 ? cycle[(i / 2) % cycle.length] : undefined
    const under = marked ? mark : own
    if (under) board.rect(box, under)
    const color = under ? typeOn(under, look) : colors.ink
    const middle = (down ? box.x : box.y) + step / 2
    const put = (line: Line, along: number, across: number, ends = false) => {
      const [far, mid] = [ends ? 'end' : 'start', 'center'] as const
      if (down) board.type({ ...line, down: true }, across, along, color, mid, far)
      else board.type(line, along, across, color, far, mid)
    }
    if (down) board.type({ text: lead, main: true, size: big }, middle, pad, color, 'center', 'start')
    else board.type({ text: lead, main: true, size: big }, pad, middle, color, 'start', 'center')
    put({ text: name, main: true, size }, pad + leadLong, middle)
    const lines = two(rest).filter(Boolean)
    const highs = lines.map(highOf)
    lines.forEach((text, k) => {
      const off = (sum(highs.slice(0, k)) + highs[k] / 2 - sum(highs) / 2) * size * SMALL * 1.25
      put({ text, main: false, size: size * SMALL }, length - pad, middle + (down ? -off : off), true)
    })
    const between = i < rows.length - 1 && line > 0 && !solid
    if (between) board.rect(down ? { x: box.x + step - line / 2, y: 0, w: line, h } : { x: 0, y: box.y + step - line / 2, w, h: line }, colors.ink)
    board.part(down ? { ...box, w: step + line } : { ...box, h: step + line }, down)
  })
}

/** The columns that make the cells nearest to square, with the fewest left empty. */
export function columnsFor(count: number, w: number, h: number): number {
  let [best, least] = [1, Infinity]
  for (let columns = 1; columns <= count; columns += 1) {
    const deep = Math.ceil(count / columns)
    const off = Math.abs(Math.log((w / columns) / (h / deep) / 1.05)) + (columns * deep - count) / count
    if (off < least - 1e-9) [best, least] = [columns, off]
  }
  return best
}

function grid(board: Board, { rows }: Rows) {
  const { w, h, look } = board
  const { voice, down, solid, line, colors } = look
  const columns = columnsFor(rows.length, w, h)
  const deep = Math.ceil(rows.length / columns)
  const [cw, ch] = [w / columns, h / deep]
  const pad = Math.min(cw, ch) * 0.1
  const rest = Math.max(...rows.map(({ cells }) => cells.length - 1))
  const most = Math.max(...rows.map(({ cells }) => sum(cells.slice(1).map(highOf))))
  const small = Math.min(rest ? (ch * 0.42) / (Math.max(rest, most) * 1.25) : Infinity, fit(cw - 2 * pad, rows.flatMap(({ cells }) => cells.slice(1).map((text) => longOf(voice, text, false)))), Math.min(cw, ch) * 0.2)
  const big = Math.min((ch - 2 * pad - (rest ? Math.max(rest, most) * small * 1.25 + pad : 0)) / Math.max(...rows.map(({ cells }) => highOf(cells[0]))), fit(cw - 2 * pad, rows.map(({ cells }) => longOf(voice, cells[0], true))), ch * 0.5, rest ? small * LEADS : Infinity)
  const mark = markOf(look, colors.ground)
  // Where only the ink can mark a cell, the others leave it to it.
  const checked = solid && !(same(mark, colors.ink) && rows.some(({ marked }) => marked))
  rows.forEach(({ cells, marked }, i) => {
    const [column, row] = down ? [Math.floor(i / deep), i % deep] : [i % columns, Math.floor(i / columns)]
    const box = { x: column * cw, y: row * ch, w: cw, h: ch }
    const filled = marked || (checked && (column + row) % 2 === 0)
    const under = marked ? mark : colors.ink
    if (filled) board.rect(box, under)
    const color = filled ? typeOn(under, look) : colors.ink
    board.type({ text: cells[0], main: true, size: big }, box.x + pad, box.y + pad, color)
    cells.slice(1).forEach((text, k, all) => board.type({ text, main: false, size: small }, box.x + pad, box.y + ch - pad - sum(all.slice(k + 1).map(highOf)) * small * 1.25, color, 'start', 'end'))
    // A line between two cells, drawn once.
    if (line > 0 && !checked && column > 0) board.rect({ x: box.x - line / 2, y: box.y, w: line, h: ch }, colors.ink)
    if (line > 0 && !checked && row > 0) board.rect({ x: box.x, y: box.y - line / 2, w: cw, h: line }, colors.ink)
    board.part(box, down)
  })
}

const LAYOUTS: Record<Kind, (board: Board, rows: Rows) => void> = { table, timeline, bars, lanes, grid }

function draw(kind: Kind, rows: Rows, w: number, h: number, look: Look): Chart {
  const board = new Board(w, h, look)
  const said: Row[] = rows.rows
  const head = kind === 'table' ? undefined : rows.head && unbroken(inLine(rows.head))
  if (head) {
    // Only a table has columns for its headings to stand over; elsewhere they are one line above it all.
    const least = Math.min(h * 0.09, w * 0.06)
    const line = aside(board, head, least * 0.55)
    const strip = Math.max(least, line.size * highOf(line.text) + least * 0.45)
    board.type(line, 0, 0, look.colors.ink)
    board.part({ x: 0, y: 0, w, h: strip }, false)
    board.top = strip
    board.h = h - strip
  }
  if (said.length) LAYOUTS[kind](board, head ? { rows: said } : rows)
  return board.done()
}

/** A cell shorter than this, in sizes of its type, stays on one line. */
const LONG = 14
/** How long the lines of a broken cell are tried at, in sizes of its type. */
const BREAKS = [24, 17, 12, 8]

export function drawChart(kind: Kind, typed: Rows, w: number, h: number, look: Look): Chart {
  // Only bars take a number out of a line of words.
  const split = kind === 'bars' ? withAmounts(typed.rows.map(({ cells }) => cells)) : undefined
  const rows = split ? { ...typed, rows: typed.rows.map((row, i) => ({ ...row, cells: split[i] })) } : typed
  const flat = draw(kind, rows, w, h, look)
  if (!rows.rows.length || flat.words >= Math.min(w, h) * LITTLE) return flat
  const broken = (cells: string[], most: number) => cells.map((cell) => (isFigure(cell) || longOf(look.voice, cell, false) < LONG ? cell : breakCell(look.voice, cell, false, most)))
  return BREAKS.map((most) => draw(kind, { ...rows, head: rows.head && broken(rows.head, most), rows: rows.rows.map((row) => ({ ...row, cells: broken(row.cells, most) })) }, w, h, look))
    .filter(({ over }) => over <= flat.over + 0.5)
    .reduce((best, one) => (one.words > best.words * 1.15 ? one : best), flat)
}
