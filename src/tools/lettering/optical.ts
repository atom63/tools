import type { Drawn } from './character'
import { cross, isClosed, long, minus, outlineOf, unit, type Point, type Stroke, type Swell } from './pen'

/*
 * What the eye corrects in a set of strokes that is only right by its numbers. The amounts are what five finished
 * heavy Chinese typefaces have in common, measured over 900 characters each.
 */

/** The white above a middle stroke is a little less than the white under it. */
const RISE = 0.026
export const lifted = (y: number, top: number, foot: number) => {
  const share = (y - top) / (foot - top)
  return share <= 0 || share >= 1 ? y : y - RISE * (foot - top) * share * (1 - share)
}

/** How much of the difference between a white and the others beside it the strokes take up, and the most they give. */
const EVEN = 0.4
const GROW = 0.13
const SHRINK = 0.14

interface Run {
  stroke: number
  run: number
  /** Where it lies across, and from where to where along. */
  at: number
  from: number
  to: number
  half: number
  /** Whether its right edge, going along it, is the one with the larger number. */
  rightIsFar: boolean
}

/** The upright (0) or the level (1) runs of the strokes. */
function runsOf(strokes: Stroke[], across: 0 | 1): Run[] {
  const along = across ? 0 : 1
  return strokes.flatMap((stroke, index) => stroke.bone.slice(1).flatMap((b, run): Run[] => {
    const a = stroke.bone[run]
    if (Math.abs(a[across] - b[across]) > 1 || Math.abs(a[along] - b[along]) < 1) return []
    const forward = b[along] > a[along]
    return [{ stroke: index, run, at: a[across], from: Math.min(a[along], b[along]), to: Math.max(a[along], b[along]), half: (across ? stroke.level : stroke.upright) / 2, rightIsFar: across ? forward : !forward }]
  }))
}

const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]
const beside = (a: Run, b: Run) => Math.min(a.to, b.to) - Math.max(a.from, b.from) > 0.4 * Math.min(a.to - a.from, b.to - b.from)

/** Strokes beside a large white get heavier towards it, and the ones that crowd each other lighter. */
function evened(strokes: Stroke[], swells: Swell[][], things: Point[]) {
  for (const across of [0, 1] as const) {
    const runs = runsOf(strokes, across)
    const whites = runs.flatMap((near) => {
      const far = runs.filter((run) => run.at > near.at + near.half && beside(near, run)).sort((a, b) => a.at - b.at)[0]
      // A white with a dot or a leg in it is not a white.
      const held = far && things.some((point) => point[across] > near.at + near.half && point[across] < far.at - far.half && point[across ? 0 : 1] > Math.max(near.from, far.from) && point[across ? 0 : 1] < Math.min(near.to, far.to))
      return far && !held ? [{ near, far, white: far.at - far.half - near.at - near.half }] : []
    })
    if (whites.length < 2) continue
    const usual = median(whites.map(({ white }) => white))
    for (const { near, far, white } of whites) {
      const wanted = (EVEN * (white - usual)) / 2
      for (const [run, isFar] of [[near, true], [far, false]] as const) {
        const by = Math.max(-2 * SHRINK * run.half, Math.min(2 * GROW * run.half, wanted)) / run.half
        const side = swells[run.stroke][run.run][isFar === run.rightIsFar ? 'right' : 'left']
        // Between two whites that ask for different things the smaller one is heard.
        const share = 1 + by
        if (side[0] === 1) side.fill(share)
        else side.fill(Math.min(side[0], share))
      }
    }
  }
}

/** How far a point lies from a stroke's middle line. */
export const reachOf = (point: Point, { bone }: Stroke) => Math.min(...bone.slice(1).map((b, i) => {
  const a = bone[i]
  const [run, off] = [minus(b, a), minus(point, a)]
  const share = Math.max(0, Math.min(1, (run[0] * off[0] + run[1] * off[1]) / (run[0] ** 2 + run[1] ** 2 || 1)))
  return Math.hypot(off[0] - share * run[0], off[1] - share * run[1])
}))

