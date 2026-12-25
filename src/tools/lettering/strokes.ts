import type { Coordinate, Tree } from './bones'
import type { Point } from './pen'
import { fit, Measure, place } from './solve'

/* A character's strokes as its parts draw them, stretched over its face: the start from which the axes are solved. */

/** How high every character's square is, in the units of the lettering. */
export const HIGH = 20
/** The units above in one of the solver's. */
const UNIT = 50
/** A stroke's weight and the least gap that parts are laid out with; the real ones follow from the axes. */
const [UPRIGHT, LEVEL, GAP] = [1.6 * UNIT, 1.2 * UNIT, 1.2 * UNIT]
/** How wide a character is as drawn: below this it is a narrow one, such as 日 or 月. */
const NARROW = 360

export interface Stroke {
  kind: 'stroke' | 'dot'
  points: [x: number, y: number][]
  /** The part of the character it belongs to, and where that part begins and ends across. */
  part: number
  span: [from: number, to: number]
}

/** How far a character is from filling a face, 0 to 1. */
export function narrowness(widthOf: (measure: Measure) => number): number {
  const measure = new Measure(UPRIGHT, LEVEL, GAP, Infinity)
  measure.x = 140
  return Math.max(0, Math.min(1, (NARROW - widthOf(measure)) / NARROW))
}

/** A place in a frame: bands from the near edge, `e` from the far one, `m` from the middle, `h` a share of the way. */
function framed(value: Coordinate, near: number, band: number, far: number, weight: number): number {
  if (typeof value === 'number') return near + weight / 2 + value * band
  const by = Number(value.slice(1) || 0)
  if (value[0] === 'e') return far - weight / 2 - by * band
  if (value[0] === 'm') return (near + far) / 2 + by * band
  return near + weight / 2 + by * (far - near - weight)
}

/** The bones of a run that is nearly level or upright are made so; `bones` are the part's own, `points` what is drawn. */
function straightened(bones: Point[], points: [number, number][]) {
  bones.slice(1).forEach((to, i) => {
    const from = bones[i]
    const [dx, dy] = [to[0] - from[0], to[1] - from[1]]
    const final = i === bones.length - 2
    if (dy && Math.abs(dy) <= (dx > 0 && dy < 0 ? 0.48 : 0.36) * Math.abs(dx) + 0.02) {
      if (dx > 0 && dy < 0) points[i + 1][1] = points[i][1]
      else if (dx < 0 && dy > 0) points[i + 1][1] = Math.min(points[i + 1][1], points[i][1] + 1.7)
    }
    if (bones.length === 2 && dy >= 0.45 && Math.abs(dx) < 0.25 * dy) points[1][0] = points[0][0]
    if (!i || !final) return
    if (dx > 0 && dy < 0 && bones[i - 1][0] === from[0]) points[i + 1][1] = points[i][1]
    if (dy > 0 && dx < 0 && Math.abs(dx) <= 0.35 && bones[i - 1][1] === from[1]) points[i + 1][0] = points[i][0]
  })
}

/** A leg drawn just beside its trunk starts on it. */
function rooted(strokes: Stroke[]) {
  for (const leg of strokes) {
    if (leg.kind === 'dot' || leg.points.length !== 2) continue
    const [root, foot] = leg.points
    if (foot[1] - root[1] <= 1.5 || Math.abs(foot[0] - root[0]) <= 1.5) continue
    for (const trunk of strokes) {
      if (trunk === leg || trunk.kind === 'dot') continue
      trunk.points.slice(1).forEach((to, i) => {
        const from = trunk.points[i]
        const off = root[0] - from[0]
        const beside = Math.abs(off) < 1.3 || (Math.abs(off) < 3.6 && Math.sign(off) === Math.sign(foot[0] - root[0]))
        if (Math.abs(from[0] - to[0]) < 0.05 && beside && Math.min(from[1], to[1]) <= root[1] + 0.1 && Math.max(from[1], to[1]) > root[1] + 1) root[0] = from[0]
      })
    }
  }
}

export function strokesOf(tree: Tree, face: number): Stroke[] {
  const [across, down] = fit(tree, face * UNIT + UPRIGHT, HIGH * UNIT + LEVEL, new Measure(UPRIGHT, LEVEL, GAP, Infinity))
  const measure = new Measure(UPRIGHT * across, LEVEL * down, GAP, Infinity)
  const strokes: Stroke[] = []
  place(tree, face * UNIT + measure.upright, HIGH * UNIT + measure.level, measure).forEach(({ component, box: [x0, y0, x1, y1], alone }, part) => {
    const { upright, level } = measure
    const [bandX, bandY] = component.room && alone ? [Math.min(measure.x, (x1 - x0 - upright) / 2), Math.min(measure.y, (y1 - y0 - level) / 2)] : [measure.x, measure.y]
    const at = (value: Coordinate, from: number, to: number, band: number, count: number, weight: number) => {
      const middle = component.room ? framed(value, from, band, to, weight) : count ? from + weight / 2 + (Number(value) / count) * (to - from - weight) : (from + to) / 2
      return (middle - weight / 2) / UNIT
    }
    const atX = (x: Coordinate) => at(x, x0, x1, bandX, component.columns, upright)
    const atY = (y: Coordinate) => at(y, y0, y1, bandY, component.rows, level)
    const span: Stroke['span'] = [x0 / UNIT, x1 / UNIT]
    for (const bone of component.bones) {
      if (bone.kind === 'stub') {
        strokes.push({ kind: 'stroke', points: [[atX(bone.x), y0 / UNIT - 1.6], [atX(bone.x), y0 / UNIT]], part, span })
        continue
      }
      const points = bone.points.map(([x, y]): [number, number] => [atX(x), atY(y)])
      if (bone.kind === 'stroke' && !component.room) straightened(bone.points.map(([x, y]) => [Number(x), Number(y)]), points)
      strokes.push({ kind: bone.kind, points, part, span })
    }
  })
  rooted(strokes)
  // A stub stands above the square: the character is brought back inside it.
  const top = Math.min(...strokes.flatMap(({ points }) => points.map(([, y]) => y)))
  if (top < 0) for (const { points } of strokes) for (const point of points) point[1] = ((point[1] - top) * HIGH) / (HIGH - top)
  return strokes
}
