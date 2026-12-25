import type { Coordinate, Tree } from './bones'
import { cross, disc, isClosed, long, mapped, minus, near, outlineOf, plus, polygon, unit, weightOf, type Cut, type Outline, type Point, type Stroke, type Turn } from './pen'
import { thickest } from './clear'
import { cutLegs } from './seam'
import { lifted, settled, type Fan } from './optical'
import { fit, Measure, place, widthOf, type Placed } from './solve'

/* From a character's tree to its strokes: where a bone slants, how it bends, where it rounds, how it ends. */

export interface Style {
  /** The box of a character before it gives or takes some width. */
  width: number
  height: number
  upright: number
  level: number
  /** The least and the most a gap may be. */
  gap: number
  most: number
  /** Slants as a straight piece and an upright one, `steep` times as high as wide, or as one sweep. */
  slant: 'broken' | 'sweep'
  steep: number
  cut: Cut
  /** The outer radius of the corners by where they are, and of the ones that are not square. */
  corners: { topLeft: number; topRight: number; bottomRight: number; bottomLeft: number }
  bend: number
  inner: number
  cap?: number
  dots: 'square' | 'round'
  /** How wide the slit is that keeps a leg off the strokes it leaves; none where they grow together. */
  seam?: number
  /** How a slanting leg opens from its root to its foot. */
  fan: Fan
}

/** One stroke as it is drawn; `stroke` is what it was drawn from, for the ones a line can run down the middle of. */
export interface Drawn {
  outlines: Outline[]
  stroke?: Stroke
  /** The line through the middle of a shape that is no stroke, for what runs along it. */
  middle?: Stroke
}

interface Bones {
  strokes: Point[][]
  upright: [Point, Point][]
  level: [Point, Point][]
  /** Where the strokes that fall away from their first point set off. */
  falls: Point[]
}

/** The share of its weight a character may lose in the tighter direction before the other loses some too. */
const EVEN = 0.88

/** How much of a stroke's weight the ink may be thick, half its thickness: more than a crossing has is a lump. */
const LUMP = 0.95

/** Draws a character in its box; `most` is the largest share of the style's weight it may have. */
export function drawCharacter(tree: Tree, style: Style, width: number, most?: number): { drawn: Drawn[]; share: number } {
  let gap = style.gap
  let [across, down] = fit(tree, width, style.height, new Measure(style.upright, style.level, gap, style.most))
  if (Math.min(across, down) < 0.8) {
    gap *= 0.62
    ;[across, down] = fit(tree, width, style.height, new Measure(style.upright, style.level, gap, style.most)).map((share) => Math.min(share, 0.86))
  }
  if (most) [across, down] = [Math.min(across, most), Math.min(down, most)]
  const draw = (share: number) => {
    const least = most ? Math.min(across, down) : Math.min(across, down, 1)
    const [x, y] = [Math.min(across, least / EVEN, 1) * share, Math.min(down, least / EVEN, 1) * share]
    const measure = new Measure(style.upright * x, style.level * y, gap, style.most)
    const lift = (at: number) => lifted(at, measure.level / 2, style.height - measure.level / 2)
    const drawn = place(tree, width, style.height, measure).flatMap((placed) => drawComponent(placed, measure, style, lift))
    return { drawn: settled(drawn, style.fan), share: Math.min(x, y) }
  }
  let best = draw(1)
  if (!style.seam) return best
  // Slanting strokes crowd in ways the bands do not know of: the weight comes down until the ink shows no lump.
  const lump = ({ drawn, share }: typeof best) => {
    const free = cutLegs(drawn).cut.map(({ stroke }) => stroke)
    return thickest(drawn.filter(({ stroke }) => !stroke || !free.includes(stroke)).flatMap(({ outlines }) => outlines), width, style.height) / (style.upright * share)
  }
  let least = lump(best)
  for (let share = 0.9; least > LUMP && share > 0.65; share -= 0.1) {
    const lighter = draw(share)
    const size = lump(lighter)
    if (size < least * 0.95) [best, least] = [lighter, size]
  }
  return best
}

