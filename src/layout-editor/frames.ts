import { frameRect, type PageGrid, type Rect } from '../page/grid'
import type { Frame, ResolvedElement } from '../page/types'
import { shapeFrame } from '../shape/shape'

/*
 * What a hand does to a frame. On the grid every move and edge lands on whole columns and rows; a free
 * frame (canvas px) moves by whole px. Pure, so the gestures are tested without a browser.
 */

export interface Point {
  x: number
  y: number
}

/** The edges a handle moves: -1 the start, 1 the end, 0 neither. */
export interface Handle {
  x: -1 | 0 | 1
  y: -1 | 0 | 1
}

export const HANDLES: Handle[] = [-1, 0, 1].flatMap((y) => [-1, 0, 1].map((x) => ({ x, y }) as Handle)).filter(({ x, y }) => x || y)
/** The least width and height of a free frame. */
const LEAST = 8
/** The least columns and rows of a block worth putting something new in. */
const LEAST_ROOM = 2

export const onGrid = (frame: Frame): frame is Extract<Frame, { columns: unknown }> => 'columns' in frame

/** Where an element stands without a hand's frame; undefined for a picture lying on the whole page and for text in the whole type area. */
export const ownFrame = (element: ResolvedElement): Frame | undefined => element.frame ?? (element.kind === 'shape' ? shapeFrame(element.shape.box) : undefined)

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

/** Columns or rows of the grid as one axis. */
function axis(grid: PageGrid, along: 'x' | 'y') {
  const x = along === 'x'
  const size = x ? grid.cell.w : grid.cell.h
  return { start: x ? grid.area.x : grid.area.y, size, step: size + grid.gutter, count: x ? grid.columns : grid.rows }
}

/** The column or row a point lies in, half of each gutter included; a point off the grid takes the nearest. */
function trackAt(grid: PageGrid, along: 'x' | 'y', at: number) {
  const { start, step, count } = axis(grid, along)
  return clamp(Math.floor((at - start + grid.gutter / 2) / step) + 1, 1, count)
}

/** The frame drawn from one point to another: every column and row it touches. */
export function drawFrame(grid: PageGrid, from: Point, to: Point): Frame {
  const span = (along: 'x' | 'y'): [number, number] => {
    const [a, b] = [trackAt(grid, along, from[along]), trackAt(grid, along, to[along])]
    return [Math.min(a, b), Math.max(a, b)]
  }
  return { columns: span('x'), rows: span('y') }
}

/** A frame of so many columns and rows from the cell under a point, moved in where the grid ends. */
export function frameAt(grid: PageGrid, at: Point, columns: number, rows: number): Frame {
  const span = (along: 'x' | 'y', wanted: number): [number, number] => {
    const { count } = axis(grid, along)
    const taken = Math.min(wanted, count)
    const first = Math.min(trackAt(grid, along, at[along]), count - taken + 1)
    return [first, first + taken - 1]
  }
  return { columns: span('x', columns), rows: span('y', rows) }
}

/** Two lengths on one axis overlap; without a gutter neighbours share an edge, give or take the rounding. */
const meet = (a: number, long: number, b: number, wide: number) => Math.min(a + long, b + wide) - Math.max(a, b) > 1e-6

/**
 * The largest block of whole cells no box touches: where something new goes. The higher of two equal blocks,
 * then the one nearer the start. A full page gives the middle of the grid, over what is there.
 */
export function roomFor(grid: PageGrid, taken: Rect[]): Frame {
  const { columns, rows } = grid
  const free = Array.from({ length: rows }, (_, row) =>
    Array.from({ length: columns }, (_, column) => {
      const cell = frameRect(grid, { columns: [column + 1, column + 1], rows: [row + 1, row + 1] })
      return !taken.some(({ x, y, w, h }) => meet(x, w, cell.x, cell.w) && meet(y, h, cell.y, cell.h))
    }),
  )
  let best: { area: number; frame: Frame } | undefined
  for (let top = 0; top < rows; top += 1)
    for (let left = 0; left < columns; left += 1) {
      let right = columns
      for (let bottom = top; bottom < rows; bottom += 1) {
        const stop = free[bottom].indexOf(false, left)
        right = Math.min(right, stop < 0 ? columns : stop)
        const [wide, high] = [right - left, bottom - top + 1]
        if (!wide) break
        if (Math.min(wide, high) >= Math.min(LEAST_ROOM, columns, rows) && wide * high > (best?.area ?? 0)) best = { area: wide * high, frame: { columns: [left + 1, right], rows: [top + 1, bottom + 1] } }
      }
    }
  if (best) return best.frame
  const middle = (count: number): [number, number] => {
    const span = Math.ceil(count / 2)
    const first = Math.floor((count - span) / 2) + 1
    return [first, first + span - 1]
  }
  return { columns: middle(columns), rows: middle(rows) }
}

