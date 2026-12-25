import { axisOf, levelsOf, onSteps, relax, shared, type Axis, type Levels, type Mark } from './axis'
import type { Tree } from './bones'
import { dot, leg, ribbon, shape, type Hand, type Shape } from './hands'
import { quarter, line, type Outline, type Point } from './pen'
import { widthOf } from './solve'
import { HIGH, narrowness, strokesOf, type Stroke } from './strokes'
import { swell, type Block } from './swell'

/*
 * Characters in equal squares. Black comes first: the strokes take the most weight that leaves every slit open, all
 * characters of a word about the same. Every edge then stands on the word's grid of half slits.
 */

/** The least room between the ink and the sides of the square, and the most above and under it. */
const SIDE = 0.66
const HEAD = 0.33
/** The white wanted above and under a character, on average: a flat top stands in, a point out. */
const HEADROOM = 1.1
/** How much of a face's width a narrow character leaves free on each side. */
const SLIM = 0.3
/** Rows of two characters this close become one. */
const RAIL = 1.2
/** The white between two parts side by side, at the least. */
const BESIDE = 0.55
/** The most black in a square before a character closes up. */
const FULL = 0.64
/** A level stroke looks heavier than an upright of its width: it is this much of one at the most. */
const LEVEL_OF_UPRIGHT = 0.92
/** The lightest character, as a share of the others. */
const LIGHTEST = 0.8

type Weights = { upright: number; level: number }
type Place = [across: number, down: number]

interface Draft {
  face: number
  narrow: number
  strokes: { kind: Stroke['kind']; part: number; span: Stroke['span']; at: Place[] }[]
  /** Across and down. */
  levels: [Levels, Levels]
}

export interface Character {
  shapes: Shape[]
  /** The middle of each stroke, open where the stroke is. */
  bones: Outline[]
  weights: Weights
}

/** A straight bit of a stroke as ink, for weighing the black. */
interface Ink { from: Point; to: Point; weight: number; dot?: true }

const straightRuns = ({ at }: { at: Place[] }) => at.slice(1).map((to, i) => ({ from: at[i], to }))
const between = (value: number, a: number, b: number) => Math.min(a, b) <= value && Math.max(a, b) >= value
const whole = (value: number, step: number, by = 1) => Math.max(by, Math.floor(value / (by * step) + 0.02) * by) * step

/** Whether a stroke ends in a leg that reaches down and out. */
function sweeps(at: Place[], across: number[], down: number[]): boolean {
  const [foot, root] = [at[at.length - 1], at[at.length - 2]]
  const dx = Math.abs(across[foot[0]] - across[root[0]])
  const dy = down[foot[1]] - down[root[1]]
  const bent = at.length > 2
  return dy >= (bent ? 1.2 : HIGH * (dx >= 5 ? 0.12 : 0.27)) && dx >= (bent ? 0.7 : 1.2) && dx < dy * 4
}

function draftOf(tree: Tree, face: number): Draft {
  const strokes = strokesOf(tree, face)
  const levels: Draft['levels'] = [levelsOf(strokes, 0), levelsOf(strokes, 1)]
  return {
    face,
    narrow: narrowness((measure) => widthOf(tree, measure)),
    levels,
    strokes: strokes.map(({ kind, points, part, span }) => ({
      kind,
      part,
      span,
      at: points.map(([x, y]): Place => [levels[0].of(x), levels[1].of(y)]).filter((at, i, all) => !i || at[0] !== all[i - 1][0] || at[1] !== all[i - 1][1]),
    })),
  }
}

/** The most strokes a line across the character meets: uprights (0) or level ones (1). */
function mostMet({ strokes, levels, face }: Draft, k: 0 | 1): number {
  const o = k ? 0 : 1
  const [own, other] = [levels[k].drawn, levels[o].drawn]
  const bars = strokes.flatMap((stroke, s) => (stroke.kind === 'dot' ? [] : straightRuns(stroke).flatMap(({ from, to }, i) => {
    const [low, high] = [Math.min(other[from[o]], other[to[o]]), Math.max(other[from[o]], other[to[o]])]
    if (from[k] === to[k] && from[o] !== to[o]) return [{ key: String(from[k]), low, high }]
    const steep = !k && from[0] !== to[0] && from[1] !== to[1] && Math.abs(own[from[0]] - own[to[0]]) < (high - low) * 0.9
    return steep ? [{ key: `${s}:${i}`, low: low + 0.8, high }] : []
  })))
  let most = 1
  for (let t = 0.2; t < (k ? face : HIGH); t += 0.4) most = Math.max(most, new Set(bars.filter(({ low, high }) => low <= t && high >= t).map(({ key }) => key)).size)
  return most
}