/** A slanting leg is thin where it leaves another stroke and opens towards its free end. */
function fanned(strokes: Stroke[], swells: Swell[][], [root, foot]: Fan) {
  strokes.forEach((stroke, index) => {
    const { bone, upright } = stroke
    if (isClosed(bone)) return
    const slants = bone.slice(1).map((to, i) => Math.min(Math.abs(to[0] - bone[i][0]), Math.abs(to[1] - bone[i][1])) > 1 || stroke.turns.get(i + 1)?.kind === 'sweep' || stroke.turns.get(i)?.kind === 'sweep')
    const joined = (point: Point) => strokes.some((other, i) => i !== index && reachOf(point, other) < 0.45 * upright)
    for (const last of [true, false]) {
      const end = last ? bone.length - 1 : 0
      let first = last ? slants.length - 1 : 0
      if (!slants[first] || joined(bone[end])) continue
      while (slants[first + (last ? -1 : 1)]) first += last ? -1 : 1
      const start = last ? first : first + 1
      if (start === (last ? 0 : bone.length - 1) && !joined(bone[start])) continue
      const legs = last ? slants.map((_, i) => i).slice(first) : slants.map((_, i) => i).slice(0, first + 1)
      const lengths = legs.map((i) => long(minus(bone[i + 1], bone[i])))
      const total = lengths.reduce((sum, length) => sum + length, 0)
      if (total < 2.4 * upright || bone[end][1] < bone[start][1] + stroke.level) continue
      // The upper edge goes on from the stroke the leg leaves, so the lower one makes the root thin.
      const upper = (bone[end][0] > bone[start][0]) === last ? 'left' : 'right'
      const lower = upper === 'left' ? 'right' : 'left'
      // After a corner of its own the leg keeps its outer edge and gets thin inside.
      const before = bone[start + (last ? -1 : 1)] as Point | undefined
      const turned = !!before && Math.abs(cross(unit(minus(bone[start], before)), unit(minus(bone[start + (last ? 1 : -1)], bone[start])))) > 0.1
      const [thin, wide] = [2 * root - 1, 2 * foot - 1]
      const curved = legs.length > 1 && stroke.turns.get(first + (last ? 1 : 0))?.kind === 'sweep'
      // A foot opens as far as the leg still comes down: beyond that its upper edge would turn up again.
      const comesDown = Math.abs(bone[end][1] - bone[end + (last ? -1 : 1)][1])
      const widest = Math.min(wide, 1 + (2 * comesDown) / stroke.level)
      legs.forEach((i, at) => {
        const way = (from: number, to: number): [number, number] => (last ? [from, to] : [to, from])
        const order = last ? at : legs.length - 1 - at
        const [from, to] = [order / legs.length, (order + 1) / legs.length]
        const open = (share: number) => thin + (wide - thin) * share
        // A curved leg stands flat on its line and opens upwards; a straight one keeps to its side and opens inwards.
        swells[index][i] = curved
          ? { [upper]: order ? way(1, widest) : turned ? way(thin, 1) : [1, 1], [lower]: order || turned ? [1, 1] : way(thin, 1) } as Swell
          : { [upper]: [1, 1], [lower]: way(open(from), open(to)) } as Swell
      })
    }
  })
}

/** How heavy a leg is at its root and at its foot, as shares of the stroke. */
export type Fan = readonly [root: number, foot: number]

/** The same strokes with their edges where the eye wants them. */
export function settled(drawn: Drawn[], fan: Fan): Drawn[] {
  const own = drawn.flatMap(({ stroke }) => stroke ?? [])
  const swells = own.map(({ bone }): Swell[] => bone.slice(1).map(() => ({ left: [1, 1], right: [1, 1] })))
  const slants = own.flatMap(({ bone }) => bone.slice(1).flatMap((to, i) => (Math.min(Math.abs(to[0] - bone[i][0]), Math.abs(to[1] - bone[i][1])) > 1 ? [bone[i], [(bone[i][0] + to[0]) / 2, (bone[i][1] + to[1]) / 2] as Point, to] : [])))
  const dots = drawn.flatMap(({ outlines, stroke }) => (stroke ? [] : outlines.flatMap(({ start, sides }) => [start, ...sides.map(({ points }) => points[points.length - 1])])))
  evened(own, swells, [...slants, ...dots])
  fanned(own, swells, fan)
  let at = -1
  return drawn.map((one) => {
    if (!one.stroke) return one
    at += 1
    const stroke = { ...one.stroke, swell: swells[at] }
    return { outlines: outlineOf(stroke), stroke }
  })
}
