/*
 * From the middle of a stroke to its outline: one weight, corners whose inner and outer rounding share a centre, and
 * ends cut level or upright.
 */

export type Point = readonly [x: number, y: number]
export type Curve = { to: 'L'; points: [Point] } | { to: 'C'; points: [Point, Point, Point] }
/** A closed outline: where it starts and its sides. */
export interface Outline {
  start: Point
  sides: Curve[]
}

/** How a bone turns at a point: rounded by an outer radius, or one sweep over a share of both sides. */
export type Turn = { kind: 'round'; radius: number } | { kind: 'sweep'; share: number }
/** How an end is cut: along whichever axis crosses it, level, upright, or square to the stroke. */
export type Cut = 'axis' | 'level' | 'upright' | 'square'

export interface Stroke {
  bone: Point[]
  /** The weight of an upright and of a level stroke; one that slants has something between. */
  upright: number
  level: number
  turns: Map<number, Turn>
  cuts: [Cut, Cut]
  /** Whether an end reaches half a stroke past its point. */
  reach: [boolean, boolean]
  /** The least rounding of an inner corner. */
  inner: number
  /** Round ends of this radius. */
  cap?: number
}

type Tangents = [before: number, after: number] | undefined

export const minus = (a: Point, b: Point): Point => [a[0] - b[0], a[1] - b[1]]
export const plus = (a: Point, b: Point, by = 1): Point => [a[0] + b[0] * by, a[1] + b[1] * by]
export const long = (a: Point) => Math.hypot(a[0], a[1])
export const unit = (a: Point): Point => {
  const length = long(a) || 1
  return [a[0] / length, a[1] / length]
}
export const cross = (a: Point, b: Point) => a[0] * b[1] - a[1] * b[0]
const dot = (a: Point, b: Point) => a[0] * b[0] + a[1] * b[1]
const between = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value))
export const near = (a: Point, b: Point, by: number) => long(minus(a, b)) < by

/** Where two lines cross, each a point and a direction. */
function meet(p: Point, d: Point, q: Point, e: Point): Point | undefined {
  const turn = cross(d, e)
  return Math.abs(turn) < 1e-6 ? undefined : plus(p, d, cross(minus(q, p), e) / turn)
}

/** How heavy a stroke is that runs in this direction. */
export const weightOf = (direction: Point, upright: number, level: number) => Math.hypot(upright * direction[1], level * direction[0])

/** The corners joined, rounded where they have tangents; two that share a side share its length. */
function rounded(corners: Point[], tangents: Tangents[]): Outline {
  const count = corners.length
  const cut = tangents.map((own): [number, number] => (own ? [own[0], own[1]] : [0, 0]))
  corners.forEach((corner, i) => {
    const next = (i + 1) % count
    const side = long(minus(corners[next], corner)) * 0.999
    const wanted = cut[i][1] + cut[next][0]
    if (wanted > side && wanted > 0) {
      cut[i][1] *= side / wanted
      cut[next][0] *= side / wanted
    }
  })
  const sides: Curve[] = []
  corners.forEach((corner, i) => {
    const own = tangents[i]
    // A round corner stays round when it has to shrink.
    const [before, after] = own && Math.abs(own[0] - own[1]) < 0.01 ? [Math.min(...cut[i]), Math.min(...cut[i])] : cut[i]
    if (before < 0.5 || after < 0.5) {
      sides.push({ to: 'L', points: [corner] })
      return
    }
    const into = unit(minus(corner, corners[(i + count - 1) % count]))
    const out = unit(minus(corners[(i + 1) % count], corner))
    const angle = Math.acos(between(dot(into, out), -1, 1))
    const pull = Math.min(angle > 0.02 ? ((4 / 3) * Math.tan(angle / 4)) / Math.tan(angle / 2) : 0.66, 0.95)
    const [from, to] = [plus(corner, into, -before), plus(corner, out, after)]
    sides.push({ to: 'L', points: [from] }, { to: 'C', points: [plus(from, into, before * pull), plus(to, out, -after * pull), to] })
  })
  const start = sides[0].points[0]
  return { start, sides: [...sides.slice(1), { to: 'L', points: [start] }] }
}

