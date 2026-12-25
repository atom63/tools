import type { Drawn } from './character'
import { reachOf } from './optical'
import { minus, outlineOf, type Outline, type Point, type Stroke } from './pen'

/*
 * Slits between strokes. Heavy strokes stay apart where a leg leaves the strokes it hangs on: everything within the
 * slit's width of the stroke above is taken off the leg, so the slit is as wide everywhere and follows the curve.
 */

/** Whether a stroke is a leg from end to end, and large enough to be one of its own: a low one falls to pieces when it is cut. */
function isLeg({ bone, turns, upright, level }: Stroke) {
  const [wide, high] = minus(bone[bone.length - 1], bone[0]).map(Math.abs)
  if (wide < 0.3 * upright || high < 1.9 * level || turns.has(0)) return false
  return bone.slice(1).every((to, i) => {
    const [dx, dy] = minus(to, bone[i])
    return turns.get(i)?.kind === 'sweep' || turns.get(i + 1)?.kind === 'sweep' || Math.min(Math.abs(dx), Math.abs(dy)) > 1
  })
}

/** Whether some part of a stroke slants or curves. */
const slants = ({ bone, turns }: Stroke) => bone.slice(1).some((to, i) => turns.get(i + 1)?.kind === 'sweep' || Math.min(...minus(to, bone[i]).map(Math.abs)) > 1)

/** Whether two legs set off from one place. */
const meets = ({ bone: a, upright }: Stroke, { bone: b }: Stroke) => {
  const top = (bone: Stroke['bone']) => (bone[0][1] < bone[bone.length - 1][1] ? bone[0] : bone[bone.length - 1])
  return Math.hypot(...minus(top(a), top(b))) < 0.8 * upright
}

interface Inked { outlines: Outline[]; stroke: Stroke }

/** The legs that are cut free, and the strokes they are cut free of. */
export function cutLegs(drawn: Drawn[]): { cut: Inked[]; above: Inked[] } {
  const strokes = drawn.flatMap(({ outlines, stroke }): Inked[] => (stroke ? [{ outlines, stroke }] : []))
  const legs = strokes.filter(({ stroke }) => isLeg(stroke))
  const others = strokes.filter((one) => !legs.includes(one))
  // A leg is cut free of the strokes it sets off from and of another leg's own stroke it runs through. A bar it meets
  // further down it grows together with, and one that only pokes out above a stroke stays whole.
  const over = legs.map(({ stroke: { bone, upright, level } }) => {
    const root = bone[0][1] < bone[bone.length - 1][1] ? bone[0] : bone[bone.length - 1]
    return others.filter(({ stroke }) => reachOf(root, stroke) < 0.4 * upright || (slants(stroke) && root[1] > Math.min(...stroke.bone.map(([, y]) => y)) + 0.3 * level))
  })
  return {
    cut: legs.filter((leg, i) => over[i].length || legs.some((other) => other !== leg && meets(leg.stroke, other.stroke))),
    above: others.filter((one) => over.some((list) => list.includes(one))),
  }
}

/** What is left of a character's strokes, as the picture of a mask: white stays. */
export function seams(characters: Drawn[][], pathOf: (outlines: Outline[]) => string, width: string): string {
  const halo = (outlines: Outline[], fill: string) => (outlines.length ? `<path d="${pathOf(outlines)}" fill="${fill}" stroke="#000" stroke-width="${width}" paint-order="stroke" />` : '')
  return characters.map((drawn) => {
    const { cut, above } = cutLegs(drawn)
    const foot = ({ bone }: Stroke) => (bone[0][1] > bone[bone.length - 1][1] ? bone[0] : bone[bone.length - 1])[0]
    // The leg that falls to the left goes over the one to the right, as it is written.
    const under = [...cut].sort((a, b) => foot(b.stroke) - foot(a.stroke)).map(({ outlines }) => halo(outlines, '#fff'))
    const whole = drawn.filter(({ stroke }) => !cut.some((leg) => leg.stroke === stroke)).flatMap(({ outlines }) => outlines)
    return `${under.join('')}${halo(above.flatMap(({ outlines }) => outlines), '#000')}<path d="${pathOf(whole)}" fill="#fff" />`
  }).join('')
}

/**
 * Straight strokes that end on the middle of another are let loose there: by the slit's width, at one end only, so a
 * bar across a box still hangs on its other side. This is what a word without legs has of the slits.
 */
export function loosened(drawn: Drawn[], slit: number): Drawn[] {
  const strokes = drawn.flatMap(({ stroke }) => stroke ?? [])
  return drawn.map((one) => {
    const { stroke } = one
    if (!stroke || stroke.bone.length !== 2) return one
    const [a, b] = stroke.bone
    const along = Math.abs(a[0] - b[0]) < 1 ? 1 : Math.abs(a[1] - b[1]) < 1 ? 0 : undefined
    if (along === undefined || Math.abs(a[along] - b[along]) < 1.7 * stroke.upright) return one
    const others = strokes.filter((other) => other !== stroke)
    /** The stroke an end stands on: one that runs across it and on to both sides. */
    const under = (point: Point) => others.find(({ bone }) => bone.slice(1).some((to, i) => {
      const from = bone[i]
      const across = 1 - along
      return Math.abs(from[along] - to[along]) < 1 && Math.abs(from[along] - point[along]) < 2 && Math.min(from[across], to[across]) < point[across] - stroke.upright && Math.max(from[across], to[across]) > point[across] + stroke.upright
    }))
    const last = (b[along] > a[along]) === (along === 0 || !under(a[1] < b[1] ? a : b))
    const [end, other] = last ? [b, a] : [a, b]
    const host = under(end) ?? under(other)
    if (!host) return one
    const moved = under(end) ? end : other
    const by = (along ? host.level : host.upright) / 2 + slit
    const still = moved === end ? other : end
    // What is left has to read as a stroke, not as a stub on the side it hangs on.
    const held = under(still)
    const left = Math.abs(a[along] - b[along]) - by - (held ? (along ? held.level : held.upright) / 2 : 0)
    if (left < (along ? stroke.upright : stroke.level)) return one
    const way = still[along] > moved[along] ? by : -by
    const to: Point = along ? [moved[0], moved[1] + way] : [moved[0] + way, moved[1]]
    const free = { ...stroke, bone: moved === b ? [a, to] : [to, b] }
    return { outlines: outlineOf(free), stroke: free }
  })
}