/** How much wider or narrower than the others each character gets: busy ones wider. */
export function widthShares(trees: Tree[], style: Style): number[] {
  const measure = new Measure(style.upright, style.level, style.gap, style.most)
  measure.x = style.upright + style.gap
  const widths = trees.map((tree) => widthOf(tree, measure))
  const mean = widths.reduce((total, width) => total + width, 0) / widths.length
  return widths.map((width) => Math.min(1.2, Math.max(0.8, (width / mean) ** 0.45)))
}

/** A place in a frame, written as `e1`, `m`, `h.3` or a number of bands. */
function inFrame(at: Coordinate, from: number, band: number, to: number, weight: number) {
  if (typeof at === 'number') return from + weight / 2 + at * band
  const by = Number(at.slice(1) || 0)
  if (at[0] === 'e') return to - weight / 2 - by * band
  if (at[0] === 'm') return (from + to) / 2 + by * band
  return from + weight / 2 + by * (to - from - weight)
}

function drawComponent({ component, box: [x0, y0, x1, y1], alone }: Placed, solved: Measure, style: Style, lift: (y: number) => number): Drawn[] {
  const { upright, level } = solved
  let measure = solved
  let x: (at: Coordinate) => number
  let y: (at: Coordinate) => number
  if (component.room) {
    if (alone) {
      measure = new Measure(upright, level, solved.gap, solved.most)
      measure.x = Math.min(upright + solved.gap * 1.6, (x1 - x0 - upright) / 2)
      measure.y = Math.min(level + solved.gap * 1.6, (y1 - y0 - level) / 2)
    }
    x = (at) => inFrame(at, x0, measure.x, x1, upright)
    y = (at) => lift(inFrame(at, y0, measure.y, y1, level))
  } else {
    const { columns, rows } = component
    x = (at) => (columns ? x0 + upright / 2 + (Number(at) / columns) * (x1 - x0 - upright) : (x0 + x1) / 2)
    y = (at) => lift(rows ? y0 + level / 2 + (Number(at) / rows) * (y1 - y0 - level) : (y0 + y1) / 2)
  }
  const placed = component.bones.map((bone) => (bone.kind === 'stub' ? { kind: bone.kind, points: [[x(bone.x), y0] as Point] } : { kind: bone.kind, points: bone.points.map(([ax, ay]): Point => [x(ax), y(ay)]) }))
  const strokes = placed.filter(({ kind }) => kind === 'stroke').map(({ points }) => points)
  const runs = strokes.flatMap((points) => points.slice(1).map((to, i): [Point, Point] => [points[i], to]))
  const bones: Bones = {
    strokes,
    level: runs.filter(([a, b]) => Math.abs(a[1] - b[1]) < 1),
    upright: runs.filter(([a, b]) => Math.abs(a[0] - b[0]) < 1),
    falls: strokes.filter(([a, b]) => b && b[1] > a[1] + 1 && Math.abs(b[0] - a[0]) > 1).map(([a]) => a),
  }
  const { drawn, joined } = roofs(bones, measure, style)
  for (const { kind, points } of placed) {
    const [at] = points
    if (kind === 'stub') {
      const high = 0.5 * level
      drawn.push({ outlines: polygon([[at[0] - upright / 2, y0 - high], [at[0] + upright / 2, y0 - high], [at[0] + upright / 2, y0 + level / 2], [at[0] - upright / 2, y0 + level / 2]]) })
    } else if (kind === 'dot') drawn.push({ outlines: drawDot(at, upright, level, style, x0, x1) })
    else if (!joined.has(points)) drawn.push(drawStroke(points, measure, style, bones, !!component.room, lift(y0 + level / 2), lift(y1 - level / 2)))
  }
  return drawn
}

