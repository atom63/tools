import { contrast, fmt, readable, type Box } from '../pieces/draw'
import { TypeDrawer } from '../layout/type/setter'
import { isFigure, numberIn, readTimes, sayTime, sideBySide, ticks, type Row, type Rows, type Span } from './rows'
import { longOf, setLine, type Line, type Voice } from './type'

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
  solid: boolean
  /** How thick a line is, px; 0 = none. */
  line: number
  /** The type's share of the largest that fits. */
  size: number
  /** How much of it has been drawn, 0 to 1. */
  grow: number
  colors: { ground: string; ink: string; accent: string; secondary: string }
}

/** The small voice beside the large one, and the room between them, shares of the large size. */
const SMALL = 0.5
const GAP = 0.45
/** The least room between two columns of a table. */
const COLUMN = 0.7
/** A note under its name, and the room between them, shares of the name's size. */
const NOTE = 0.62
const UNDER = 0.22
/** The type may not be so large that a short list looks like a title: a share of the frame's short side. */
const MOST = 0.3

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
  /** The px that the type runs past the frame. */
  over: number
}

class Board {
  readonly drawer = new TypeDrawer()
  readonly parts: Part[] = []
  smallest = Infinity
  over = 0
  private body = ''

  constructor(readonly w: number, readonly h: number, readonly look: Look) {}

  type(line: Line, x: number, y: number, color: string, align: 'start' | 'center' | 'end' = 'start', anchor: 'start' | 'center' | 'end' = 'start') {
    const set = setLine(this.look.voice, line, x, y, align, anchor)
    if (!set) return
    this.smallest = Math.min(this.smallest, line.size)
    const { box } = set
    this.over = Math.max(this.over, -box.x, -box.y, box.x + box.w - this.w, box.y + box.h - this.h)
    this.body += set.runs.map((run) => this.drawer.draw(run, color)).join('')
  }

  rect({ x, y, w, h }: Box, fill: string) {
    if (w > 0 && h > 0) this.body += `<rect x="${fmt(x)}" y="${fmt(y)}" width="${fmt(w)}" height="${fmt(h)}" fill="${fill}" />`
  }

  /** A box's edge, inside it. */
  edge({ x, y, w, h }: Box, color: string, line = this.look.line) {
    const by = Math.min(line, w, h)
    if (by > 0) this.body += `<rect x="${fmt(x + by / 2)}" y="${fmt(y + by / 2)}" width="${fmt(Math.max(0, w - by))}" height="${fmt(Math.max(0, h - by))}" fill="none" stroke="${color}" stroke-width="${fmt(by)}" />`
  }

  /** Ends a part of the chart: what was drawn since the last one. */
  part(box: Box, down: boolean) {
    this.parts.push({ box, down, body: this.body })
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
    return { defs: this.drawer.defsSvg() + clips, body, smallest: Number.isFinite(this.smallest) ? this.smallest : 0, over: this.over }
  }
}

