import { writePath, type Segment } from '../../shape/path'
import { letterOf, moved, type TypeFace } from '../pieces/bend'
import type { Box } from '../pieces/draw'

/* The word a pattern is cut by: its letters as large as the box takes them, in rows, or one to a row where that is larger. */

/** How much wider or narrower than drawn a letter may be made to fill its row. */
const STRETCH = 1.35
/** The gaps between letters and between rows, as a share of a row's height. */
const GAP = 0.06

const HAN = /\p{Script=Han}|\p{Script=Hiragana}|\p{Script=Katakana}/u

function setRows(rows: string[], face: TypeFace, box: Box): { segments: Segment[]; area: number } {
  const lines = rows.map((row) => Array.from(row, (char) => letterOf(char, face)).filter((letter) => letter !== undefined)).filter((line) => line.length)
  if (!lines.length) return { segments: [], area: 0 }
  const tall = (box.h * (1 + GAP)) / lines.length / (1 + GAP) - (box.h * GAP) / lines.length / (1 + GAP) * (lines.length > 1 ? 1 : 0)
  // Every row is as wide as the box unless its letters would be drawn out of shape; the rows then share what height is over.
  const set = lines.map((line) => {
    const wide = line.reduce((sum, letter) => sum + letter.wide, 0)
    const gaps = GAP * (line.length - 1)
    const h = Math.min(tall, (box.w * STRETCH) / (wide + gaps * STRETCH))
    const across = Math.min(STRETCH, Math.max(1 / STRETCH, (box.w / h - gaps) / wide))
    return { line, h, across, w: (wide * across + gaps) * h }
  })
  const between = tall * GAP
  const height = set.reduce((sum, { h }) => sum + h, 0) + between * (set.length - 1)
  let y = box.y + (box.h - height) / 2
  let area = 0
  const segments = set.flatMap(({ line, h, across, w }) => {
    let x = box.x + (box.w - w) / 2
    const [top] = [y]
    y += h + between
    return line.flatMap((letter) => {
      const [left, wide] = [x, letter.wide * across * h]
      x += wide + GAP * h
      area += wide * h
      return moved(letter.outline, (point) => ({ x: left + point.x * wide, y: top + point.y * h }))
    })
  })
  return { segments, area }
}

/** The outline of the word in the box, or nothing when there is no word. */
export function wordPath(text: string, face: TypeFace, box: Box): string {
  const rows = text.trim().split(/\s+/).filter(Boolean)
  if (!rows.length) return ''
  const ways = [rows]
  if (rows.length === 1 && [...rows[0]].length > 1 && [...rows[0]].every((char) => HAN.test(char))) ways.push([...rows[0]])
  const best = ways.map((way) => setRows(way, face, box)).reduce((a, b) => (b.area > a.area ? b : a))
  return best.segments.length ? writePath(best.segments) : ''
}