function drawDot([x, y]: Point, upright: number, level: number, { dots }: Style, x0: number, x1: number): Outline[] {
  if (dots === 'round') {
    const r = Math.max(upright, level) * 0.6
    return disc([Math.min(Math.max(x, x0 + r), Math.max(x1 - r, x0 + r)), y], r)
  }
  const [w, h] = [upright * 0.47, level * 0.56]
  return polygon([[x - w, y - h], [x + w, y - h], [x + w, y + h], [x - w, y + h]])
}

/** Two straight strokes that fall from one point are one shape with a flat top, not two that cross. */
function roofs({ strokes, upright: posts }: Bones, { upright, level, x }: Measure, style: Style): { drawn: Drawn[]; joined: Set<Point[]> } {
  const falling = strokes.filter((points) => points.length === 2 && points[1][1] > points[0][1] + 1 && Math.abs(points[1][0] - points[0][0]) > 1)
  const joined = new Set<Point[]>()
  const drawn: Drawn[] = []
  for (const left of falling) {
    for (const right of falling) {
      const top = left[0]
      if (!(left[1][0] < top[0] && top[0] < right[1][0]) || !near(top, right[0], 0.12 * x) || joined.has(left) || joined.has(right)) continue
      // A stroke that comes down on the top carries it already.
      if (posts.some(([a, b]) => Math.abs(a[0] - top[0]) < 0.35 * x && Math.min(a[1], b[1]) < top[1] - 2)) continue
      const steep = Math.min((left[1][1] - top[1]) / (top[0] - left[1][0]), (right[1][1] - top[1]) / (right[1][0] - top[0]))
      if (style.slant === 'sweep' ? steep > 0.5 : steep >= style.steep * 0.9) continue
      joined.add(left).add(right)
      if (style.cap) {
        const stroke: Stroke = { bone: [left[1], top, right[1]], upright, level, turns: new Map<number, Turn>([[1, { kind: 'round', radius: upright * 1.4 }]]), cuts: ['square', 'square'], reach: [false, false], inner: 0, cap: style.cap }
        drawn.push({ outlines: outlineOf(stroke), stroke })
        continue
      }
      const [root, opens] = style.fan
      const high = top[1] - level / 2
      const flat = 0.7 * upright
      const [one, two] = ([[left[1], -1], [right[1], 1]] as const).map(([foot, side]) => {
        const out = foot[0] + (side * upright) / 2
        const low = foot[1] + level / 2
        const run = Math.abs(out - top[0]) - flat / 2
        if (low - high >= 0.75 * run) {
          const slope = (low - high) / run
          const thick = (weightOf(unit([1, slope]), upright, level) * Math.hypot(1, slope)) / slope
          return { foot: [[out, low], [out - side * thick * opens, low]] as Point[], inside: low - (Math.abs(out - top[0]) - thick * root) * slope }
        }
        let [thick, slope] = [level, 0]
        for (let i = 0; i < 6; i += 1) {
          slope = Math.max((low - thick - high) / run, 0.02)
          thick = weightOf(unit([1, slope]), upright, level) * Math.hypot(1, slope)
        }
        return { foot: [[out, low - thick * opens], [out, low]] as Point[], inside: Math.max(low - Math.abs(out - top[0]) * slope - thick * (1 - root), high + 0.5 * level) }
      })
      const inside = Math.max(one.inside, two.inside)
      const between = ([a, b]: Point[]): Point => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
      const middle: Stroke = { bone: [between(one.foot), [top[0], (high + inside) / 2], between(two.foot)], upright, level, turns: new Map(), cuts: ['axis', 'axis'], reach: [false, false], inner: 0 }
      drawn.push({ outlines: polygon([[top[0] - flat / 2, high], [top[0] + flat / 2, high], ...two.foot, [top[0], inside], ...one.foot.reverse()]), middle })
    }
  }
  return { drawn, joined }
}

