import type { Drawn } from './character'
import { reachOf } from './optical'
import { minus, type Outline, type Stroke } from './pen'

/*
 * Slits between strokes. Heavy strokes stay apart where a leg leaves the strokes it hangs on: everything within the
 * slit's width of the stroke above is taken off the leg, so the slit is as wide everywhere and follows the curve.
 */

/** Whether a stroke is a leg from end to end, and wide enough to be one of its own. */
function isLeg({ bone, turns, upright, level }: Stroke) {
  const [wide, high] = minus(bone[bone.length - 1], bone[0]).map(Math.abs)
  if (wide < 1.05 * upright || high < 1.7 * level || turns.has(0)) return false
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

/** What is left of a character's strokes, as the picture of a mask: white stays. */
export function seams(characters: Drawn[][], pathOf: (outlines: Outline[]) => string, width: string): string {
  const halo = (outlines: Outline[], fill: string) => (outlines.length ? `<path d="${pathOf(outlines)}" fill="${fill}" stroke="#000" stroke-width="${width}" paint-order="stroke" />` : '')
  return characters.map((drawn) => {
    const strokes = drawn.flatMap(({ outlines, stroke }) => (stroke ? [{ outlines, stroke }] : []))
    const legs = strokes.filter(({ stroke }) => isLeg(stroke))
    const others = strokes.filter((one) => !legs.includes(one))
    // A leg is cut free of the strokes it sets off from and of another leg's own stroke it runs through. A bar it meets
    // further down it grows together with, and one that only pokes out above a stroke stays whole.
    const over = legs.map(({ stroke: { bone, upright, level } }) => {
      const root = bone[0][1] < bone[bone.length - 1][1] ? bone[0] : bone[bone.length - 1]
      return others.filter(({ stroke }) => reachOf(root, stroke) < 0.4 * upright || (slants(stroke) && root[1] > Math.min(...stroke.bone.map(([, y]) => y)) + 0.3 * level))
    })
    const cut = legs.filter((leg, i) => over[i].length || legs.some((other) => other !== leg && meets(leg.stroke, other.stroke)))
    const above = others.filter((one) => over.some((list) => list.includes(one)))
    const foot = ({ bone }: Stroke) => (bone[0][1] > bone[bone.length - 1][1] ? bone[0] : bone[bone.length - 1])[0]
    // The leg that falls to the left goes over the one to the right, as it is written.
    const under = [...cut].sort((a, b) => foot(b.stroke) - foot(a.stroke)).map(({ outlines }) => halo(outlines, '#fff'))
    const whole = drawn.filter(({ stroke }) => !cut.some((leg) => leg.stroke === stroke)).flatMap(({ outlines }) => outlines)
    return `${under.join('')}${halo(above.flatMap(({ outlines }) => outlines), '#000')}<path d="${pathOf(whole)}" fill="#fff" />`
  }).join('')
}