/** The grid frame nearest to a box. */
export function snapFrame(grid: PageGrid, rect: Rect): Frame {
  const span = (along: 'x' | 'y', at: number, length: number): [number, number] => {
    const { start, step, count } = axis(grid, along)
    const taken = clamp(Math.round((length + grid.gutter) / step), 1, count)
    const first = clamp(Math.round((at - start) / step) + 1, 1, count - taken + 1)
    return [first, first + taken - 1]
  }
  return { columns: span('x', rect.x, rect.w), rows: span('y', rect.y, rect.h) }
}

/** The same box in canvas px, off the grid. */
export function freeFrame(grid: PageGrid, frame: Frame): Frame {
  const { x, y, w, h } = frameRect(grid, frame)
  return { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) }
}

/** The frame moved by a drag. */
export function moveFrame(grid: PageGrid, frame: Frame, by: Point): Frame {
  if (!onGrid(frame)) return { ...frame, x: Math.round(frame.x + by.x), y: Math.round(frame.y + by.y) }
  const move = (along: 'x' | 'y', [from, to]: [number, number]): [number, number] => {
    const { step, count } = axis(grid, along)
    const shift = clamp(Math.round(by[along] / step), 1 - from, count - to)
    return [from + shift, to + shift]
  }
  return { columns: move('x', frame.columns), rows: move('y', frame.rows) }
}

/** A distance changed by a drag: by whole columns and rows, or by whole px when free. Unlike a frame it may leave the page, which is where things enter from. */
export function shiftBy(grid: PageGrid, shift: Point, by: Point, free: boolean): Point {
  const along = (key: 'x' | 'y') => {
    const step = free ? 1 : axis(grid, key).step
    return Math.round(shift[key] + Math.round(by[key] / step) * step)
  }
  return { x: along('x'), y: along('y') }
}

/** A scale after a hand on the frame went from one point to another about its centre, in whole percent. */
export function scaleBy(scale: number, centre: Point, from: Point, to: Point): number {
  const reach = (p: Point) => Math.hypot(p.x - centre.x, p.y - centre.y)
  return Math.round(((scale || 0.01) * reach(to) * 100) / Math.max(1, reach(from))) / 100
}

/** The frame with one or two of its edges moved by a drag; the opposite edges stay. */
export function resizeFrame(grid: PageGrid, frame: Frame, handle: Handle, by: Point): Frame {
  if (!onGrid(frame)) {
    const next = { ...frame }
    if (handle.x > 0) next.w = Math.max(LEAST, Math.round(frame.w + by.x))
    if (handle.y > 0) next.h = Math.max(LEAST, Math.round(frame.h + by.y))
    if (handle.x < 0) next.w = Math.max(LEAST, Math.round(frame.w - by.x))
    if (handle.y < 0) next.h = Math.max(LEAST, Math.round(frame.h - by.y))
    if (handle.x < 0) next.x = frame.x + frame.w - next.w
    if (handle.y < 0) next.y = frame.y + frame.h - next.h
    return next
  }
  const move = (along: 'x' | 'y', edge: -1 | 0 | 1, [from, to]: [number, number]): [number, number] => {
    const { step, count } = axis(grid, along)
    const shift = Math.round(by[along] / step)
    if (edge > 0) return [from, clamp(to + shift, from, count)]
    if (edge < 0) return [clamp(from + shift, 1, to), to]
    return [from, to]
  }
  return { columns: move('x', handle.x, frame.columns), rows: move('y', handle.y, frame.rows) }
}

/** A frame that still fits after the grid lost columns or rows. */
export function fitFrame(grid: PageGrid, frame: Frame): Frame {
  if (!onGrid(frame)) return frame
  const fit = ([from, to]: [number, number], count: number): [number, number] => {
    const last = Math.min(to, count)
    return [Math.max(1, Math.min(from, last)), last]
  }
  return { columns: fit(frame.columns, grid.columns), rows: fit(frame.rows, grid.rows) }
}

/** A drag seen along the axes of a frame turned by `degrees`. */
export function turnBack({ x, y }: Point, degrees: number): Point {
  const turn = (-degrees * Math.PI) / 180
  return { x: x * Math.cos(turn) - y * Math.sin(turn), y: x * Math.sin(turn) + y * Math.cos(turn) }
}

/** The angle after the rotation handle went from one point to another about a centre: steps of 15°, or whole degrees when free. From -180 to 180. */
export function turnBy(rotate: number, centre: Point, from: Point, to: Point, free: boolean): number {
  const angle = (p: Point) => (Math.atan2(p.y - centre.y, p.x - centre.x) * 180) / Math.PI
  const step = free ? 1 : 15
  const next = Math.round((rotate + angle(to) - angle(from)) / step) * step
  return ((((next + 180) % 360) + 360) % 360) - 180 || 0
}

/** Whether a point is on a box turned about a centre. */
export function hits(rect: Rect, centre: Point, rotate: number, point: Point): boolean {
  const local = turnBack({ x: point.x - centre.x, y: point.y - centre.y }, rotate)
  const [x, y] = [local.x + centre.x, local.y + centre.y]
  return x >= rect.x && x <= rect.x + rect.w && y >= rect.y && y <= rect.y + rect.h
}
