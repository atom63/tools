import type { Drawn } from './character'
import type { Point } from './pen'

/*
 * Characters stand one white apart, not one distance: a slanting side or an open one lets the next character come
 * closer than two uprights may.
 */

const BANDS = 24
/** How deep into a character, in gaps, the white beside it still counts, and how much closer than a gap ink may come. */
const DEEP = 3
const CLOSEST = 0.7

/** The left and right ends of the ink at even heights; nothing where there is none. */
function sidesOf(drawn: Drawn[], height: number): ([left: number, right: number] | undefined)[] {
  const bands: ([number, number] | undefined)[] = Array.from({ length: BANDS }, () => undefined)
  const take = (a: Point, b: Point) => {
    const [top, foot] = a[1] < b[1] ? [a, b] : [b, a]
    const first = Math.max(0, Math.floor((top[1] / height) * BANDS))
    const last = Math.min(BANDS - 1, Math.floor((foot[1] / height) * BANDS))
    for (let band = first; band <= last; band += 1) {
      for (const line of [band, band + 1]) {
        const y = Math.min(Math.max((line * height) / BANDS, top[1]), foot[1])
        const x = foot[1] - top[1] < 0.01 ? [a[0], b[0]] : [top[0] + ((foot[0] - top[0]) * (y - top[1])) / (foot[1] - top[1])]
        const old = bands[band] ?? [Infinity, -Infinity]
        bands[band] = [Math.min(old[0], ...x), Math.max(old[1], ...x)]
      }
    }
  }
  for (const { outlines } of drawn) for (const { start, sides } of outlines) {
    let from = start
    for (const { to, points } of sides) {
      const end = points[points.length - 1]
      if (to === 'L') take(from, end)
      else {
        const [a, c, d] = [from, points[0], points[1]!]
        let before = a
        for (let i = 1; i <= 8; i += 1) {
          const [t, s] = [i / 8, 1 - i / 8]
          const at = (k: 0 | 1) => s ** 3 * a[k] + 3 * s * s * t * c[k] + 3 * s * t * t * d[k] + t ** 3 * end[k]
          const next: Point = [at(0), at(1)]
          take(before, next)
          before = next
        }
      }
      from = end
    }
  }
  return bands
}

/** Where each character starts so that the white between any two is that of two uprights a gap apart. */
export function spaced(characters: Drawn[][], gap: number, height: number, step: number): number[] {
  const sides = characters.map((drawn) => sidesOf(drawn, height))
  const lower = Math.round((step / height) * BANDS)
  const places = [0]
  for (let i = 1; i < characters.length; i += 1) {
    const [before, after] = [sides[i - 1], sides[i]]
    const right = Math.max(...before.flatMap((band) => band?.[1] ?? []))
    const left = Math.min(...after.flatMap((band) => band?.[0] ?? []))
    const deep = DEEP * gap
    // How far each side falls back from its own outermost point, band by band.
    const whites = Array.from({ length: BANDS - lower }, (_, band) => {
      const [a, b] = [before[band + lower], after[band]]
      return { a: a ? Math.min(right - a[1], deep) : deep, b: b ? Math.min(b[0] - left, deep) : deep }
    })
    const mean = whites.reduce((sum, { a, b }) => sum + Math.min(a + b, deep), 0) / Math.max(whites.length, 1)
    // Ink may come closest where both sides are at their fullest, a band above or below included.
    const least = Math.min(...whites.map(({ a }, band) => a + Math.min(...[band - 1, band, band + 1].map((near) => whites[near]?.b ?? deep))))
    const closer = Math.min(mean * 0.42, least + gap * (1 - CLOSEST))
    places.push(places[i - 1] + right + gap - closer - left)
  }
  return places
}