/** How the parts of a character stand side by side: each keeps its share of the width, and neighbours keep a slit. */
function besides({ strokes }: Draft, slit: number) {
  const parts = new Map<number, { span: Stroke['span']; low: number; high: number }>()
  for (const { kind, part, span, at } of strokes) {
    if (kind === 'dot') continue
    const own = parts.get(part) ?? { span, low: Infinity, high: -Infinity }
    own.low = Math.min(own.low, ...at.map(([x]) => x))
    own.high = Math.max(own.high, ...at.map(([x]) => x))
    parts.set(part, own)
  }
  const all = [...parts.values()]
  const next = (a: (typeof all)[number], b: (typeof all)[number]) => a.span[1] <= b.span[0] + 0.6 && a.high < b.low && !all.some((c) => c !== a && c !== b && c.span[0] >= a.span[1] - 0.6 && c.span[1] <= b.span[0] + 0.6)
  return {
    shares: all.length > 1 ? all.map(({ low, high }): [number, number, number, number] => [low, high, 0.72, 0.9]) : [],
    kept: all.flatMap((a) => all.filter((b) => a !== b && next(a, b)).map((b): [number, number, number] => [a.high, b.low, slit * 0.9])),
  }
}

/** Room asked for down a character: under a leg for the dot below it, and under a roof for what it covers. */
function unders({ strokes, levels: [across, down] }: Draft, { upright, level }: Weights, drop: number, slit: number, hand: Hand): [number, number, number][] {
  const underLegs = strokes.filter(({ kind }) => kind === 'dot').flatMap(({ at: [spot] }) => strokes.flatMap(({ kind, at }): [number, number, number][] => {
    if (kind === 'dot' || at.length < 2 || !sweeps(at, across.drawn, down.drawn)) return []
    const [foot, xs] = [at[at.length - 1][1], at.map(([x]) => x)]
    return foot < spot[1] && Math.min(...xs) < spot[0] && Math.max(...xs) > spot[0] ? [[foot, spot[1], level / 2 + slit * 0.8 + drop]] : []
  }))
  const lines = strokes.filter(({ kind, at }) => kind !== 'dot' && at.length === 2)
  const underRoofs = lines.flatMap((left) => lines.flatMap((right) => {
    const [[top, a], [, b]] = [left.at, right.at]
    if (top[0] !== right.at[0][0] || top[1] !== right.at[0][1] || a[0] >= top[0] || b[0] <= top[0] || a[1] <= top[1] || b[1] <= top[1]) return []
    return strokes.flatMap((own): [number, number, number][] => {
      if (own === left || own === right) return []
      const [from, to] = own.at
      const covered = own.kind === 'dot'
        ? from[0] === top[0] && from[1] > top[1]
        : own.at.length === 2 && from[1] === to[1] && from[1] > top[1] && Math.min(from[0], to[0]) > a[0] && Math.max(from[0], to[0]) < b[0]
      return covered ? [[top[1], from[1], (hand.straight ? 2.2 : 2.7) * upright + slit + (own.kind === 'dot' ? drop : level * 0.8)]] : []
    })
  }))
  return [...underLegs, ...underRoofs]
}

/** How much black a character has, counted on a grid. */
function blackOf(ink: Ink[], size: number): number {
  const cells = 110
  const wide = cells + 12
  const scale = cells / size
  const on = new Uint8Array(wide * wide)
  for (const { from, to, weight, dot: spot } of ink) {
    const [ax, ay, bx, by] = [from[0], from[1], to[0], to[1]].map((value) => value * scale + 6)
    const r = (weight / 2) * scale
    const [dx, dy] = [bx - ax, by - ay]
    const length = dx * dx + dy * dy
    for (let y = Math.max(0, Math.floor(Math.min(ay, by) - r)); y <= Math.min(wide - 1, Math.max(ay, by) + r); y += 1) {
      for (let x = Math.max(0, Math.floor(Math.min(ax, bx) - r)); x <= Math.min(wide - 1, Math.max(ax, bx) + r); x += 1) {
        const [px, py] = [x + 0.5 - ax, y + 0.5 - ay]
        const t = length ? (px * dx + py * dy) / length : 0
        if (!spot && length && (t < 0 || t > 1)) continue
        const at = Math.max(0, Math.min(1, t))
        if (Math.hypot(px - at * dx, py - at * dy) <= r) on[y * wide + x] = 1
      }
    }
  }
  return on.reduce((sum, value) => sum + value, 0) / scale / scale
}

/** The white above (or under) a character on average, seen to a limited depth. */
function headroom(ink: Ink[], face: number, under: boolean): number {
  const columns = 60
  const ends = new Array<number>(columns).fill(Infinity)
  for (const { from, to, weight, dot: spot } of ink) {
    const [level, upright] = [!spot && from[1] === to[1], from[0] === to[0] && from[1] !== to[1]]
    const [reachX, reachY] = [level ? 0 : weight / 2, upright ? 0 : weight / 2]
    const count = Math.max(24, Math.ceil(Math.hypot(to[0] - from[0], to[1] - from[1]) * 6))
    for (let i = 0; i <= count; i += 1) {
      const x = from[0] + ((to[0] - from[0]) * i) / count
      const y = from[1] + ((to[1] - from[1]) * i) / count
      const end = (under ? HIGH - y : y) - reachY
      for (let c = Math.max(0, Math.floor(((x - reachX) / face) * columns)); c <= Math.min(columns - 1, Math.ceil(((x + reachX) / face) * columns) - 1); c += 1) ends[c] = Math.min(ends[c], end)
    }
  }
  const deep = face * 0.16
  return ends.reduce((sum, end) => sum + Math.max(0, Math.min(deep, end)), 0) / columns
}

