import type { Segment } from '../../shape/path'
import { letterIn, moved } from '../pieces/bend'
import { treeOf } from './bones'
import { solve, type Character } from './characters'
import { HANDS, shape, type Hand, type HandName, type Shape } from './hands'
import { mapped, traced, type Outline, type Point } from './pen'
import { HIGH } from './strokes'

/*
 * A word: equal squares, one unit for every white in it. The unit is a slit between two strokes; heights, weights,
 * whites and the gaps between characters are whole or half slits.
 */

/** How many slits high the square may be. The word takes the number its strokes come out heaviest with. */
const SLITS = [28, 30, 32, 34, 36]
/** How wide the faces may get, all alike, before the strokes give up weight. */
const WIDTHS = [1, 1.08, 1.16, 1.24, 1.32]
/** An upright this heavy needs no wider face. */
const HEAVY = 2.7
/** A short row's faces get this much wider, at the most, before the row is scaled to the width of the others. */
const STRETCH = 1.7
/** The gaps two characters may have, in slits: two by the numbers, the others where the eye sees more or less white. */
const GAPS = [1.5, 2, 2.5, 3]
/** The same for a hand whose characters stand one slit apart. */
const TIGHT = [1, 1.5]
/** The gap between rows, in slits. */
const ROWS_APART = 2
/** Strokes that fill a character still start out as heavy as they can: this much for a unit of an upright. */
const FROM_START = 0.06
/** Lines read across a character to see its sides. */
const LINES = 240

/** One character of the picture, in the units of a square 20 high. */
export interface Letter {
  shapes: Shape[]
  /** The middle of its strokes; none for a character from a typeface. */
  bones: Outline[]
  /** How heavy its lightest strokes are. */
  thin: number
  /** The slit of its row. */
  slit: number
  /** The row it stands in, the first being 0. */
  row: number
}

export interface Word {
  letters: Letter[]
  /** Characters nobody drew the bones of, set in a typeface instead. */
  typed: string[]
  /** The gaps between the characters of each row, in slits. */
  gaps: number[][]
}

/** The characters this tool cannot draw itself. */
export const typedIn = (words: string) => [...words].filter((char) => char.trim() && !treeOf(char)).join('')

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

export const outlinesIn = (letters: Letter[]) => letters.flatMap(({ shapes }) => shapes.flatMap(({ outlines }) => outlines))

interface Sides { left: number; right: number; top: number; foot: number; lefts: number[]; rights: number[] }

/** How far a character's ink reaches, as a whole and line by line. */
function sidesOf(shapes: Shape[]): Sides {
  const sides: Sides = { left: Infinity, right: -Infinity, top: Infinity, foot: -Infinity, lefts: new Array(LINES).fill(Infinity), rights: new Array(LINES).fill(-Infinity) }
  const at = (y: number) => (y / HIGH) * LINES - 0.5
  for (const points of traced(shapes.flatMap(({ outlines }) => outlines))) {
    points.forEach((to, i) => {
      const from = points[i ? i - 1 : points.length - 1]
      sides.left = Math.min(sides.left, to[0])
      sides.right = Math.max(sides.right, to[0])
      sides.top = Math.min(sides.top, to[1])
      sides.foot = Math.max(sides.foot, to[1])
      const [low, high] = from[1] < to[1] ? [from, to] : [to, from]
      for (let line = Math.max(0, Math.ceil(at(low[1]))); line <= Math.min(LINES - 1, at(high[1])); line += 1) {
        const share = high[1] === low[1] ? 0 : (line - at(low[1])) / (at(high[1]) - at(low[1]))
        const x = low[0] + (high[0] - low[0]) * share
        sides.lefts[line] = Math.min(sides.lefts[line], x)
        sides.rights[line] = Math.max(sides.rights[line], x)
      }
    })
  }
  return sides
}

/** The nearest ink within two lines of each: the eye does not look into a crack. */
const smooth = (lines: number[], pick: (...values: number[]) => number) => lines.map((_, i) => pick(...lines.slice(Math.max(0, i - 2), i + 3)))

/** Where the characters of a row stand. Two slits between the nearest ink first; then each gap takes the step whose white comes nearest to what the row has on average. */
function apart(all: Sides[], slit: number, base: number): { places: number[]; gaps: number[] } {
  const deep = 4
  const pairs = all.slice(1).map((next, i) => {
    const before = all[i]
    const [rights, lefts] = [smooth(before.rights, Math.max), smooth(next.lefts, Math.min)]
    const touching = before.right - next.left
    const white = (gap: number) => rights.reduce((sum, right, line) => sum + Math.max(0, Math.min(deep, gap + (touching + lefts[line] - right) / slit)), 0) / LINES
    return { touching, white }
  })
  const mean = pairs.reduce((sum, { white }) => sum + white(base), 0) / (pairs.length || 1)
  const gaps = pairs.map(({ white }) => {
    const miss = (gap: number) => Math.abs(white(gap) - mean) + 0.12 * Math.abs(gap - base)
    const all = base < 2 ? TIGHT : GAPS
    return all.reduce((best, gap) => (miss(gap) < miss(best) ? gap : best), all[0])
  })
  let at = 0
  return { gaps, places: [0, ...pairs.map(({ touching }, i) => (at += touching + gaps[i] * slit))] }
}

