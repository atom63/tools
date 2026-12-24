import { getFace, type TextFace } from '../tools/layout/face'
import { inkOf, type TypeRun } from '../tools/layout/type/setter'
import { isCjk, setLines, tokenize, tokenWidth, type SetLine } from '../tools/layout/typeset'
import type { Rect } from './grid'
import type { Align, ResolvedText } from './types'

export interface SetText {
  runs: TypeRun[]
  /** The ink of all lines, page px. */
  box: Rect
  /** How far the text runs past its frame, px; 0 = it fits. */
  over: { w: number; h: number }
  /** Words of two characters or more that are wider than the frame, so that they break over two lines. */
  cut: string[]
}

/** The space an engine line has between Chinese and Latin where the text has none, em (typeset.ts). */
const SCRIPT_GAP = 0.25
const SHARE: Record<Align, number> = { start: 0, center: 0.5, end: 1 }

/** A line as pieces of one run each: a new piece starts where the script changes without a space. */
function pieces(line: SetLine): string[] {
  const out: string[] = []
  line.tokens.forEach((token, i) => {
    const previous = line.tokens[i - 1]
    const text = token.chars.join('')
    if (previous && (previous.space || token.space || previous.cjk === token.cjk)) out[out.length - 1] += text
    else out.push(text)
  })
  return out
}

/**
 * Sets text in a frame. Along the line every line stands by its own ink; across the lines the block stands by
 * the lines of its script, the cap height and the baseline (or the square of a Han character), so an accent
 * or a descender never moves it and two frames side by side share their first baseline.
 */
export function setText(text: ResolvedText, frame: Rect, align: Align, anchor: Align): SetText {
  const font = getFace(text.face)
  if (!font) throw new Error(`the face ${text.face} is not loaded; call preparePage() first`)
  // A Han character carries white on both sides; at the ends of a line it may hang outside the frame.
  const han = font.glyph('国')
  const hang = han?.bounds ? (han.advance - (han.bounds.x1 - han.bounds.x0)) / font.unitsPerEm : 0
  const hung = setWith(font, text, frame, align, anchor, hang)
  return hang && hung.over[text.vertical ? 'h' : 'w'] ? setWith(font, text, frame, align, anchor, 0) : hung
}

function setWith(font: TextFace, text: ResolvedText, frame: Rect, align: Align, anchor: Align, hang: number): SetText {
  const { face, size, vertical, outline } = text
  const tracking = text.tracking / 1000
  const length = vertical ? frame.h : frame.w
  const measure = length / size + hang
  const { lines } = setLines(font, text.text.trim(), measure, tracking)
  const words = tokenize(text.text)
  const cut = words.filter((word) => word.cjk && word.chars.filter(isCjk).length > 1 && tokenWidth(font, word, tracking) > measure + 1e-6).map((word) => word.chars.join(''))

  const step = size * text.leading
  const run = (value: string): TypeRun => ({ role: 'row', text: value, face, size, x: 0, y: 0, tracking: tracking * size, vertical, outline })
  /** Where a line's script starts and ends across the lines, about the run's own origin. */
  const edges = (value: string): [number, number] => {
    const ink = inkOf(run([...value].some(isCjk) && font.glyph('国') ? '国' : vertical ? value : 'H'))
    return vertical ? [ink.l, ink.r] : [ink.t, ink.b]
  }
  const plain = lines.map((line) => line.tokens.map((token) => token.chars.join('')).join(''))
  const [first, last] = [edges(plain[0]), edges(plain[plain.length - 1])]
  const across = vertical ? frame.w : frame.h
  // Vertical columns run from right to left, so their first edge is the right one.
  const depth = (lines.length - 1) * step + (vertical ? first[1] - last[0] : last[1] - first[0])
  const slack = (across - depth) * SHARE[anchor]
  const origin = vertical ? frame.x + frame.w - slack - first[1] : frame.y + slack - first[0]

  const runs = lines.flatMap((line, index) => {
    let cursor = 0
    const row = (vertical ? [plain[index]] : pieces(line)).filter((value) => value.trim()).map((value) => {
      const piece = { ...run(value), x: cursor }
      const tokens = tokenize(value)
      cursor += (tokens.reduce((sum, token) => sum + tokenWidth(font, token, tracking), 0) + SCRIPT_GAP) * size
      return piece
    })
    if (!row.length) return []
    const inks = row.map((piece) => ({ piece, ink: inkOf(piece) }))
    const start = Math.min(...inks.map(({ piece, ink }) => (vertical ? ink.t : piece.x + ink.l)))
    const end = Math.max(...inks.map(({ piece, ink }) => (vertical ? ink.b : piece.x + ink.r)))
    const shift = (length - (end - start)) * SHARE[align] - start
    return row.map((piece) => (vertical ? { ...piece, x: origin - index * step, y: frame.y + shift } : { ...piece, x: frame.x + shift + piece.x, y: origin + index * step }))
  })

  const inks = runs.map((piece) => ({ piece, ink: inkOf(piece) }))
  const l = Math.min(...inks.map(({ piece, ink }) => piece.x + ink.l))
  const t = Math.min(...inks.map(({ piece, ink }) => piece.y + ink.t))
  const box = { x: l, y: t, w: Math.max(...inks.map(({ piece, ink }) => piece.x + ink.r)) - l, h: Math.max(...inks.map(({ piece, ink }) => piece.y + ink.b)) - t }
  const past = (value: number) => (value > 0.5 ? value : 0)
  return { runs, box, cut, over: vertical ? { w: past(depth - frame.w), h: past(box.h - frame.h) } : { w: past(box.w - frame.w), h: past(depth - frame.h) } }
}