/** The points without the ones that say nothing: twice the same, or on the line between their neighbours. */
function plain(points: Point[], keep: Point[]) {
  const kept = points.reduce<Point[]>((all, point) => (all.length && !(long(minus(point, all[all.length - 1])) > 0.5) ? all : [...all, point]), [])
  for (let i = 1; i < kept.length - 1; ) {
    if (!keep.includes(kept[i]) && Math.abs(cross(unit(minus(kept[i], kept[i - 1])), unit(minus(kept[i + 1], kept[i])))) < 0.004) kept.splice(i, 1)
    else i += 1
  }
  return kept
}

const same = (a: Point, b: Point) => a[0] === b[0] && a[1] === b[1]

/** Hooks a face this heavy has no room for, made into feet. */
function footed(bone: Point[], { upright, level, x, y }: Measure): Point[] {
  let points = bone
  const at = (back: number) => points[points.length - back]
  // A small kick after an upright becomes a flat foot.
  if (points.length > 2 && Math.abs(at(3)[0] - at(2)[0]) < 1 && at(2)[1] > at(3)[1] && at(1)[1] < at(2)[1] - 1 && Math.abs(at(1)[0] - at(2)[0]) > 1 && Math.abs(at(1)[1] - at(2)[1]) < y * 1.6) {
    points = [...points.slice(0, -1), [at(1)[0], at(2)[1]]]
  }
  // A hook that folds back over a slant would make a spike: it gets a short foot to stand on.
  if (points.length > 2) {
    const [into, out] = [unit(minus(at(2), at(3))), unit(minus(at(1), at(2)))]
    if (out[1] < -0.2 && into[1] > 0.3 && into[0] * out[0] + into[1] * out[1] < -0.35 && near(at(1), at(2), 1.7 * Math.max(y, x))) {
      const [before, corner, tip] = [at(3), at(2), at(1)]
      const side = corner[0] >= before[0] ? 1 : -1
      const hooked = Math.abs(tip[0] - corner[0]) < 1 && Math.abs(before[0] - corner[0]) > 1
      points = [...points.slice(0, -2), ...(hooked ? ([[corner[0] - side * 0.62 * upright, corner[1]], corner, [corner[0], Math.min(tip[1], corner[1] - level * 0.95)]] as Point[]) : [corner])]
    }
  }
  return points
}

/** How far a free leg bends away from its slant, 1 being a quarter of an ellipse, and how steep a leg may arrive. */
const FREE = 0.6
const ARRIVES = 0.42