const last = ({ points }: Curve): Point => points[points.length - 1]
const areaOf = (points: Point[]) => points.reduce((total, point, i) => total + cross(point, points[(i + 1) % points.length]), 0)

function reversed({ start, sides }: Outline): Outline {
  const points = [start, ...sides.map(last)]
  return {
    start: points[points.length - 1],
    sides: sides.map((side, i): Curve => (side.to === 'L' ? { to: 'L', points: [points[i]] } : { to: 'C', points: [side.points[1], side.points[0], points[i]] })).reverse(),
  }
}

/** All outlines of one stroke run the same way round, holes the other, so that strokes laid over each other fill as one. */
function facing(outlines: Outline[]): Outline[] {
  const [{ start, sides }] = outlines
  return areaOf([start, ...sides.map(last)]) < 0 ? outlines.map(reversed) : outlines
}

export const polygon = (points: Point[]): Outline[] => facing([rounded(points, points.map(() => undefined))])

export function disc([x, y]: Point, r: number): Outline[] {
  const k = r * 0.5523
  return [{
    start: [x + r, y],
    sides: [
      { to: 'C', points: [[x + r, y + k], [x + k, y + r], [x, y + r]] },
      { to: 'C', points: [[x - k, y + r], [x - r, y + k], [x - r, y]] },
      { to: 'C', points: [[x - r, y - k], [x - k, y - r], [x, y - r]] },
      { to: 'C', points: [[x + k, y - r], [x + r, y - k], [x + r, y]] },
    ],
  }]
}

export const isClosed = (bone: Point[]) => bone.length > 3 && near(bone[0], bone[bone.length - 1], 0.5)

