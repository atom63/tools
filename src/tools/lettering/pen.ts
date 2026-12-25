/* Outlines: what a stroke's edges are made of. */

export type Point = readonly [x: number, y: number]
export type Curve = { to: 'L'; points: [Point] } | { to: 'C'; points: [Point, Point, Point] }
/** A line of sides from its start; a shape's outline closes, the middle of a stroke does not. */
export interface Outline {
  start: Point
  sides: Curve[]
}

export const minus = (a: Point, b: Point): Point => [a[0] - b[0], a[1] - b[1]]
export const plus = (a: Point, b: Point, by = 1): Point => [a[0] + b[0] * by, a[1] + b[1] * by]
export const long = (a: Point) => Math.hypot(a[0], a[1])
export const unit = (a: Point): Point => {
  const length = long(a) || 1
  return [a[0] / length, a[1] / length]
}
const cross = (a: Point, b: Point) => a[0] * b[1] - a[1] * b[0]

/** Where two lines cross, each a point and a direction. */
export function meet(p: Point, d: Point, q: Point, e: Point): Point | undefined {
  const turn = cross(d, e)
  return Math.abs(turn) < 1e-3 ? undefined : plus(p, d, cross(minus(q, p), e) / turn)
}

export const line = (to: Point): Curve => ({ to: 'L', points: [to] })

/** A quarter of an ellipse whose two ends run along the sides of `corner`. */
export const quarter = (from: Point, corner: Point, to: Point): Curve => ({ to: 'C', points: [plus(from, minus(corner, from), 0.5523), plus(to, minus(corner, to), 0.5523), to] })

const last = ({ points }: Curve): Point => points[points.length - 1]

export function polygon([start, ...rest]: Point[]): Outline {
  return { start, sides: [...rest.map(line), line(start)] }
}

/** The corners joined, each rounded by its radius, or cut straight across where the round would be. */
export function rounded(corners: { at: Point; radius: number }[], straight: boolean): Outline {
  const sides: Curve[] = []
  corners.forEach(({ at, radius }, i) => {
    const [before, after] = [corners[(i + corners.length - 1) % corners.length].at, corners[(i + 1) % corners.length].at]
    const [back, on] = [unit(minus(before, at)), unit(minus(after, at))]
    const half = Math.acos(Math.max(-1, Math.min(1, back[0] * on[0] + back[1] * on[1]))) / 2
    const room = Math.min(long(minus(before, at)), long(minus(after, at))) / 2
    const reach = Math.min(radius / Math.tan(half), room)
    const own = reach * Math.tan(half)
    if (own < 0.05 || !Number.isFinite(reach)) {
      sides.push(line(at))
      return
    }
    const [from, to] = [plus(at, back, reach), plus(at, on, reach)]
    // The arc turns by what the corner is short of a half turn.
    const pull = (4 / 3) * Math.tan((Math.PI - 2 * half) / 4) * own
    sides.push(line(from), straight ? line(to) : { to: 'C', points: [plus(from, back, -pull), plus(to, on, -pull), to] })
  })
  const start = last(sides[0])
  return { start, sides: [...sides.slice(1), line(start)] }
}

const areaOf = ({ start, sides }: Outline) => {
  const points = [start, ...sides.map(last)]
  return points.reduce((total, point, i) => total + cross(point, points[(i + 1) % points.length]), 0)
}

function reversed({ start, sides }: Outline): Outline {
  const points = [start, ...sides.map(last)]
  return {
    start: points[points.length - 1],
    sides: sides.map((side, i): Curve => (side.to === 'L' ? line(points[i]) : { to: 'C', points: [side.points[1], side.points[0], points[i]] })).reverse(),
  }
}

/** All outlines one way round, so that strokes laid over each other fill as one. */
export const facing = (outline: Outline): Outline => (areaOf(outline) < 0 ? reversed(outline) : outline)

/** The larger of two rings and the hole the other makes in it. */
export function ring(one: Outline, two: Outline): Outline[] {
  const [outer, hole] = (Math.abs(areaOf(one)) > Math.abs(areaOf(two)) ? [one, two] : [two, one]).map(facing)
  return [outer, reversed(hole)]
}

export const mapped = (outlines: Outline[], to: (point: Point) => Point): Outline[] =>
  outlines.map(({ start, sides }) => ({ start: to(start), sides: sides.map((side) => ({ to: side.to, points: side.points.map(to) }) as Curve) }))

/** The outlines as closed lines of points, `fine` of them along each curve. */
export const traced = (outlines: Outline[], fine = 12): Point[][] =>
  outlines.map(({ start, sides }) => {
    let from = start
    return [start, ...sides.flatMap((side): Point[] => {
      const [a, b] = [from, last(side)]
      from = b
      if (side.to === 'L') return [b]
      const [c, d] = side.points
      return Array.from({ length: fine }, (_, i): Point => {
        const [t, s] = [(i + 1) / fine, 1 - (i + 1) / fine]
        const at = (k: 0 | 1) => s ** 3 * a[k] + 3 * s * s * t * c[k] + 3 * s * t * t * d[k] + t ** 3 * b[k]
        return [at(0), at(1)]
      })
    })]
  })
