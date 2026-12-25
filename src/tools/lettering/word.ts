import { moved, letterIn } from '../pieces/bend'
import type { Segment } from '../../shape/path'
import { treeOf, type Tree } from './bones'
import { drawCharacter, shifted, widthShares, type Drawn, type Style } from './character'
import type { Outline } from './pen'
import { spaced } from './spacing'

/* A word: one weight for all its characters, rows of one width. */

/** No character may be this much heavier than the lightest. */
const HEAVIER = 1.2
/** The gap between characters and between rows, in gaps of the style. */
const APART = 1.2
const ROWS_APART = 1.6

const corners = (radius: number) => ({ topLeft: radius, topRight: radius, bottomRight: radius, bottomLeft: radius })
const base: Style = { width: 1000, height: 1000, upright: 160, level: 143, gap: 38, most: 150, slant: 'broken', steep: 1.6, cut: 'axis', corners: corners(0), bend: 0, inner: 0, dots: 'square', fan: [0.72, 1.2] }

export const STYLES = {
  cut: base,
  curved: { ...base, fan: [0.62, 1.3], upright: 148, level: 132, gap: 40, slant: 'sweep', corners: { ...corners(0), topRight: 230 } },
  round: { ...base, fan: [0.9, 1.04], upright: 106, level: 100, gap: 56, slant: 'sweep', cut: 'square', corners: corners(210), bend: 60, inner: 14, cap: 51, dots: 'round' },
  heavy: { ...base, width: 1080, fan: [0.72, 1.12], upright: 200, level: 172, gap: 42, most: 90, slant: 'sweep', corners: { ...corners(0), topRight: 200, bottomRight: 200 } },
  tall: { ...base, width: 720, height: 1400, fan: [0.75, 1.15], upright: 134, level: 118, gap: 36, steep: 2.4 },
  seamed: { ...base, fan: [0.86, 1.3], upright: 186, level: 160, gap: 40, seam: 32, most: 150, slant: 'sweep', corners: { ...corners(0), topRight: 250 } },
} satisfies Record<string, Style>
export type StyleName = keyof typeof STYLES

/** One character of the picture, in the word's own units. `accent` strokes are drawn in the second colour. */
export interface Letter {
  drawn: Drawn[]
  accent?: true
  /** The row it stands in, the first being 0. */
  row?: number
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

/** The least and most the ends of the characters' sides have across (0) or down (1). */
function spanOf(characters: Drawn[][], k: 0 | 1): [number, number] {
  const ends = characters.flatMap((drawn) => drawn.flatMap(({ outlines }) => outlines.flatMap(({ sides }) => sides.map(({ points }) => points[points.length - 1][k]))))
  return [Math.min(...ends), Math.max(...ends)]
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
  let [top, floor] = [0, 0]
  sized.forEach((plan, row) => {
    const set = (wider: number): Drawn[][] => {
      const characters = plan.map((item): Drawn[] => {
        const width = item.width * wider
        return item.tree
          ? drawCharacter(item.tree, style, width, most).drawn
          : [{ outlines: outlinesOf(moved(item.letter.outline, (point) => ({ x: point.x * width, y: point.y * style.height }))) }]
      })
      const places = spaced(characters, gap, style.height, step * style.height)
      return characters.map((drawn, i) => drawn.map((one) => shifted(one, [places[i], top + i * step * style.height])))
    }
    let drawn = set(1)
    if (sized.length > 1) {
      // A leg can end a little outside its character's frame: rows are brought to one width by their ink.
      // The ink does not follow the frames evenly, so the closest of a few tries is taken.
      const off = (characters: Drawn[][]) => {
        const [left, right] = spanOf(characters, 0)
        return (right - left) / widest
      }
      let [wider, now, low, high] = [1, off(drawn), 0, Infinity]
      let best = Math.abs(now - 1)
      for (let i = 0; i < 8 && best > 0.005; i += 1) {
        if (now < 1) low = wider
        else high = wider
        const next = wider / now
        wider = next > low && next < high ? next : (low + high) / 2
        const tried = set(wider)
        now = off(tried)
        if (Math.abs(now - 1) < best) [drawn, best] = [tried, Math.abs(now - 1)]
      }
      const [start] = spanOf(drawn, 0)
      drawn = drawn.map((character) => character.map((one) => shifted(one, [-start, 0])))
    }
    // A stroke can stand out above its frame: the row keeps clear of the one before it by its ink.
    const [head, foot] = spanOf(drawn, 1)
    const down = row ? Math.max(0, floor + gap - head) : 0
    floor = foot + down
    letters.push(...drawn.map((character) => ({ drawn: down ? character.map((one) => shifted(one, [0, down])) : character, row })))
    // The next row starts below this one's last character, however far that has stepped down.
    top += down + style.height + style.gap * ROWS_APART + step * style.height * Math.max(0, plan.length - 1)
  })
  return { letters, typed }
}