export function outlineOf({ bone, upright, level, turns, cuts, reach, inner, cap }: Stroke): Outline[] {
  const count = bone.length
  const closed = isClosed(bone)
  const heavy = Math.max(upright, level)
  const runs = bone.slice(1).map((to, i) => unit(minus(to, bone[i])))
  const half = runs.map((run) => weightOf(run, upright, level) / 2)
  /** A point on the edge of a run: `side` is 1 or -1. */
  const edge = (run: number, side: number): Point => plus(bone[run], [-runs[run][1], runs[run][0]], side * half[run])
  const corner = (from: number, to: number, side: number): Point => {
    const crossing = Math.abs(cross(runs[from], runs[to])) < 0.02 ? undefined : meet(edge(from, side), runs[from], edge(to, side), runs[to])
    if (!crossing) return edge(to, side)
    const out = minus(crossing, bone[to])
    return long(out) > 3.2 * heavy ? plus(bone[to], unit(out), 3.2 * heavy) : crossing
  }
  const tangents = (at: number, from: number, side: number): Tangents => {
    const turn = turns.get(at)
    if (!turn) return inner ? [inner, inner] : undefined
    const to = at % runs.length
    const outside = cross(runs[from], runs[to]) * side < 0
    if (turn.kind === 'sweep') {
      const grow = outside ? 1 : -1
      return [Math.max(turn.share * (long(minus(bone[from + 1], bone[from])) + grow * half[to]), 1), Math.max(turn.share * (long(minus(bone[at + 1], bone[at])) + grow * half[from]), 1)]
    }
    const angle = Math.acos(between(dot(runs[from], runs[to]), -1, 1))
    const radius = outside ? turn.radius : Math.max(turn.radius - 2 * Math.max(half[from], half[to]), inner)
    return [radius * Math.tan(angle / 2), radius * Math.tan(angle / 2)]
  }

  if (closed) {
    const nodes = bone.slice(0, -1).map((_, i) => i)
    const before = (i: number) => (i ? i - 1 : nodes.length - 1)
    const rings = [1, -1].map((side) => ({ corners: nodes.map((i) => corner(before(i), i, side)), cut: nodes.map((i) => tangents(i, before(i), side)) }))
    const [outer, hole] = Math.abs(areaOf(rings[0].corners)) > Math.abs(areaOf(rings[1].corners)) ? rings : [rings[1], rings[0]]
    const outlines = [rounded(outer.corners, outer.cut)]
    // A hole that turned inside out has closed up.
    if (Math.abs(areaOf(hole.corners)) > 1 && areaOf(hole.corners) * areaOf(outer.corners) > 0) {
      outlines.push(rounded([...hole.corners].reverse(), [...hole.cut].reverse().map((own) => own && [own[1], own[0]])))
    }
    return facing(outlines)
  }

  const end = (first: boolean, side: number): Point => {
    const run = first ? 0 : count - 2
    const point = bone[first ? 0 : count - 1]
    const direction = runs[run]
    const from = edge(run, side)
    const way = first ? -1 : 1
    const cut = cuts[first ? 0 : 1]
    const past = reach[first ? 0 : 1] ? 1 : 0
    const [dx, dy] = [Math.abs(direction[0]), Math.abs(direction[1])]
    if (cut === 'square') {
      const across = weightOf([direction[1], direction[0]], upright, level) / 2
      return plus(plus(point, [-direction[1], direction[0]], side * half[run]), direction, way * across * past)
    }
    const level_ = cut === 'level' ? dy > 0.15 : cut === 'upright' ? dx < 0.15 : dy >= dx * 0.8
    if (level_) return meet(from, direction, [point[0], point[1] + (way * (direction[1] > 0 ? 1 : -1) * level * past) / 2], [1, 0]) ?? from
    return meet(from, direction, [point[0] + (way * (direction[0] > 0 ? 1 : -1) * upright * past) / 2, point[1]], [0, 1]) ?? from
  }
  const ending: Tangents = cap ? [cap, cap] : undefined
  const edgeOf = (side: number) => {
    const corners: Point[] = [end(true, side)]
    const cut: Tangents[] = [ending]
    for (let i = 1; i < count - 1; i += 1) {
      const [d, e] = [runs[i - 1], runs[i]]
      // A sharp turn ends in a flat foot half a stroke past the bone, not in a spike.
      if (!turns.has(i) && dot(d, e) < -0.2 && cross(d, e) * side < 0) {
        const [out, node] = [unit(minus(d, e)), bone[i]]
        const upright_ = Math.abs(out[0]) >= Math.abs(out[1])
        const foot: Point = upright_ ? [node[0] + Math.sign(out[0]) * upright * 0.42, 0] : [0, node[1] + Math.sign(out[1]) * level * 0.5]
        const ends = [meet(edge(i - 1, side), d, foot, upright_ ? [0, 1] : [1, 0]), meet(edge(i, side), e, foot, upright_ ? [0, 1] : [1, 0])]
        if (ends.every((point) => point && near(point, node, 2.2 * heavy))) {
          corners.push(...(ends as Point[]))
          cut.push(ending, ending)
          continue
        }
      }
      corners.push(corner(i - 1, i, side))
      cut.push(tangents(i, i - 1, side))
    }
    return { corners: [...corners, end(false, side)], cut: [...cut, ending] }
  }
  const [one, two] = [edgeOf(1), edgeOf(-1)]
  return facing([rounded([...one.corners, ...two.corners.reverse()], [...one.cut, ...two.cut.reverse().map((own): Tangents => own && [own[1], own[0]])])])
}

export const mapped = (outlines: Outline[], to: (point: Point) => Point): Outline[] =>
  outlines.map(({ start, sides }) => ({ start: to(start), sides: sides.map((side) => ({ to: side.to, points: side.points.map(to) }) as Curve) }))
