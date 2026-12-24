import type { Rect } from '../page/grid'

/*
 * SVG path data as absolute moves, lines and cubics, which is all a shape needs to be measured, moved and written
 * again. What is written out was read here first, so a page file cannot carry markup into the picture.
 */

export interface PathPoint {
  x: number
  y: number
}

export type Segment = { to: 'M' | 'L'; points: [PathPoint] } | { to: 'C'; points: [PathPoint, PathPoint, PathPoint] } | { to: 'Z'; points: [] }

/** x' = a x + c y + e, y' = b x + d y + f: the order SVG writes a matrix in. */
export type Matrix = [a: number, b: number, c: number, d: number, e: number, f: number]

/** How many numbers each command takes. */
const TAKES: Record<string, number> = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 }
const NUMBER = /^[\s,]*([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)/i
/** An arc's flags may stand against the next number: `a1,1 0 0110,0`. */
const FLAG = /^[\s,]*([01])/

/** Reads path data; undefined when any of it is not path data. */
export function parsePath(d: string): Segment[] | undefined {
  const segments: Segment[] = []
  let rest = d.trim()
  let command = ''
  let at: PathPoint = { x: 0, y: 0 }
  let start = at
  /** The control point a smooth command mirrors, and the command it came from. */
  let last: { from: 'C' | 'Q'; point: PathPoint } | undefined
  while (rest) {
    const letter = /^[a-z]/i.exec(rest)?.[0]
    if (letter) {
      command = letter
      rest = rest.slice(1)
    } else if (!command || command.toUpperCase() === 'Z') return undefined
    const kind = command.toUpperCase()
    if (!(kind in TAKES) || (!segments.length && kind !== 'M')) return undefined
    const values: number[] = []
    for (let i = 0; i < TAKES[kind]; i += 1) {
      const found = (kind === 'A' && (i === 3 || i === 4) ? FLAG : NUMBER).exec(rest)
      if (!found || !Number.isFinite(Number(found[1]))) return undefined
      values.push(Number(found[1]))
      rest = rest.slice(found[0].length)
    }
    rest = rest.replace(/^[\s,]+/, '')
    const base = command === kind ? { x: 0, y: 0 } : at
    const point = (i: number): PathPoint => ({ x: base.x + values[i], y: base.y + values[i + 1] })
    const mirrored = (from: 'C' | 'Q') => (last?.from === from ? { x: 2 * at.x - last.point.x, y: 2 * at.y - last.point.y } : at)
    const cubic = (one: PathPoint, two: PathPoint, to: PathPoint) => {
      segments.push({ to: 'C', points: [one, two, to] })
      last = { from: 'C', point: two }
      at = to
    }
    const quadratic = (control: PathPoint, to: PathPoint) => {
      const third = (end: PathPoint) => ({ x: end.x + ((control.x - end.x) * 2) / 3, y: end.y + ((control.y - end.y) * 2) / 3 })
      cubic(third(at), third(to), to)
      last = { from: 'Q', point: control }
    }
    if (kind === 'Z') {
      segments.push({ to: 'Z', points: [] })
      at = start
      last = undefined
    } else if (kind === 'C') cubic(point(0), point(2), point(4))
    else if (kind === 'S') cubic(mirrored('C'), point(0), point(2))
    else if (kind === 'Q') quadratic(point(0), point(2))
    else if (kind === 'T') quadratic(mirrored('Q'), point(0))
    else if (kind === 'A') {
      const to = point(5)
      for (const [one, two, end] of arcCubics(at, values, to)) cubic(one, two, end)
      at = to
      last = undefined
    } else {
      at = kind === 'H' ? { x: base.x + values[0], y: at.y } : kind === 'V' ? { x: at.x, y: base.y + values[0] } : point(0)
      segments.push({ to: kind === 'M' ? 'M' : 'L', points: [at] })
      last = undefined
      if (kind === 'M') {
        start = at
        // More points after a move are lines.
        command = command === 'M' ? 'L' : 'l'
      }
    }
  }
  return segments.length ? segments : undefined
}

/** An elliptical arc as cubics, an eighth of a turn each at most, which keeps a page-wide circle true to 0.01 px (SVG 1.1, appendix F.6). */
function arcCubics(from: PathPoint, [rx0, ry0, degrees, large, sweep]: number[], to: PathPoint): [PathPoint, PathPoint, PathPoint][] {
  if (from.x === to.x && from.y === to.y) return []
  let [rx, ry] = [Math.abs(rx0), Math.abs(ry0)]
  if (!rx || !ry) return [[from, to, to]]
  const turn = (degrees * Math.PI) / 180
  const [cos, sin] = [Math.cos(turn), Math.sin(turn)]
  const [dx, dy] = [(from.x - to.x) / 2, (from.y - to.y) / 2]
  const [x, y] = [cos * dx + sin * dy, -sin * dx + cos * dy]
  // Radii too short to reach are made just long enough.
  const reach = Math.sqrt((x / rx) ** 2 + (y / ry) ** 2)
  if (reach > 1) [rx, ry] = [rx * reach, ry * reach]
  const off = (rx * y) ** 2 + (ry * x) ** 2
  const root = Math.sqrt(Math.max(0, ((rx * ry) ** 2 - off) / off)) * (large === sweep ? -1 : 1)
  const [cx, cy] = [(root * rx * y) / ry, (-root * ry * x) / rx]
  const first = Math.atan2((y - cy) / ry, (x - cx) / rx)
  let sweeps = Math.atan2((-y - cy) / ry, (-x - cx) / rx) - first
  if (sweep && sweeps < 0) sweeps += 2 * Math.PI
  if (!sweep && sweeps > 0) sweeps -= 2 * Math.PI
  const middle = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 }
  const place = (u: number, v: number): PathPoint => {
    const [px, py] = [cx + rx * u, cy + ry * v]
    return { x: middle.x + cos * px - sin * py, y: middle.y + sin * px + cos * py }
  }
  const count = Math.max(1, Math.ceil(Math.abs(sweeps) / (Math.PI / 4) - 1e-9))
  const step = sweeps / count
  const k = (4 / 3) * Math.tan(step / 4)
  return Array.from({ length: count }, (_, i) => {
    const [a, b] = [first + i * step, first + (i + 1) * step]
    return [
      place(Math.cos(a) - k * Math.sin(a), Math.sin(a) + k * Math.cos(a)),
      place(Math.cos(b) + k * Math.sin(b), Math.sin(b) - k * Math.cos(b)),
      i === count - 1 ? to : place(Math.cos(b), Math.sin(b)),
    ]
  })
}