/** The strokes of a solved character, drawn by a hand. */
function drawn({ strokes }: Draft, axes: [Axis, Axis], { upright, level }: Weights, drop: number, hand: Hand, slit: number, fill: boolean): { shapes: Shape[]; bones: Outline[]; ink: Ink[] } {
  const [across, down] = axes
  const shapes: Shape[] = []
  const bones: Outline[] = []
  const ink: Ink[] = []
  const all = strokes.map(({ kind, at }) => ({ kind, at, points: at.map(([x, y]): Point => [across.at[x], down.at[y]]) }))
  const dots = all.filter(({ kind }) => kind === 'dot')
  const grown = fill ? filled(all, axes, { upright, level }, drop, hand, slit) : undefined
  /** Where the strokes that stand on a place end, once they have grown: the far edge of each, that way along one axis. */
  const edgesAt = (stroke: (typeof all)[number], place: Place, k: 0 | 1, way: number) => all.flatMap((other, s) => {
    if (other === stroke || other.kind === 'dot') return []
    const runs = straightRuns(other)
    const slanting = runs.length - 1
    return runs.flatMap(({ from, to }, i) => {
      const flat = from[k] === to[k]
      if (flat ? from[k] !== place[k] || !between(place[1 - k], from[1 - k], to[1 - k]) : k === 1 || i !== slanting || from[1] === to[1] || from[0] !== place[0] || from[1] !== place[1]) return []
      const own = grown?.get(`${s}:${i}`)
      // A hair short of a stroke that goes on past it, or the two edges show as one that is not quite straight.
      const past = flat && Math.min(from[1 - k], to[1 - k]) < place[1 - k] && Math.max(from[1 - k], to[1 - k]) > place[1 - k] ? 0.01 : 0
      if (own && !own.slant) return [own.middle[k] + way * (own.weight / 2 - past)]
      // The trunk of a leg, or the leg's own root.
      const foot = grown?.get(`${s}:${slanting}`)
      return foot?.slant && i >= slanting - 1 ? [other.points[i][k] + (way * foot.weight) / SLANT / 2] : []
    })
  })
  all.forEach((stroke) => {
    const { kind, at } = stroke
    const points = [...stroke.points]
    if (kind === 'dot') {
      const row = dots.filter((other) => other.at[0][1] === at[0][1])
      const xs = row.map((other) => other.points[0][0])
      const turned = row.length === 2 && points[0][0] === Math.max(...xs) && points[0][1] <= HIGH * 0.48 && Math.abs(xs[0] - xs[1]) >= 7
      const own = grown?.get(`${all.indexOf(stroke)}:0`)
      shapes.push(shape([dot(hand, own ? own.middle : points[0], own ? own.weight / 2 : drop, turned)], 1.5, 0.85))
      ink.push({ from: points[0], to: points[0], weight: drop * 2.3, dot: true })
      return
    }
    if (points.length < 2) return
    const count = points.length
    const last = points[count - 1]
    const closed = count > 3 && points[0][0] === last[0] && points[0][1] === last[1]
    const weights = points.slice(1).map((to, i) => {
      const from = points[i]
      if (to[0] === from[0]) return upright
      if (to[1] === from[1]) return level
      return Math.abs(to[1] - from[1]) < Math.abs(to[0] - from[0]) * 0.75 ? Math.max(level, upright * 0.72) : upright * SLANT
    })
    const legged = !closed && sweeps(at, across.at, down.at)
    if (grown) {
      // Each run moves to the middle of what it grew into; a corner goes with both of its runs.
      points.slice(1).forEach((_, i) => {
        const own = grown.get(`${all.indexOf(stroke)}:${i}`)
        if (!own) return
        weights[i] = own.weight
        if (own.slant) return
        for (const end of closed && i === count - 2 ? [i, 0, count - 1] : [i, i + 1]) {
          const to = [...points[end]] as [number, number]
          to[own.across] = own.middle[own.across]
          points[end] = to
          if (closed && end === 0) points[count - 1] = [...points[0]]
        }
      })
    }
    // Where the leg leaves, once the bar it leaves has grown.
    const before = points[count - 2]
    // An end reaches the far edge of whatever stroke stands on its line: edges meet in the ink, not in the middle lines.
    if (!closed) {
      for (const [end, next] of legged ? [[0, 1]] : [[0, 1], [count - 1, count - 2]]) {
        for (const k of [0, 1] as const) {
          if (at[end][1 - k] !== at[next][1 - k]) continue
          const { half, hasBar } = axes[k]
          const reach = Math.max(0.03, half[at[end][k]] - (hasBar[at[end][k]] ? 0.04 : 0))
          const to = [...points[end]] as [number, number]
          const way = Math.sign(to[k] - points[next][k])
          const edges = grown ? edgesAt(stroke, at[end], k, way) : []
          to[k] = edges.length ? way * Math.max(...edges.map((edge) => way * edge)) : to[k] + way * reach
          points[end] = to
        }
      }
    }
    const runs = points.slice(1).map((to, i): Ink => ({ from: points[i], to, weight: weights[i] }))
    if (closed) {
      ink.push(...runs)
      bones.push({ start: stroke.points[0], sides: stroke.points.slice(1).map(line) })
      shapes.push(shape(ribbon(points.slice(0, -1), weights, hand, Math.max(Math.min(0.9, hand.corner), cornerOf(stroke, all, { upright, level }, hand)), true)))
      return
    }
    if (!legged) {
      bones.push({ start: stroke.points[0], sides: stroke.points.slice(1).map(line) })
      ink.push(...runs)
      const starts = points[0][0] === points[1][0]
      const free = starts && points[0][1] < 0.1 && !down.hasBar[at[0][1]]
      const stem = count === 2 && starts
      shapes.push(shape(ribbon(points, weights, free ? hand : { ...hand, blade: undefined }, hand.corner, false), stem ? 2 : 3, stem ? 1 : 0))
      return
    }
    const trunk = count >= 3 && points[count - 3][0] === before[0] && points[count - 3][1] < before[1]
    const head = points.slice(0, trunk ? -2 : -1)
    ink.push(...runs.slice(0, -1), ...legInk(before, last, upright, !!hand.straight))
    const bars = trunk || head.length > 1 ? [] : all.flatMap((other, s) => (other === stroke || other.kind === 'dot' ? [] : straightRuns(other).flatMap(({ from, to }, i) => (from[1] === to[1] && from[1] === at[0][1] && between(at[0][0], from[0], to[0]) ? [grown?.get(`${s}:${i}`) ?? { middle: before, weight: level }] : []))))
    const onBar = bars.length > 0
    // Where a stem stands in for the trunk, the leg starts at its bend, or the trunk shows beside the stem.
    const stood = trunk && !!grown && all.some((other) => other !== stroke && other.kind !== 'dot' && straightRuns(other).some(({ from, to }) => from[0] === to[0] && from[0] === at[count - 2][0] && Math.min(from[1], to[1]) <= at[count - 3][1] && Math.max(from[1], to[1]) > at[count - 2][1]))
    const own = grown ? weights[count - 2] / SLANT : upright
    // A bend out of a bar starts at the top of what that has become; a leg under one starts inside it, so the slit round the
    // leg takes nothing from what stands above.
    const bar = head.length > 1 && head[head.length - 1][1] === head[head.length - 2][1] ? weights[head.length - 2] : level
    const top = onBar ? Math.max(...bars.map(({ middle }) => middle[1])) : (trunk && !stood ? points[count - 3][1] : before[1]) - (head.length > 1 ? bar / 2 : 0)
    const falls = last[1] - before[1]
    const stem = Math.max(-Infinity, ...all.flatMap((other) => (other === stroke || other.kind === 'dot' ? [] : straightRuns(other).flatMap(({ from, to }, i) => (from[0] === to[0] && from[0] === at[count - 2][0] && Math.min(from[1], to[1]) <= at[count - 2][1] && Math.max(from[1], to[1]) > at[count - 2][1] ? [Math.max(other.points[i][1], other.points[i + 1][1])] : [])))))
    // It turns once it is clear of the bar: a bend inside the bar would show as a nick where the two meet.
    const bent = grown && (head.length > 1 || onBar) && !trunk && stem === -Infinity ? Math.min(onBar ? Math.min(...bars.map(({ middle, weight }) => middle[1] + weight / 2)) : before[1] + bar / 2, before[1] + falls * 0.45) : before[1]
    const deep = Math.min(Math.max(hand.foot * (level / hand.level), 0.3), falls * 0.6)
    const reach = Math.abs(last[0] - before[0]) > 0.52 * (across.high - across.low)
    const stemmed = stood || !trunk && all.some((other) => other !== stroke && other.kind !== 'dot' && (straightRuns(other).some(({ from, to }) => from[0] === to[0] && from[0] === at[at.length - 2][0] && Math.max(from[1], to[1]) > at[at.length - 2][1])
      || (last[0] > before[0] && other.points.length < 4 && other.points[other.points.length - 1][0] < before[0] && Math.abs(other.points[other.points.length - 2][0] - before[0]) < 0.3)))
    const outline = leg(reach && hand.boot ? { ...hand, boot: undefined, straight: true } : hand, [before[0], top], bent, last, own, level, deep, stemmed, stem)
    // A leg to the right lies under its stem; one to the left lies over the rest, unless it is short and stands on something.
    const [x0, y0] = stroke.points[0]
    const paired = all.some((other) => other !== stroke && other.points.length === 2 && other.points[0][0] === x0 && other.points[0][1] === y0)
    // A stem that hangs from a leg is cut off a slit under it; the leg stays whole.
    const holds = last[0] < before[0] && all.some((other) => {
      if (other === stroke || other.points.length !== 2) return false
      const [head, foot] = other.points
      return head[0] === foot[0] && head[0] > last[0] && head[0] <= before[0] && head[1] > y0 && head[1] < last[1] && foot[1] > last[1]
    })
    if (holds) shapes.push(shape([outline], 2.5, 1))
    else if (last[0] > before[0]) shapes.push(shape([outline], 0))
    else if (falls < 1.7 * level) shapes.push(shape([outline], 3))
    else if (falls < (hand.straight ? Infinity : 3.4) * upright && !paired) shapes.push(shape([outline], 0))
    else shapes.push(shape([outline], 1, 1))
    if (head.length > 1) {
      const [end, from] = [head[head.length - 1], head[head.length - 2]]
      if (end[1] === from[1]) head[head.length - 1] = [end[0] + (Math.sign(end[0] - from[0]) * own) / 2, end[1]]
      shapes.push(shape(ribbon(head, weights.slice(0, head.length - 1), hand, hand.corner, false)))
    }
    const bend: Point = [before[0], Math.max(before[1], last[1] - Math.abs(last[0] - before[0]) * 2)]
    bones.push({ start: stroke.points[0], sides: hand.straight ? points.slice(1).map(line) : [...points.slice(1, -1).map(line), line(bend), quarter(bend, [bend[0], last[1]], last)] })
  })
  return { shapes: shapes.sort((a, b) => a.layer - b.layer), bones, ink }
}

