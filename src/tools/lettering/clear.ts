import type { Outline, Point } from './pen'

/*
 * Whether a character has closed up, seen the way the eye sees it: on its ink, not on its strokes. Where strokes run
 * into each other the ink gets far thicker than one stroke, so the thickest place says how much has closed.
 */

/** Points across a character's longer side. */
const GRID = 72
/** Straight pieces a curve is read as. */
const PIECES = 6

function edgesOf(outlines: Outline[]): [Point, Point][] {
  return outlines.flatMap(({ start, sides }) => {
    let from = start
    return sides.flatMap(({ to, points }): [Point, Point][] => {
      const a = from
      const b = points[points.length - 1]
      from = b
      if (to === 'L') return [[a, b]]
      const [c, d] = points
      let last = a
      return Array.from({ length: PIECES }, (_, i): [Point, Point] => {
        const t = (i + 1) / PIECES
        const s = 1 - t
        const at = (k: 0 | 1) => s ** 3 * a[k] + 3 * s * s * t * c[k] + 3 * s * t * t * d![k] + t ** 3 * b[k]
        const piece: [Point, Point] = [last, [at(0), at(1)]]
        last = piece[1]
        return piece
      })
    })
  })
}

/** Half the thickness of the ink where it is thickest, in the outlines' units. */
export function thickest(outlines: Outline[], width: number, height: number): number {
  const cell = Math.max(width, height) / GRID
  const [columns, rows] = [Math.ceil(width / cell) + 2, Math.ceil(height / cell) + 2]
  const ink = new Float32Array(columns * rows)
  const edges = edgesOf(outlines)
  // Row by row: between an edge going down and one going up there is ink.
  for (let row = 1; row < rows - 1; row += 1) {
    const y = (row - 0.5) * cell
    const crossings = edges.flatMap(([[ax, ay], [bx, by]]): [number, number][] => ((ay <= y) === (by <= y) ? [] : [[ax + ((y - ay) / (by - ay)) * (bx - ax), by > ay ? 1 : -1]])).sort((a, b) => a[0] - b[0])
    let [winding, at] = [0, 0]
    for (let column = 1; column < columns - 1; column += 1) {
      const x = (column - 0.5) * cell
      while (at < crossings.length && crossings[at][0] <= x) winding += crossings[at++][1]
      if (winding) ink[row * columns + column] = 1e6
    }
  }
  // Two passes give each point its distance to the nearest white.
  const [side, slant] = [1, Math.SQRT2]
  const nearer = (i: number, steps: [number, number][]) => {
    if (ink[i]) for (const [by, far] of steps) ink[i] = Math.min(ink[i], ink[i + by] + far)
  }
  for (let i = columns + 1; i < ink.length - columns; i += 1) nearer(i, [[-1, side], [-columns, side], [-columns - 1, slant], [-columns + 1, slant]])
  for (let i = ink.length - columns - 2; i > columns; i -= 1) nearer(i, [[1, side], [columns, side], [columns + 1, slant], [columns - 1, slant]])
  return Math.max(...ink) * cell
}