const short = (value: number) => Number(value.toFixed(2)).toString()

export function writePath(segments: Segment[]): string {
  return segments.map(({ to, points }) => to + points.map(({ x, y }) => `${short(x)} ${short(y)}`).join(' ')).join('')
}

export function transformPath(segments: Segment[], [a, b, c, d, e, f]: Matrix): Segment[] {
  return segments.map(({ to, points }) => ({ to, points: points.map(({ x, y }) => ({ x: a * x + c * y + e, y: b * x + d * y + f })) }) as Segment)
}

/** The matrix that does `inner` first, then `outer`. */
export function multiply(outer: Matrix, inner: Matrix): Matrix {
  const [a, b, c, d, e, f] = outer
  const [g, h, i, j, k, l] = inner
  return [a * g + c * h, b * g + d * h, a * i + c * j, b * i + d * j, a * k + c * l + e, b * k + d * l + f]
}

/** The least and greatest value of one cubic along one axis, ends included. */
function cubicRange(p0: number, p1: number, p2: number, p3: number): number[] {
  const [a, b, c] = [-p0 + 3 * p1 - 3 * p2 + p3, 2 * (p0 - 2 * p1 + p2), p1 - p0]
  const root = Math.sqrt(Math.max(0, b * b - 4 * a * c))
  const turns = Math.abs(a) < 1e-9 ? (b ? [-c / b] : []) : [(-b + root) / (2 * a), (-b - root) / (2 * a)]
  const at = (t: number) => (1 - t) ** 3 * p0 + 3 * (1 - t) ** 2 * t * p1 + 3 * (1 - t) * t * t * p2 + t ** 3 * p3
  return [p0, p3, ...turns.filter((t) => t > 0 && t < 1).map(at)]
}

/** The box of the paths themselves, whatever is stroked around them. */
export function pathBounds(paths: Segment[][]): Rect {
  let [l, t, r, b] = [Infinity, Infinity, -Infinity, -Infinity]
  const reach = (xs: number[], ys: number[]) => {
    l = Math.min(l, ...xs)
    r = Math.max(r, ...xs)
    t = Math.min(t, ...ys)
    b = Math.max(b, ...ys)
  }
  for (const segments of paths) {
    let at: PathPoint = { x: 0, y: 0 }
    let start = at
    for (const segment of segments) {
      if (segment.to === 'Z') {
        at = start
        continue
      }
      if (segment.to === 'C') {
        const [one, two, end] = segment.points
        reach(cubicRange(at.x, one.x, two.x, end.x), cubicRange(at.y, one.y, two.y, end.y))
      } else if (segment.to === 'L') reach([at.x, segment.points[0].x], [at.y, segment.points[0].y])
      at = segment.points.at(-1)!
      if (segment.to === 'M') start = at
    }
  }
  return r >= l ? { x: l, y: t, w: r - l, h: b - t } : { x: 0, y: 0, w: 0, h: 0 }
}