/** A slanting stroke against an upright, and the most one weighs where the strokes fill the character, against the hand's upright. */
const SLANT = 0.94
const STEEP = 1.15
/** The same for one that crosses another. */
const CROSSED = 0.55
/** How much larger a dot starts out there. */
const DROP_FULL = 1.18

/** Whether two slanting runs cross somewhere between their ends. */
function crosses([a, b]: [Point, Point], [c, d]: [Point, Point]): boolean {
  const side = ([px, py]: Point, [qx, qy]: Point, [x, y]: Point) => (qx - px) * (y - py) - (qy - py) * (x - px)
  return side(a, b, c) * side(a, b, d) < -0.01 && side(c, d, a) * side(c, d, b) < -0.01
}

/** What each straight run and dot of a character grows into, by stroke and run. */
function filled(all: { kind: Stroke['kind']; at: Place[]; points: Point[] }[], [across, down]: [Axis, Axis], { upright, level }: Weights, drop: number, hand: Hand, slit: number) {
  const blocks: Block[] = []
  const names: string[] = []
  const slants = all.flatMap(({ kind, points }, s) => (kind === 'dot' ? [] : points.slice(1).flatMap((to, i) => (points[i][0] === to[0] || points[i][1] === to[1] ? [] : [{ s, from: points[i], to }]))))
  all.forEach(({ kind, at, points }, s) => {
    if (kind === 'dot') {
      const [x, y] = points[0]
      blocks.push({ low: [x - drop, y - drop], high: [x + drop, y + drop], dot: true })
      names.push(`${s}:0`)
      return
    }
    const legged = at.length > 1 && sweeps(at, across.at, down.at)
    points.slice(1).forEach((to, i) => {
      const from = points[i]
      let [x0, x1, y0, y1] = [Math.min(from[0], to[0]), Math.max(from[0], to[0]), Math.min(from[1], to[1]), Math.max(from[1], to[1])]
      if (from[0] === to[0] || from[1] === to[1]) {
        const k = from[1] === to[1] ? 1 : 0
        // An open end is drawn out to the far edge of what stands on its line.
        const along = k ? 0 : 1
        const own = [across, down][along]
        const past = (end: number) => Math.max(0.03, own.half[at[end][along]] - (own.hasBar[at[end][along]] ? 0.04 : 0))
        const closed = at.length > 3 && at[0][0] === at[at.length - 1][0] && at[0][1] === at[at.length - 1][1]
        const ends = closed ? [] : [...(i ? [] : [0]), ...(i === points.length - 2 ? [points.length - 1] : [])]
        for (const end of ends) {
          const low = points[end][along] < points[end ? end - 1 : 1][along]
          if (along && low) y0 -= past(end)
          else if (along) y1 += past(end)
          else if (low) x0 -= past(end)
          else x1 += past(end)
        }
        const inLeg = legged && i >= points.length - 3
        // The trunk of a leg gets heavier with the leg.
        if (inLeg && !k && i === points.length - 3) {
          blocks.push({ slant: s * 100 + i + 1, most: Infinity, low: [x0 - upright / 2, y0], high: [x1 + upright / 2, y1] })
          names.push('')
          return
        }
        blocks.push(k ? { low: [x0, y0 - level / 2], high: [x1, y1 + level / 2], across: 1 } : { low: [x0 - upright / 2, y0], high: [x1 + upright / 2, y1], ...(inLeg ? {} : { across: 0 as const }) })
        names.push(`${s}:${i}`)
        return
      }
      // Two that cross stay lighter, or the white between their arms and feet closes; so does a short or narrow one.
      const crossed = slants.some((other) => other.s !== s && crosses([from, to], [other.from, other.to]))
      const most = Math.min(hand.upright * (crossed ? CROSSED : STEEP), crossed ? 0.32 * (x1 - x0) : Infinity, (x1 - x0 > 1.5 * (y1 - y0) ? 0.4 : 0.6) * (y1 - y0))
      const weight = Math.max(Math.min(upright * SLANT, most), slit)
      for (const { from: a, to: b } of legInk(from, to, upright, !!hand.straight)) {
        blocks.push({ slant: s * 100 + i, most, low: [Math.min(a[0], b[0]) - weight / 2, Math.min(a[1], b[1])], high: [Math.max(a[0], b[0]) + weight / 2, Math.max(a[1], b[1])] })
        names.push(`${s}:${i}`)
      }
    })
  })
  const edge = (side: 'low' | 'high', pick: typeof Math.min): Point => [pick(...blocks.map((block) => block[side][0])), pick(...blocks.map((block) => block[side][1]))]
  swell(blocks, slit, slit / 2, [hand.upright * hand.full!, hand.level * hand.full!], { low: edge('low', Math.min), high: edge('high', Math.max) })
  return new Map(blocks.flatMap(({ low, high, across: k, dot: spot, slant }, n) => (k === undefined && !spot && slant === undefined ? [] : [[names[n], { slant: slant !== undefined, across: k ?? 0, middle: [(low[0] + high[0]) / 2, (low[1] + high[1]) / 2] as Point, weight: high[k ?? 0] - low[k ?? 0] }] as const])))
}