/** The characters of a word with bones, drawn by a hand. `stretch` is how much wider than the others each face is. */
function characters(word: string, stretch: number[], hand: Hand, weight: number): { drawn: Character[]; slit: number } {
  const trees = [...word].map((char) => treeOf(char)!)
  if (!trees.length) return { drawn: [], slit: HIGH / 30 }
  const widths = WIDTHS.map((wide) => wide * hand.wide)
  const tries = SLITS.map((count) => {
    const slit = HIGH / count
    const at = (wide: number) => solve(trees, stretch.map((more) => Math.round((HIGH * wide * more) / slit) * slit), hand, slit)
    let [wide, solved] = [widths[0], at(widths[0])]
    for (const next of widths.slice(1)) {
      const { upright, level } = solved.weights
      if (upright >= HEAVY * weight || upright >= level * hand.contrast - 0.05) break
      ;[wide, solved] = [next, at(next)]
    }
    const { characters: drawn, black } = solved.finish()
    const mean = black.reduce((a, b) => a + b, 0) / black.length
    return { drawn, slit, score: mean - 0.4 * (Math.max(...black) - Math.min(...black)) - 0.12 * (wide - 1) + (hand.full ? FROM_START * solved.weights.upright : 0) }
  })
  return tries.reduce((best, own) => (own.score > best.score ? own : best))
}

/** Solving a word takes a while and most changes to a picture leave its characters alone. */
const solvedBefore = new Map<string, ReturnType<typeof characters>>()
const KEPT = 24

function solvedOnce(word: string, stretch: number[], name: HandName, hand: Hand, weight: number): ReturnType<typeof characters> {
  const key = JSON.stringify([word, stretch, name, weight])
  let own = solvedBefore.get(key)
  if (!own) {
    own = characters(word, stretch, hand, weight)
    solvedBefore.set(key, own)
    if (solvedBefore.size > KEPT) solvedBefore.delete(solvedBefore.keys().next().value!)
  }
  return own
}

/** A character of a row: one with bones, or one from a typeface. `share` is its width, a whole face being 1. */
interface Item { char: string; share: number; letter?: NonNullable<ReturnType<typeof letterIn>> }

const placed = (letter: Letter, scale: number, [x, y]: Point): Letter => {
  const to = (point: Point): Point => [point[0] * scale + x, point[1] * scale + y]
  return { ...letter, thin: letter.thin * scale, slit: letter.slit * scale, shapes: letter.shapes.map((own) => ({ ...own, outlines: mapped(own.outlines, to) })), bones: mapped(letter.bones, to) }
}

const boundsOf = (letters: Letter[]) => {
  const points = traced(outlinesIn(letters)).flat()
  const [xs, ys] = [points.map(([x]) => x), points.map(([, y]) => y)]
  return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), foot: Math.max(...ys) }
}

function draw(words: string, name: HandName, weight: number): { rows: Letter[][]; typed: string[]; gaps: number[][] } {
  const own: Hand = HANDS[name]
  const hand = { ...own, upright: own.upright * weight, level: own.level * weight }
  const typed: string[] = []
  const items = words.trim().split(/\s+/).map((row) => [...row].flatMap((char): Item[] => {
    if (treeOf(char)) return [{ char, share: 1 }]
    typed.push(char)
    const letter = letterIn(char, 'hanSans')
    return letter ? [{ char, letter, share: Math.min(1.1, Math.max(0.12, letter.wide)) }] : []
  })).filter((row) => row.length)
  const totals = items.map((row) => row.reduce((sum, { share }) => sum + share, 0))
  const stretches = totals.map((total) => Math.min(STRETCH, Math.max(...totals) / total))
  const boned = items.flatMap((row, i) => row.filter(({ letter }) => !letter).map(({ char }) => ({ char, stretch: stretches[i] })))
  const { drawn, slit } = solvedOnce(boned.map(({ char }) => char).join(''), boned.map(({ stretch }) => stretch), name, hand, weight)

  let used = 0
  const gaps: number[][] = []
  const rows = items.map((row, i) => {
    const letters = row.map(({ letter, share }): Letter => {
      if (letter) {
        const outlines = outlinesOf(moved(letter.outline, (point) => ({ x: point.x * share * stretches[i] * HIGH, y: point.y * HIGH })))
        return { shapes: [shape(outlines)], bones: [], thin: 0, slit, row: i }
      }
      const { shapes, bones, weights } = drawn[used]
      used += 1
      return { shapes, bones, thin: weights.level, slit, row: i }
    })
    const set = apart(letters.map(({ shapes }) => sidesOf(shapes)), slit, hand.gap)
    gaps.push(set.gaps)
    return letters.map((letter, n) => placed(letter, 1, [set.places[n], 0]))
  })
  return { rows, typed, gaps }
}

/** Draws words, a space starting another row; `weight` is a share of the hand's own, `step` how far each character stands under the one before, a share of its height. */
export function drawWord(words: string, name: HandName, weight: number, step: number): Word {
  const { rows, typed, gaps } = draw(words, name, weight)
  const bounds = rows.map(boundsOf)
  const widest = Math.max(0, ...bounds.map(({ left, right }) => right - left))
  const letters: Letter[] = []
  let floor = 0
  rows.forEach((row, i) => {
    const { left, right } = bounds[i]
    const scale = widest / (right - left)
    const stepped = row.map((letter, n) => placed(letter, scale, [-left * scale, n * step * HIGH * scale]))
    const { top, foot } = boundsOf(stepped)
    const down = i ? floor + Math.min(ROWS_APART, HANDS[name].gap * 1.5) * row[0].slit * scale - top : 0
    letters.push(...stepped.map((letter) => placed(letter, 1, [0, down])))
    floor = foot + down
  })
  return { letters, typed, gaps }
}
