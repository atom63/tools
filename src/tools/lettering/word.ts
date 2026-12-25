import { moved, letterIn } from '../pieces/bend'
import type { Segment } from '../../shape/path'
import { treeOf, type Tree } from './bones'
import { drawCharacter, shifted, widthShares, type Drawn, type Style } from './character'
import type { Outline } from './pen'

/* A word: one weight for all its characters, rows of one width. */

/** No character may be this much heavier than the lightest. */
const HEAVIER = 1.08
/** The gap between characters and between rows, in gaps of the style. */
const APART = 1.2
const ROWS_APART = 1.6

const corners = (radius: number) => ({ topLeft: radius, topRight: radius, bottomRight: radius, bottomLeft: radius })
const base: Style = { width: 1000, height: 1000, upright: 150, level: 124, gap: 38, most: 150, slant: 'broken', steep: 1.6, cut: 'axis', corners: corners(0), bend: 0, inner: 0, dots: 'square' }

export const STYLES = {
  cut: base,
  curved: { ...base, upright: 140, level: 118, gap: 40, slant: 'sweep', corners: { ...corners(0), topRight: 230 } },
  round: { ...base, upright: 104, level: 104, gap: 56, slant: 'sweep', cut: 'square', corners: corners(210), bend: 60, inner: 14, cap: 51, dots: 'round' },
  heavy: { ...base, width: 1080, upright: 195, level: 158, gap: 30, most: 90, corners: { ...corners(0), topRight: 200, bottomRight: 200 } },
  tall: { ...base, width: 720, height: 1400, upright: 130, level: 112, gap: 36, steep: 2.4 },
} satisfies Record<string, Style>
export type StyleName = keyof typeof STYLES

/** One character of the picture, in the word's own units. `accent` strokes are drawn in the second colour. */
export interface Letter {
  drawn: Drawn[]
  accent?: true
}

export interface Word {
  letters: Letter[]
  /** Characters nobody drew the bones of, set in a typeface instead. */
  typed: string[]
}

/** The characters this tool cannot draw itself. */
export const typedIn = (words: string) => [...words].filter((char) => char.trim() && !treeOf(char)).join('')

/** A character with bones, or one from a typeface. */
type Item = { tree: Tree; letter?: undefined } | { tree?: undefined; letter: NonNullable<ReturnType<typeof letterIn>> }

/** Path data as outlines. */
export const outlinesOf = (segments: Segment[]) =>
  segments.reduce<Outline[]>((all, segment) => {
    if (segment.to === 'M') return [...all, { start: [segment.points[0].x, segment.points[0].y], sides: [] }]
    const outline = all[all.length - 1]
    if (outline && segment.to === 'L') outline.sides.push({ to: 'L', points: [[segment.points[0].x, segment.points[0].y]] })
    if (outline && segment.to === 'C') {
      const [a, b, c] = segment.points
      outline.sides.push({ to: 'C', points: [[a.x, a.y], [b.x, b.y], [c.x, c.y]] })
    }
    return all
  }, [])

/** How far left and right the ends of the characters' sides lie. */
function acrossOf(characters: Drawn[][]): [number, number] {
  const across = characters.flatMap((drawn) => drawn.flatMap(({ outlines }) => outlines.flatMap(({ sides }) => sides.map(({ points }) => points[points.length - 1][0]))))
  return [Math.min(...across), Math.max(...across)]
}

/** Draws words, a space starting another row; `weight` is a share of the style's own, `step` how far each character stands under the one before, a share of its height. */
export function drawWord(words: string, name: StyleName, weight: number, step: number): Word {
  const asked: Style = STYLES[name]
  const style: Style = { ...asked, upright: asked.upright * weight, level: asked.level * weight, ...(asked.cap ? { cap: asked.cap * weight } : {}) }
  const gap = style.gap * APART
  const typed: string[] = []
  const rows = words.trim().split(/\s+/).map((row) => [...row].flatMap((char): Item[] => {
    const tree = treeOf(char)
    if (tree) return [{ tree }]
    const letter = letterIn(char, 'hanSans')
    typed.push(char)
    return letter ? [{ letter }] : []
  })).filter((row) => row.length)

  const plans = rows.map((row) => {
    const trees = row.flatMap(({ tree }) => tree ?? [])
    const shares = trees.length ? widthShares(trees, style) : []
    let at = 0
    return row.map((item) => {
      if (item.tree) {
        at += 1
        return { ...item, share: shares[at - 1] * style.width }
      }
      return { ...item, share: Math.min(1.1, Math.max(0.12, item.letter.wide)) * Math.min(style.width, style.height) }
    })
  })
  const total = (plan: { share: number }[]) => plan.reduce((sum, { share }) => sum + share, 0)
  // Every row is as wide as the widest: its characters get wider, not further apart.
  const widest = Math.max(0, ...plans.map((plan) => total(plan) + gap * (plan.length - 1)))
  const sized = plans.map((plan) => {
    const wider = (widest - gap * (plan.length - 1)) / total(plan)
    return plan.map((item) => ({ ...item, width: item.share * wider }))
  })
  const least = Math.min(...sized.flat().flatMap(({ tree, width }) => (tree ? [drawCharacter(tree, style, width).share] : [])))
  const most = Number.isFinite(least) ? Math.min(1, least * HEAVIER) : 1

  const letters: Letter[] = []
  sized.forEach((plan, row) => {
    const top = row * (style.height + style.gap * ROWS_APART + step * style.height * Math.max(0, plan.length - 1))
    const set = (wider: number): Drawn[][] => {
      let x = 0
      return plan.map((item, i) => {
        const width = item.width * wider
        const drawn: Drawn[] = item.tree
          ? drawCharacter(item.tree, style, width, most).drawn
          : [{ outlines: outlinesOf(moved(item.letter.outline, (point) => ({ x: point.x * width, y: point.y * style.height }))) }]
        const at = [x, top + i * step * style.height] as const
        x += width + gap
        return drawn.map((one) => shifted(one, at))
      })
    }
    let drawn = set(1)
    if (sized.length > 1) {
      // A leg can end a little outside its character's frame: rows are brought to one width by their ink.
      const [left, right] = acrossOf(drawn)
      drawn = set(widest / (right - left))
      const [start] = acrossOf(drawn)
      drawn = drawn.map((character) => character.map((one) => shifted(one, [-start, 0])))
    }
    letters.push(...drawn.map((character) => ({ drawn: character })))
  })
  return { letters, typed }
}