function drawStroke(original: Point[], measure: Measure, style: Style, { upright: posts, level: beams, falls }: Bones, framed: boolean, top: number, foot: number): Drawn {
  const { upright, level, x: bandX, y: bandY } = measure
  const hooked = footed(original, measure)
  const closed = hooked.length > 3 && near(hooked[0], hooked[hooked.length - 1], 1)
  // A slant that sets off from the end of a beam comes straight down first.
  const drops: Point[] = []
  const bone: Point[] = [hooked[0]]
  hooked.slice(1).forEach((to, i) => {
    const from = hooked[i]
    const before = hooked[i - 1]
    const [dx, dy] = minus(to, from)
    if (before && Math.abs(before[1] - from[1]) < 1 && Math.abs(before[0] - from[0]) > 1 && dy > 1 && (before[0] - from[0]) * dx > 0 && dy < 0.95 * Math.abs(dx)) {
      const drop: Point = [from[0], from[1] + Math.min(dy * 0.5, 0.55 * bandY)]
      bone.push(drop)
      drops.push(drop)
    }
    bone.push(to)
  })
  const dropped = (point: Point) => drops.some((drop) => same(drop, point))

  let path: Point[] = [bone[0]]
  const turns = new Map<number, Turn>()
  bone.slice(1).forEach((to, i) => {
    const from = bone[i]
    const [dx, dy] = minus(to, from)
    const [wide, high] = [Math.abs(dx), Math.abs(dy)]
    if (wide < 1 || high < 1) {
      path.push(to)
      return
    }
    const [first, last] = [i === 0, i === bone.length - 2]
    const small = high < 1.05 * bandY && wide < 1.05 * bandX
    const upper = dy > 0 ? from : to
    const held = posts.some(([a, b]) => Math.abs(a[0] - upper[0]) < 0.35 * bandX && Math.min(a[1], b[1]) - 2 <= upper[1] && upper[1] < Math.max(a[1], b[1]) - 0.3 * bandY) || falls.filter((point) => near(point, upper, 0.35 * bandX)).length > 1
    /** An end pulled in so that its level cut stays inside the box. */
    const inset = (point: Point, other: Point, slope: number): Point => {
      if (slope < 0.8) return point
      const sine = slope / Math.hypot(1, slope)
      const by = (upright / 2 / sine) * Math.hypot(sine, (level / upright) * (1 - sine * sine)) + level / 2 / slope - upright / 2
      return [point[0] + (other[0] > point[0] ? 1 : -1) * Math.min(by, wide * 0.4), point[1]]
    }
    const lands = !last && dy > 0 && Math.abs(bone[i + 2][1] - to[1]) < 1
    if (lands || small) {
      if (first && !framed) path[path.length - 1] = inset(from, to, high / wide)
      path.push(last ? inset(to, from, high / wide) : to)
      return
    }
    if (style.slant === 'sweep') {
      if (!held && high < 0.5 * wide && (!last || dropped(from))) {
        path.push(to)
        return
      }
      // There is no room for a curve in a tall narrow place: it would end in a boot.
      if (wide < 1.45 * upright && high > 1.3 * wide && dy > 0) {
        path.push(last ? inset(to, from, high / wide) : to)
        return
      }
      const pull: Point = [upper[0], (dy > 0 ? to : from)[1]]
      // A quarter of an ellipse: it comes straight down and leaves along the line it stands on.
      // Where the other leg sets off is where this one does too.
      const twin = dy > 0 && falls.find((point) => Math.abs(point[0] - from[0]) < 0.35 * bandX && point[1] > from[1] + 1 && point[1] < from[1] + high * 0.6)
      if (twin) path.push([from[0], twin[1]])
      // It stays closer to its slant where it hangs free or lies low, which is what tells it from a bar, but it always
      // arrives flat enough to be cut upright.
      const flat = (ARRIVES * wide) / high
      const share = held && high >= 0.45 * wide ? 1 : Math.max(FREE, (1 - flat) / (1 + flat))
      const middle: Point = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2]
      turns.set(path.length, { kind: 'sweep', share: 1 })
      path.push(plus(middle, minus(pull, middle), share), to)
      return
    }
    const needs = wide * style.steep
    if (needs > 1.3 * high && !held) {
      path.push(to)
      return
    }
    if (needs <= high) {
      const rest = high - needs
      const long_ = rest > 0.12 * bandY
      if (long_ && held && last && dy > 0 && Math.max(from[1], to[1]) <= foot - 0.12 * bandY) {
        path.push([to[0], from[1] + needs])
        return
      }
      if (long_) path.push(dy > 0 ? [from[0], from[1] + rest] : [to[0], to[1] + rest])
      path.push(last ? inset(to, from, style.steep) : to)
      return
    }
    const rest = wide - high / style.steep
    const side = dx > 0 ? 1 : -1
    if (held && last && dy > 0) {
      // A roof keeps its full span, only a limb gives way.
      path.push(rest > 0.3 * wide ? inset(to, from, high / wide) : [to[0] - side * rest, to[1]])
      return
    }
    if (rest > 0.12 * bandX) path.push(dy > 0 ? [to[0] - side * rest, to[1]] : [from[0] + side * rest, from[1]], to)
    else path.push(last ? inset(to, from, style.steep) : to)
  })

  /** Whether an end stands on the middle of another stroke, so it need not reach past its point. */
  const stands = (point: Point, other: Point) => {
    const flat = Math.abs(point[1] - other[1]) < 1
    if (!flat && Math.abs(point[0] - other[0]) > 1) return false
    const [along, over] = flat ? [1, 0] : [0, 1]
    return (flat ? posts : beams).some(([a, b]) => Math.abs(a[over] - point[over]) < 2 && Math.min(a[along], b[along]) - 2 <= point[along] && point[along] <= Math.max(a[along], b[along]) + 2 && !near(point, a, 2) && !near(point, b, 2))
  }
  const reach: [boolean, boolean] = [!stands(bone[0], bone[1]), !stands(bone[bone.length - 1], bone[bone.length - 2])]

  for (let i = closed ? 0 : 1; i < path.length - 1; i += 1) {
    if (turns.has(i)) continue
    const [before, at, after] = [i ? path[i - 1] : path[path.length - 2], path[i], path[i + 1]]
    const [into, out] = [unit(minus(at, before)), unit(minus(after, at))]
    const shorter = Math.min(long(minus(at, before)), long(minus(after, at)))
    const straight = (run: Point) => Math.min(Math.abs(run[0]), Math.abs(run[1])) < 0.01
    let radius: number
    if (straight(into) && straight(out)) {
      const inside = plus(minus(before, at), minus(after, at))
      const { topLeft, topRight, bottomLeft, bottomRight } = style.corners
      radius = dropped(after) ? 0 : inside[1] > 0 ? (inside[0] > 0 ? topLeft : topRight) : inside[0] > 0 ? bottomLeft : bottomRight
    } else radius = shorter > Math.min(bandY, bandX) ? style.bend : 0
    if (radius) turns.set(i, { kind: 'round', radius: Math.min(radius, 0.92 * shorter + Math.min(upright, level) / 2) })
  }
  // A curve sets off from its own point, also where a straight piece leads up to it.
  const kept = plain(path, [...turns].flatMap(([i, { kind }]) => (kind === 'sweep' ? [path[i - 1], path[i + 1]] : [])))
  if (kept.length !== path.length) {
    const moved = [...turns].flatMap(([i, turn]): [number, Turn][] => {
      const to = kept.findIndex((point) => same(point, path[i]))
      return to < 0 ? [] : [[to, turn]]
    })
    turns.clear()
    for (const [i, turn] of moved) turns.set(i, turn)
  }
  path = kept

  const drawn = (): Drawn & { stroke: Stroke } => {
    const stroke: Stroke = { bone: path, upright, level, turns, cuts: [style.cut, style.cut], reach, inner: style.inner, cap: style.cap }
    return { outlines: outlineOf(stroke), stroke }
  }
  let result = drawn()
  if (closed || isClosed(path) || style.cut === 'square') return result
  // Nothing hangs below or above the line it belongs to.
  for (let i = 0; i < 2; i += 1) {
    const heights = result.outlines.flatMap(({ start, sides }) => [start[1], ...sides.flatMap(({ points }) => points.map((point) => point[1]))])
    const under = Math.max(...heights) - (foot + level / 2)
    const over = top - level / 2 - Math.min(...heights)
    for (const [by, way] of [[under, -1], [over, 1]]) {
      if (by <= 0.8) continue
      const ends = [path[0][1], path[path.length - 1][1]]
      const line = way < 0 ? Math.max(...ends) : Math.min(...ends)
      path = path.map((point): Point => (Math.abs(point[1] - line) < 1 ? [point[0], line + way * by] : point))
    }
    result = drawn()
  }
  return result
}

export const shifted = ({ outlines, stroke, middle }: Drawn, by: Point): Drawn => ({
  outlines: mapped(outlines, (point) => plus(point, by)),
  ...(stroke ? { stroke: { ...stroke, bone: stroke.bone.map((point) => plus(point, by)) } } : {}),
  ...(middle ? { middle: { ...middle, bone: middle.bone.map((point) => plus(point, by)) } } : {}),
})