const sum = (values: number[]) => values.reduce((all, value) => all + value, 0)
/** How many times a length holds the longest of these; no limit when they are empty. */
const fit = (room: number, longs: number[]) => {
  const long = Math.max(0, ...longs)
  return long > 0 ? Math.max(0, room) / long : Infinity
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

/** The ground of a marked row on `ground`: the accent where that is a colour of its own, else the row is turned round. */
const markOf = ({ colors: { ink, accent, ground: paper } }: Look, ground: string) => (!same(accent, ink) && !same(accent, ground) ? accent : same(ink, ground) ? paper : ink)

/** How bars are filled. When they are solid a marked one needs a colour that is not theirs: the accent, else theirs is the second colour, else they are only outlined. */
function fills({ solid, colors: { ink, accent, secondary, ground } }: Look, anyMarked: boolean): { plain?: string; marked: string } {
  const own = (color: string) => contrast(color, ink) >= 1.6 && contrast(color, ground) >= 1.3
  if (!solid) return { marked: same(accent, ground) ? ink : accent }
  if (own(accent)) return { plain: ink, marked: accent }
  if (!anyMarked) return { plain: ink, marked: ink }
  return own(secondary) ? { plain: secondary, marked: ink } : { marked: ink }
}

/** The columns' own words in one small line. */
const inLine = (cells: string[]) => cells.filter(Boolean).join(' · ')

const typeOn = (ground: string, { colors: { ink, ground: paper } }: Look) => readable(ground, [ink, paper])

function table(board: Board, { head, rows }: Rows) {
  const { w, h, look } = board
  const { voice, line, solid } = look
  const all = [...(head ? [head] : []), ...rows.map(({ cells }) => cells)]
  const columns = Array.from({ length: Math.max(...all.map((cells) => cells.length)) }, (_, i) => i)
  // The column that is read first: the first one that says more than a number.
  const lead = Math.max(0, columns.findIndex((i) => !rows.every(({ cells }) => !cells[i] || isFigure(cells[i]))))
  const figures = columns.map((i) => i !== lead && rows.every(({ cells }) => !cells[i] || isFigure(cells[i])))
  const banded = solid || rows.some(({ marked }) => marked)
  // A row with a ground needs room at its ends; bare ones stand on the frame's own edges.
  const pad = banded ? GAP : 0
  const headed = head ? 0.7 : 0
  const step = h / (rows.length + headed)
  const tall = Math.min((step - line) * 0.6, Math.min(w, h) * MOST)
  const wide = (small: number) => columns.map((i) => Math.max(...rows.map(({ cells }) => longOf(voice, cells[i] ?? '', i === lead) * (i === lead ? 1 : small)), head?.[i] ? longOf(voice, head[i], false) * small : 0))
  const fits = (long: number[]) => w / (sum(long) + COLUMN * (columns.length - 1) + 2 * pad)
  // Where the rows leave width over, the small columns are set larger and not only further apart.
  const small = [0.72, 0.64, 0.56].find((share) => fits(wide(share)) >= tall * 1.25) ?? SMALL
  const long = wide(small)
  const size = look.size * Math.min(tall, fits(long))
  const spare = (w - size * (sum(long) + 2 * pad)) / Math.max(1, columns.length - 1)
  const from = columns.map((i) => size * (pad + sum(long.slice(0, i))) + spare * i)
  const ground = solid ? look.colors.ink : look.colors.ground
  const say = (cells: string[], middle: number, color: string, heading: boolean) =>
    cells.forEach((text, i) => {
      // Numbers stand under each other by their last figure, and the last column by the frame's edge.
      const ends = columns.length > 1 && (figures[i] || i === columns.length - 1) && i > 0
      const main = i === lead && !heading
      board.type({ text, main, size: size * (main ? 1 : small) }, ends ? from[i] + long[i] * size : from[i], middle, color, ends ? 'end' : 'start', 'center')
    })
  const put = (cells: string[], y: number, high: number, marked: boolean, heading: boolean, last: boolean) => {
    const box = { x: 0, y, w, h: high }
    const under = marked ? markOf(look, ground) : ground
    if (solid || marked) board.rect(box, under)
    say(cells, y + (high - (last ? 0 : line)) / 2, typeOn(under, look), heading)
    if (!last) board.rect({ x: 0, y: y + high - line, w, h: line }, typeOn(ground, look))
    board.part(box, false)
  }
  if (head) put(head, 0, headed * step, false, true, false)
  rows.forEach(({ cells, marked }, i) => put(cells, (headed + i) * step, step, marked, false, i === rows.length - 1))
}

/** A row without its time or number: what it is, and the rest of it in one line. */
const said = (cells: string[], without: number) => {
  const rest = cells.filter((_, i) => i !== without)
  return { name: rest[0] ?? '', note: inLine(rest.slice(1)) }
}

/** Name over note, in sizes of the name: how high they are, and how long. */
const stack = (voice: Voice, name: string, note: string) => ({ high: (name ? 1 : 0) + (note ? NOTE + (name ? UNDER : 0) : 0), long: Math.max(longOf(voice, name, true), longOf(voice, note, false) * NOTE) })

function putStack(board: Board, name: string, note: string, size: number, x: number, y: number, color: string, align: 'start' | 'center' | 'end' = 'start') {
  board.type({ text: name, main: true, size }, x, y + size / 2, color, align, 'center')
  if (note) board.type({ text: note, main: false, size: size * NOTE }, x, y + size * (stack(board.look.voice, name, note).high - NOTE / 2), color, align, 'center')
}

function timeline(board: Board, { rows }: Rows) {
  const { w, h, look } = board
  const { voice, down, line, colors } = look
  const times = readTimes(rows.map(({ cells }) => cells[0]))
  const known = rows.flatMap((row, i) => (times.spans[i] ? [{ row, span: times.spans[i] as Span }] : []))
  // Without a time a row has no place on a line of time; its words are still said, as a table's.
  if (!known.length) return table(board, { rows })
  const [first, last] = [Math.min(...known.map(({ span }) => span.from)), Math.max(...known.map(({ span }) => span.to))]
  const items = known.map(({ row, span }) => ({ span, marked: row.marked, time: row.cells[0], ...said(row.cells, 0) }))
  const long = Math.max(last - first, 1e-9)
  const hair = Math.max(line, 1.5)
  const mark = Math.max(line * 2, Math.min(w, h) * 0.012)
  const filled = fills(look, items.some(({ marked }) => marked))
  const fillOf = (marked: boolean) => (marked ? filled.marked : filled.plain)
  const block = (box: Box, marked: boolean) => {
    // The lines of time stop at a bar that is only an outline.
    board.rect(box, fillOf(marked) ?? colors.ground)
    if (!fillOf(marked)) board.edge(box, colors.ink, Math.max(line, 2))
  }
  const inside = (marked: boolean) => typeOn(fillOf(marked) ?? colors.ground, look)

  if (!down) {
    const axis = Math.min(h * 0.12, w * 0.035) * 1.6
    const step = (h - axis) / rows.length
    const bar = step * 0.82
    const at = (time: number) => mark / 2 + ((time - first) / long) * (w - mark)
    const scale = ticks(first, last, times.clock, Math.max(2, Math.min(9, Math.floor(w / (axis * 1.9)))))
    scale.forEach((time) => {
      const x = at(time)
      board.rect({ x: x - hair / 2, y: 0, w: hair, h: h - axis * 0.75 }, colors.ink)
      const text = sayTime(time, times)
      const half = (longOf(voice, text, false) * axis * 0.42) / 2
      board.type({ text, main: false, size: axis * 0.42 }, Math.min(w - half, Math.max(half, x)), h, colors.ink, 'center', 'end')
    })
    board.part({ x: 0, y: 0, w, h }, false)
    const placed = items.map((item, i) => {
      const box = { x: at(item.span.from), y: i * step + (step - bar) / 2, w: Math.max(0, at(item.span.to) - at(item.span.from)), h: bar }
      const moment = item.span.to === item.span.from
      if (moment) Object.assign(box, { x: at(item.span.from) - mark / 2, w: mark })
      const note = inLine([item.time, item.note])
      const set = stack(voice, item.name, note)
      const pad = bar * 0.16
      const rooms = [{ side: 'in', room: moment ? 0 : box.w - 2 * pad }, { side: 'after', room: w - box.x - box.w - pad }, { side: 'before', room: box.x - pad }] as const
      const tall = (bar * 0.86) / set.high
      const best = rooms.find(({ room }) => room >= tall * set.long) ?? rooms.reduce((a, b) => (b.room > a.room ? b : a))
      return { ...item, box, note, set, pad, side: best.side, size: Math.min(tall, fit(best.room, [set.long])) }
    })
    const size = look.size * Math.min(Math.min(w, h) * MOST, ...placed.map((item) => item.size))
    placed.forEach(({ box, name, note, set, pad, side, marked }, i) => {
      const x = side === 'in' ? box.x + pad : side === 'after' ? box.x + box.w + pad : box.x - pad
      // The lines of time stop where type stands on them.
      if (side !== 'in') board.rect({ x: side === 'after' ? box.x + box.w : x - set.long * size - pad / 2, y: box.y, w: set.long * size + pad * 1.5, h: box.h }, colors.ground)
      block(box, marked)
      putStack(board, name, note, size, x, box.y + (box.h - set.high * size) / 2, side === 'in' ? inside(marked) : colors.ink, side === 'before' ? 'end' : 'start')
      board.part({ x: 0, y: i * step, w, h: step }, false)
    })
    return
  }

  const columns = sideBySide(items.map(({ span }) => span))
  const count = Math.max(...columns) + 1
  const axisType = Math.min(h * 0.03, w * 0.045)
  const scale = ticks(first, last, times.clock, Math.max(2, Math.min(13, Math.floor(h / (axisType * 3.2)))))
  const axis = Math.max(...scale.map((time) => longOf(voice, sayTime(time, times), false))) * axisType + axisType * 0.8
  // A moment at the very end still needs room for its words under it.
  const tail = items.some(({ span }) => span.from > last - long * 0.06) ? h * 0.1 : 0
  const at = (time: number) => mark / 2 + ((time - first) / long) * (h - mark - tail)
  const gap = Math.min(w, h) * 0.012
  const wide = (w - axis + gap) / count - gap
  scale.forEach((time) => {
    const y = at(time)
    board.rect({ x: axis, y: y - hair / 2, w: w - axis, h: hair }, colors.ink)
    const half = axisType * 0.4
    board.type({ text: sayTime(time, times), main: false, size: axisType }, 0, Math.min(h - half, Math.max(half, y)), colors.ink, 'start', 'center')
  })
  board.part({ x: 0, y: 0, w, h }, true)
  const placed = items.map((item, i) => {
    const y = at(item.span.from)
    const high = at(item.span.to) - y
    const moment = item.span.to === item.span.from
    const box = { x: axis + columns[i] * (wide + gap), y: moment ? y - mark / 2 : y, w: wide, h: moment ? mark : high }
    const next = Math.min(h, ...items.flatMap(({ span }, j) => (j !== i && columns[j] === columns[i] && span.from > item.span.from ? [at(span.from) - mark / 2] : [])))
    const set = stack(voice, item.name, inLine([item.time, item.note]))
    // In its block when there is room for it there, else under it, up to the next.
    const under = next - box.y - box.h
    const within = !moment && box.h >= under
    const pad = Math.min(wide * 0.05, (within ? box.h : under) * 0.12)
    return { ...item, box, set, within, pad, note: inLine([item.time, item.note]), size: Math.min(((within ? box.h : under) - 2 * pad) / set.high, fit(wide - 2 * pad, [set.long])) }
  })
  const size = look.size * Math.min(Math.min(w, h) * MOST, ...placed.map((item) => item.size))
  // One margin for all of them, so that the names stand under each other.
  const pad = Math.min(...placed.map((item) => item.pad))
  placed.forEach(({ box, name, note, set, within, marked }) => {
    if (!within) board.rect({ x: box.x, y: box.y + box.h, w: set.long * size + pad * 2, h: set.high * size + pad * 1.5 }, colors.ground)
    block(box, marked)
    putStack(board, name, note, size, box.x + (within ? pad : 0), within ? box.y + pad : box.y + box.h + pad, within ? inside(marked) : colors.ink)
    board.part({ ...box, h: within ? box.h : box.h + set.high * size + pad * 2 }, true)
  })
}

function bars(board: Board, { rows }: Rows) {
  const { w, h, look } = board
  const { voice, down, line, colors } = look
  const items = rows.map(({ cells, marked }) => {
    // A list that is numbered has its names in the second column; what is measured is the first number after the name.
    const named = cells.length > 2 && isFigure(cells[0]) && numberIn(cells[1]) === undefined ? 1 : 0
    const found = cells.findIndex((cell, i) => i > named && numberIn(cell) !== undefined)
    const at = found < 0 && cells.length === 1 && numberIn(cells[0]) !== undefined ? 0 : found
    const others = cells.filter((_, i) => i !== at && i !== named)
    return { name: at === named ? '' : cells[named], note: inLine(others), value: cells[at] ?? '', amount: Math.max(0, numberIn(cells[at]) ?? 0), marked }
  })
  const most = Math.max(...items.map(({ amount }) => amount)) || 1
  const filled = fills(look, items.some(({ marked }) => marked))
  const fill = (box: Box, marked: boolean) => {
    const color = marked ? filled.marked : filled.plain
    if (color) board.rect(box, color)
    else board.edge(box, colors.ink, Math.max(line, 2))
  }
  const names = items.map(({ name, note }) => stack(voice, name, note))
  const values = items.map(({ value }) => longOf(voice, value, true))
  const base = Math.max(line, 0)
  if (!down) {
    const step = h / rows.length
    const bar = step * 0.78
    const high = Math.max(...names.map((set) => set.high))
    const long = Math.max(...names.map((set) => set.long))
    // The names and the numbers may take half of the width, so that the bars can still be told apart.
    const size = look.size * Math.min((bar * 0.8) / Math.max(1, high), (w * 0.5) / (long + Math.max(...values) + 2 * GAP), Math.min(w, h) * MOST)
    const from = long ? (long + GAP) * size : 0
    const room = w - from - (Math.max(...values) + GAP) * size
    items.forEach(({ name, note, value, amount, marked }, i) => {
      const y = i * step + (step - bar) / 2
      putStack(board, name, note, size, 0, y + (bar - names[i].high * size) / 2, colors.ink)
      const box = { x: from, y, w: Math.max(base, (amount / most) * room), h: bar }
      fill(box, marked)
      board.type({ text: value, main: true, size }, box.x + box.w + (GAP / 1.5) * size, y + bar / 2, colors.ink, 'start', 'center')
      board.part({ x: 0, y: i * step, w, h: step }, false)
    })
    return
  }
  const step = w / rows.length
  const bar = step * 0.82
  const high = Math.max(...names.map((set) => set.high))
  const size = look.size * Math.min(fit(bar, [...names.map((set) => set.long), ...values]), (h * 0.4) / (high + 1 + 2 * GAP), Math.min(w, h) * MOST)
  const foot = h - (high ? (high + GAP) * size : 0)
  const room = foot - (1 + GAP) * size
  items.forEach(({ name, note, value, amount, marked }, i) => {
    const x = i * step + (step - bar) / 2
    const tall = Math.max(base, (amount / most) * room)
    fill({ x, y: foot - tall, w: bar, h: tall }, marked)
    board.type({ text: value, main: true, size }, x, foot - tall - GAP * size, colors.ink, 'start', 'end')
    putStack(board, name, note, size, x, foot + GAP * size, colors.ink)
    board.part({ x: i * step, y: 0, w: step, h }, true)
  })
}

function lanes(board: Board, { rows }: Rows) {
  const { w, h, look } = board
  const { voice, down, solid, line, colors } = look
  const [length, step] = down ? [h, w / rows.length] : [w, h / rows.length]
  // Its number or its first word stands at the start, what it is runs along it, and the rest stands at the far end.
  const items = rows.map(({ cells, marked }) => {
    const headed = cells.length > 1 && isFigure(cells[0])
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
    return fit(length - 2 * pad - leadLong - pad, [longOf(voice, name, true, down) + small])
  }))
  const size = look.size * Math.min(most, Math.min(w, h) * MOST)
  const mark = markOf(look, colors.ground)
  const kept = items.some(({ marked }) => marked) ? [mark] : []
  // A colour that marks a lane is no other lane's.
  const cycle = [colors.ink, colors.accent, colors.secondary].filter((color, i, all) => ![colors.ground, ...kept, ...all.slice(0, i)].some((other) => same(color, other)))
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
    if (down) board.type({ text: lead, main: true, size: big * look.size }, middle, pad, color, 'center', 'start')
    else board.type({ text: lead, main: true, size: big * look.size }, pad, middle, color, 'start', 'center')
    put({ text: name, main: true, size }, pad + leadLong, middle)
    const lines = two(rest).filter(Boolean)
    lines.forEach((text, k) => {
      const off = (k - (lines.length - 1) / 2) * size * SMALL * 1.25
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
  const small = look.size * Math.min(rest ? (ch * 0.42) / (rest * 1.25) : Infinity, fit(cw - 2 * pad, rows.flatMap(({ cells }) => cells.slice(1).map((text) => longOf(voice, text, false)))), Math.min(cw, ch) * 0.16)
  const big = look.size * Math.min(ch - 2 * pad - (rest ? rest * small * 1.25 + pad : 0), fit(cw - 2 * pad, rows.map(({ cells }) => longOf(voice, cells[0], true))), ch * 0.5)
  rows.forEach(({ cells, marked }, i) => {
    const [column, row] = down ? [Math.floor(i / deep), i % deep] : [i % columns, Math.floor(i / columns)]
    const box = { x: column * cw, y: row * ch, w: cw, h: ch }
    const filled = marked || (solid && (column + row) % 2 === 0)
    const under = marked ? markOf(look, solid ? colors.ink : colors.ground) : colors.ink
    if (filled) board.rect(box, under)
    const color = filled ? typeOn(under, look) : colors.ink
    board.type({ text: cells[0], main: true, size: big }, box.x + pad, box.y + pad, color)
    cells.slice(1).forEach((text, k, all) => board.type({ text, main: false, size: small }, box.x + pad, box.y + ch - pad - (all.length - 1 - k) * small * 1.25, color, 'start', 'end'))
    // A line between two cells, drawn once.
    if (line > 0 && !solid && column > 0) board.rect({ x: box.x - line / 2, y: box.y, w: line, h: ch }, colors.ink)
    if (line > 0 && !solid && row > 0) board.rect({ x: box.x, y: box.y - line / 2, w: cw, h: line }, colors.ink)
    board.part(box, down)
  })
}

const LAYOUTS: Record<Kind, (board: Board, rows: Rows) => void> = { table, timeline, bars, lanes, grid }

export function drawChart(kind: Kind, rows: Rows, w: number, h: number, look: Look): Chart {
  const board = new Board(w, h, look)
  const said: Row[] = rows.rows
  if (said.length) LAYOUTS[kind](board, rows)
  return board.done()
}