/** A frame's round corner stops short of the first stroke that meets the frame. */
function cornerOf(frame: { points: Point[] }, all: { kind: Stroke['kind']; points: Point[] }[], { upright, level }: Weights, hand: Hand): number {
  const [xs, ys] = [frame.points.map(([x]) => x), frame.points.map(([, y]) => y)]
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
  // A cut corner leaves a side between it and the next one.
  let most = hand.cut ? Math.min(hand.corner, 0.32 * (x1 - x0 + upright), 0.32 * (y1 - y0 + level)) : hand.corner
  for (const other of all) {
    if (other === frame || other.kind === 'dot') continue
    const { points } = other
    for (const [end, next] of [[points[0], points[1]], [points[points.length - 1], points[points.length - 2]]]) {
      if (!next) continue
      if (end[1] === next[1] && end[1] > y0 + 0.1 && end[1] < y1 - 0.1 && Math.min(Math.abs(end[0] - x0), Math.abs(end[0] - x1)) < upright * 0.6) most = Math.min(most, Math.min(end[1] - y0, y1 - end[1]) - level * 0.3)
      if (end[0] === next[0] && end[0] > x0 + 0.1 && end[0] < x1 - 0.1 && Math.min(Math.abs(end[1] - y0), Math.abs(end[1] - y1)) < level * 0.6) most = Math.min(most, Math.min(end[0] - x0, x1 - end[0]) - upright * 0.3)
    }
  }
  return most
}

