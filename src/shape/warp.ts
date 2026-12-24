import type { ResolvedShape } from '../page/types'
import { parsePath, pathBounds, writePath, type PathPoint, type Segment } from './path'

/*
 * A shape pulled by the corners of its box. Everything between them follows evenly, so a box can lean, stretch,
 * narrow like a floor going away, or close onto one of its edges. The shape is written again, not its picture, so
 * its edges stay sharp and text over it still turns colour where it lies.
 */

/** How far each corner is from where it rests, in widths and heights of the box: the top start and end, then the bottom end and start. */
export type Corners = readonly [PathPoint, PathPoint, PathPoint, PathPoint]
export const CORNER_COUNT = 4
const HOME: PathPoint = { x: 0, y: 0 }
export const FLAT: Corners = [HOME, HOME, HOME, HOME]
/** Where the corners rest in the box, in the order they are listed. */
export const CORNERS = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }] as const

/** The edges a shape closes onto and opens from. */
export const EDGES = ['left', 'right', 'top', 'bottom'] as const
export type Edge = (typeof EDGES)[number]
/** For each corner, the one it goes to when the shape closes onto that edge. */
const ONTO: Record<Edge, readonly [number, number, number, number]> = { left: [0, 0, 3, 3], right: [1, 1, 2, 2], top: [0, 1, 1, 0], bottom: [3, 2, 2, 3] }

/** What a corner's distance is measured in. A line has no height, and its corners still have to go somewhere. */
export const boxLength = (side: number) => Math.max(1, side)

const isFlat = (corners: Corners) => corners.every(({ x, y }) => !x && !y)
const placed = (corners: Corners) => corners.map(({ x, y }, i) => ({ x: CORNERS[i].x + x, y: CORNERS[i].y + y }))

/** The corners with the shape closed onto one edge of where it stands. */
export function closedOnto(corners: Corners, edge: Edge): Corners {
  const at = placed(corners)
  return ONTO[edge].map((to, i) => ({ x: at[to].x - CORNERS[i].x, y: at[to].y - CORNERS[i].y })) as unknown as Corners
}

/** Whether nothing of the shape is left to see: all four corners lie on one line. */
export function isClosed(corners: Corners): boolean {
  const at = placed(corners)
  const cross = (o: PathPoint, p: PathPoint, q: PathPoint) => (p.x - o.x) * (q.y - o.y) - (p.y - o.y) * (q.x - o.x)
  return at.every((_, i) => Math.abs(cross(at[i], at[(i + 1) % CORNER_COUNT], at[(i + 2) % CORNER_COUNT])) < 1e-6)
}

/** The most pieces a curve is cut into where the pull is uneven: one as long as the box then follows the true line to about a px. */
const PIECES = 10
const mix = (a: PathPoint, b: PathPoint, t: number): PathPoint => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t })

/** Reading a traced picture's path takes longer than drawing it, so each is read once. */
const READ = new WeakMap<ResolvedShape, Segment[][]>()
function pathsOf(shape: ResolvedShape): Segment[][] {
  const read = READ.get(shape) ?? shape.parts.map(({ d }) => parsePath(d) ?? [])
  READ.set(shape, read)
  return read
}

/** The shape with its corners pulled, in its own px. */
export function pullShape(shape: ResolvedShape, corners: Corners): ResolvedShape {
  if (isFlat(corners)) return shape
  const { x, y } = shape.box
  const [w, h] = [boxLength(shape.box.w), boxLength(shape.box.h)]
  const [a, b, c, d] = corners
  /** Where a point goes: its place in the box says how much of each corner it takes. */
  const go = (point: PathPoint): PathPoint => {
    const [s, t] = [(point.x - x) / w, (point.y - y) / h]
    const along = (key: 'x' | 'y') => (1 - t) * ((1 - s) * a[key] + s * b[key]) + t * ((1 - s) * d[key] + s * c[key])
    return { x: point.x + w * along('x'), y: point.y + h * along('y') }
  }
  /** Where a small step from a point goes, as far as the pull is even there. */
  const lead = (point: PathPoint, by: PathPoint): PathPoint => {
    const [s, t] = [(point.x - x) / w, (point.y - y) / h]
    const [ds, dt] = [by.x / w, by.y / h]
    const along = (key: 'x' | 'y') => ds * ((1 - t) * (b[key] - a[key]) + t * (c[key] - d[key])) + dt * ((1 - s) * (d[key] - a[key]) + s * (c[key] - b[key]))
    return { x: by.x + w * along('x'), y: by.y + h * along('y') }
  }
  const even = (['x', 'y'] as const).every((key) => Math.abs(a[key] + c[key] - b[key] - d[key]) < 1e-9)
  const line = (from: PathPoint, to: PathPoint): Segment => {
    const [start, middle, end] = [go(from), go(mix(from, to, 0.5)), go(to)]
    // A straight line bends into a parabola, which a cubic draws exactly.
    const control = { x: 2 * middle.x - (start.x + end.x) / 2, y: 2 * middle.y - (start.y + end.y) / 2 }
    if (Math.hypot(middle.x - (start.x + end.x) / 2, middle.y - (start.y + end.y) / 2) < 0.01) return { to: 'L', points: [end] }
    return { to: 'C', points: [mix(start, control, 2 / 3), mix(end, control, 2 / 3), end] }
  }
  const curve = (from: PathPoint, [one, two, to]: readonly [PathPoint, PathPoint, PathPoint]): Segment[] => {
    const segments: Segment[] = []
    let rest: [PathPoint, PathPoint, PathPoint, PathPoint] = [from, one, two, to]
    // The shorter a curve is beside the box, the more even the pull along it.
    const long = Math.max(...[one, two, to].map((point) => Math.max(Math.abs(point.x - from.x) / w, Math.abs(point.y - from.y) / h)))
    for (let left = Math.min(PIECES, Math.max(1, Math.ceil(PIECES * Math.sqrt(long)))); left > 0; left -= 1) {
      const [p, q, r, s] = rest
      const at = 1 / left
      const [pq, qr, rs] = [mix(p, q, at), mix(q, r, at), mix(r, s, at)]
      const [pqr, qrs] = [mix(pq, qr, at), mix(qr, rs, at)]
      const end = left === 1 ? s : mix(pqr, qrs, at)
      const [start, stop] = [go(p), go(end)]
      const [out, into] = [lead(p, { x: pq.x - p.x, y: pq.y - p.y }), lead(end, { x: pqr.x - end.x, y: pqr.y - end.y })]
      segments.push({ to: 'C', points: [{ x: start.x + out.x, y: start.y + out.y }, { x: stop.x + into.x, y: stop.y + into.y }, stop] })
      rest = [end, qrs, rs, s]
    }
    return segments
  }
  const paths = pathsOf(shape).map((segments) => {
    if (even) return segments.map(({ to, points }) => ({ to, points: points.map(go) }) as Segment)
    let [at, start] = [HOME, HOME]
    return segments.flatMap((segment): Segment[] => {
      const from = at
      if (segment.to === 'Z') {
        at = start
        return from.x === start.x && from.y === start.y ? [segment] : [line(from, start), segment]
      }
      at = segment.points.at(-1)!
      if (segment.to === 'M') {
        start = at
        return [{ to: 'M', points: [go(at)] }]
      }
      return segment.to === 'C' ? curve(from, segment.points) : [line(from, at)]
    })
  })
  return { ...shape, parts: shape.parts.map((part, i) => ({ ...part, d: writePath(paths[i]) })), box: pathBounds(paths) }
}