function legInk([x, y]: Point, [endX, endY]: Point, weight: number, straight: boolean): Ink[] {
  const bend = Math.max(y, endY - Math.abs(endX - x) * 1.8)
  let from: Point = [x, bend]
  return [{ from: [x, y], to: from, weight }, ...Array.from({ length: 6 }, (_, i): Ink => {
    const t = (i + 1) / 6
    const [across, down] = straight ? [t, t] : [1 - Math.cos((t * Math.PI) / 2), Math.sin((t * Math.PI) / 2)]
    const to: Point = [x + (endX - x) * across, bend + (endY - bend) * down]
    const own = { from, to, weight: weight * 0.7 }
    from = to
    return own
  })]
}

export interface Solved {
  /** The weight the first character came out with. */
  weights: Weights
  /** The characters with their heads and feet set by eye, and how black each square is. */
  finish: () => { characters: Character[]; black: number[] }
}

/** Solves characters that belong to one word, each in a face of its own width. `slit` is the least white; half of it is the step of the grid. */
export function solve(trees: Tree[], faces: number[], hand: Hand, slit: number): Solved {
  const step = slit / 2
  const drafts = trees.map((tree, i) => draftOf(tree, faces[i]))
  const reaches = drafts.map(({ face, narrow }) => {
    const side = SIDE + narrow * face * SLIM
    return [[side, face - side], [HEAD, HIGH - HEAD]] as [Place, Place]
  })
  const weights = drafts.map((draft): Weights => {
    const [uprights, levels] = [mostMet(draft, 0), mostMet(draft, 1)]
    return { upright: Math.min(hand.upright, draft.face / (uprights + (uprights - 1) * 0.3)), level: Math.min(hand.level, HIGH / (levels + (levels - 1) * 0.3)) }
  })
  const lightest = (k: keyof Weights) => Math.min(...weights.map((own) => own[k]))
  /** On the grid, strokes of a kind stay alike: at most one step heavier than the lightest, or by the share it may be lighter. */
  const alike = () => {
    // Strokes that fill a character even themselves out later.
    if (hand.full) return
    const most = (k: keyof Weights, by: number) => Math.max(lightest(k) + by, Math.floor(lightest(k) / LIGHTEST / by + 0.02) * by)
    const [upright, level] = [most('upright', 2 * step), most('level', step)]
    for (const own of weights) Object.assign(own, { upright: Math.min(own.upright, upright), level: Math.min(own.level, level) })
  }
  /** Half a dot, the same all through the word. */
  let drop = 1.1

  const axisFor = (i: number, k: 0 | 1): Axis => {
    const draft = drafts[i]
    const { strokes, levels } = draft
    const o = k ? 0 : 1
    const [own, other] = [levels[k].drawn, levels[o].drawn]
    const [weight, crossing] = k ? [weights[i].level, weights[i].upright] : [weights[i].upright, weights[i].level]
    const marks: Mark[] = []
    const level: [at: number, from: number, to: number][] = []
    const slants: [number, number, number][] = []
    strokes.forEach((stroke, s) => {
      const { kind, at, part, span } = stroke
      const mark = (one: Pick<Mark, 'at' | 'half' | 'from' | 'to' | 'kind'>) => marks.push({ ...one, stroke: s, part, span })
      if (kind === 'dot') {
        const middle = other[at[0][o]]
        mark({ at: at[0][k], half: hand.dot === 'slant' ? drop * 1.3 : drop, from: middle - drop - 0.4, to: middle + drop + 0.4, kind: 'dot' })
        return
      }
      if (at.length < 2) return
      const legged = sweeps(at, levels[0].drawn, levels[1].drawn)
      for (const { from, to } of straightRuns(stroke)) {
        const [low, high] = [Math.min(other[from[o]], other[to[o]]), Math.max(other[from[o]], other[to[o]])]
        if (from[k] === to[k]) mark({ at: from[k], half: weight / 2, from: low - crossing / 2, to: high + crossing / 2, kind: 'bar' })
        else if (from[o] === to[o]) level.push([other[from[o]], Math.min(own[from[k]], own[to[k]]), Math.max(own[from[k]], own[to[k]])])
        else {
          // A leg that leaves a stem half way down needs room beside it.
          const leaves = !k && strokes.some((stem) => stem !== stroke && stem.kind !== 'dot' && straightRuns(stem).some((run) => run.from[0] === run.to[0] && run.to[0] === from[0] && Math.min(run.from[1], run.to[1]) <= from[1] && Math.max(run.from[1], run.to[1]) > from[1]))
          slants.push([Math.min(from[k], to[k]), Math.max(from[k], to[k]), leaves ? weight / 2 + slit + 1.7 : 0])
        }
      }
      for (const [end, next] of [[0, 1], [at.length - 1, at.length - 2]]) {
        const [from, to] = [at[end], at[next]]
        if (from[k] === to[k]) continue
        const middle = other[from[o]]
        const foot = k === 1 && end > 0 && legged
        let half = foot ? weight / 2 : 0
        if (!k && from[1] !== to[1] && (hand.straight || !end || !legged)) {
          const flatter = Math.min(1.6, Math.hypot(1, (own[from[0]] - own[to[0]]) / Math.max(0.1, Math.abs(other[from[1]] - other[to[1]]))))
          half = hand.straight && at.length === 2 && !legged ? Math.ceil(((weight / 2) * flatter) / step - 0.1) * step : weight / 2
        }
        mark({ at: from[k], half, from: middle - crossing / 2, to: middle + crossing / 2, kind: foot ? 'foot' : 'end' })
      }
    })
    return axisOf({
      drawn: own,
      marks,
      reach: reaches[i][k],
      slit,
      inked: (at, from, to) => level.some(([middle, low, high]) => Math.abs(middle - at) < crossing / 2 && low <= from + 0.05 && high >= to - 0.05),
      slants,
      steep: k ? 1.9 * weight + 1 : 1,
      arm: hand.arm,
      ...(k ? { shares: [], kept: unders(draft, weights[i], drop, slit, hand) } : { beside: Math.max(slit, BESIDE), ...besides(draft, slit) }),
    })
  }
  /** Axes solved before: the same weights come up again and again. */
  const known = new Map<string, Axis>()
  const settled = (i: number) => ([0, 1] as const).map((k): Axis => {
    const key = [i, k, weights[i].upright, weights[i].level, drop, ...reaches[i][k]].join()
    let axis = known.get(key)
    if (!axis) {
      axis = axisFor(i, k)
      relax(axis)
      known.set(key, axis)
    }
    return { ...axis, at: [...axis.at] }
  }) as [Axis, Axis]

  /** The hand's own contrast, and an upright never lighter than a level stroke. */
  const matched = (own: Weights) => {
    own.level = Math.min(own.level, own.upright * LEVEL_OF_UPRIGHT)
    own.upright = Math.min(own.upright, own.level * hand.contrast)
  }
  const evened = () => {
    for (const k of ['upright', 'level'] as const) {
      const most = lightest(k) / LIGHTEST
      for (const own of weights) own[k] = Math.min(own[k], most)
    }
    weights.forEach(matched)
  }

  // Lighter, until no slit of the character closes.
  weights.forEach((own, i) => {
    matched(own)
    for (let round = 0; round < 14; round += 1) {
      const [across, down] = settled(i).map(({ pairs, at }) => Math.max(0, ...pairs.map((pair) => (pair.white || pair.arm ? pair.least - (pair.arm ? 0.12 : 0.02) - (at[pair.j] - at[pair.i]) : 0))))
      if (Math.max(across, down) < 0.12) break
      if (across > 0.1) own.upright *= 0.95
      if (down > 0.1) own.level *= 0.95
      matched(own)
    }
  })
  evened()
  evened()
  // Then onto the grid. An upright is a whole number of slits, so that a stem can stand in the exact middle.
  for (const own of weights) {
    own.upright = whole(own.upright, step, 2)
    own.level = whole(Math.min(own.level, Math.max(own.upright * LEVEL_OF_UPRIGHT, own.upright - step)), step)
  }
  drop = Math.max(0.95, Math.min(lightest('upright') * 0.6, lightest('level') * 0.68)) * (hand.full ? DROP_FULL : 1)

  /** Whether a character stands on the grid at its weight with every slit open. */
  const fits = (i: number, first?: number[]): { holds: boolean; whites: number[] } => {
    let off = 0
    const whites: number[] = []
    for (const axis of settled(i)) {
      onSteps(axis, step)
      const { at, half, pairs, low, high } = axis
      for (const pair of pairs) {
        if (pair.white || pair.arm) off = Math.max(off, pair.least - (at[pair.j] - at[pair.i]))
        if (pair.open) whites.push(at[pair.j] - at[pair.i] - half[pair.i] - half[pair.j])
      }
      at.forEach((value, n) => { off = Math.max(off, low + half[n] - value, value + half[n] - high, n && value <= at[n - 1] ? 9 : 0) })
    }
    // A white that was open does not shut down to a slit to feed the strokes round it.
    return { holds: off < step * 0.3 && !(first && whites.some((white, n) => white < 4 * step - 0.01 && white < 0.5 * first[n])), whites }
  }
  const open = weights.map((own, i) => {
    let now = fits(i)
    for (let round = 0; round < 4 && !now.holds; round += 1) {
      if (own.level < own.upright - 1.5 * step) {
        if (own.upright < 6 * step) break
        own.upright -= 2 * step
        own.level = Math.min(own.level, own.upright - step)
      } else if (own.level > 4 * step) own.level -= step
      else break
      now = fits(i)
    }
    return now.whites
  })
  alike()
  // Each character takes the next step of weight for as long as it fits, and stays within a slit of the lightest.
  for (let round = 0, won = true; round < 12 && won; round += 1) {
    won = false
    const [lowUpright, lowLevel] = [lightest('upright'), lightest('level')]
    weights.forEach((own, i) => {
      for (const [more, thicker] of [[2, 1], [2, 0], [0, 1]]) {
        const was = { ...own }
        const [upright, level] = [own.upright + more * step, own.level + thicker * step]
        if (upright > Math.min(hand.upright * 1.04, lowUpright + 2 * step + 0.01) || level > Math.min(hand.level * 1.04, lowLevel + step * 1.5 + 0.01)) continue
        if (level > upright - step * 0.9 || upright > level * hand.contrast + step * 0.6) continue
        Object.assign(own, { upright, level })
        if (fits(i, open[i]).holds) {
          won = true
          break
        }
        Object.assign(own, was)
      }
    })
  }
  drop = Math.max(2 * step, lightest('upright') / 2) * (hand.full ? DROP_FULL : 1)

  /** All characters laid out, their level strokes on shared rows where they nearly agree. */
  const lay = (fill = false) => {
    const all = drafts.map((_, i) => settled(i))
    const rows = all.map(([, down]) => down)
    for (let round = 0; round < 4; round += 1) shared(rows, RAIL).forEach((rails, i) => relax(rows[i], rails))
    shared(rows, 0.45).forEach((rails, i) => rails.forEach((to, n) => {
      const { at, pairs } = rows[i]
      const closes = pairs.some((pair) => pair.white && (pair.i === n || pair.j === n) && (pair.i === n ? at[pair.j] - to : to - at[pair.i]) < pair.least - 0.04)
      if (n && n < at.length - 1 && !closes) at[n] = to
    }))
    return all.map((axes, i) => {
      axes.forEach((axis) => onSteps(axis, step))
      const whites = axes.flatMap(({ at, half, pairs }) => pairs.filter((pair) => pair.open).map(({ i: a, j: b }) => at[b] - at[a] - half[a] - half[b]))
      return { ...drawn(drafts[i], axes, weights[i], drop, hand, slit, fill), whites }
    })
  }
  const blacks = (laid: ReturnType<typeof lay>) => laid.map(({ ink }, i) => blackOf(ink, Math.max(faces[i], HIGH)) / (faces[i] * HIGH))
  let laid = lay()
  for (let round = 0; round < 7; round += 1) {
    const black = blacks(laid)
    const closed = laid.map(({ whites }, i) => Math.min(...whites) <= slit * 0.72 || black[i] / (1 - 0.5 * drafts[i].narrow) > FULL)
    if (!closed.includes(true)) break
    weights.forEach((own, i) => {
      if (!closed[i]) return
      if (own.level > own.upright - step * 0.5) own.level -= step
      else {
        own.upright -= step * 2
        own.level -= step
      }
      own.upright = Math.max(own.upright, 2 * step)
      own.level = Math.max(own.level, 2 * step)
    })
    alike()
    laid = lay()
  }

  const finish = () => {
    for (let round = 0; round < 5; round += 1) {
      laid.forEach(({ ink }, i) => {
        const { face, narrow } = drafts[i]
        const [across, down] = reaches[i]
        const side = Math.round((slit + narrow * face * SLIM) / step) * step
        across[0] = side
        across[1] = face - side
        const by = (room: number, under: boolean) => {
          const next = Math.min(HEAD, Math.max(0, room + 0.6 * (HEADROOM - headroom(ink, face, under))))
          return round > 2 ? Math.round(next / step) * step : next
        }
        down[0] = by(down[0], false)
        down[1] = HIGH - by(HIGH - down[1], true)
      })
      laid = lay()
    }
    if (hand.full) laid = lay(true)
    return { characters: laid.map(({ shapes, bones }, i) => ({ shapes, bones, weights: weights[i] })), black: blacks(laid) }
  }
  return { weights: weights[0], finish }
}
