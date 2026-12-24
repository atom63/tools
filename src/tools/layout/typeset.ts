import type { TextFace } from './face'
import { breakStrengths } from './phrases'

/**
 * Line setting for mixed Chinese + Latin text, measured in em (1 = font size):
 * - Chinese breaks between words (BudouX and the ICU dictionary, see phrases.ts), or between any two
 *   characters when one word is wider than the line; Latin breaks at spaces.
 * - Closing punctuation never starts a line and opening punctuation never ends one
 *   (basic 禁则 / kinsoku): they are glued to their neighbour before breaking.
 * - A quarter-em gap goes between Chinese and Latin when the text has no space there.
 * - Unlimited text is set a paragraph at a time for the least raggedness (Knuth-Plass style), with no
 *   lone character (with or without its punctuation) on a paragraph's last line; a capped line count fills line by line.
 */

const CJK = /[\u2e80-\u2fdf\u3000-\u303f\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uff00-\uffef]/u
const NO_START = new Set(Array.from('，。、；：！？）」』》〉】〕”’…·,.;:!?)]}%'))
const NO_END = new Set(Array.from('（「『《〈【〔“‘([{'))
const CJK_LATIN_GAP = 0.25

export function isCjk(char: string) {
  return CJK.test(char)
}

export interface Token {
  chars: string[]
  /** Breakable space: dropped at line ends. */
  space: boolean
  /** Paragraph break. */
  newline: boolean
  cjk: boolean
}

export function tokenize(text: string): Token[] {
  const tokens: Token[] = []
  let word: string[] = []
  let pendingOpen: string[] = []
  const clean = text.replace(/\r/g, '')
  const breaks = breakStrengths(clean)
  let index = -1
  const flushWord = () => {
    if (word.length) tokens.push({ chars: [...pendingOpen, ...word], space: false, newline: false, cjk: false })
    else if (pendingOpen.length) tokens.push({ chars: pendingOpen, space: false, newline: false, cjk: true })
    if (word.length || pendingOpen.length) pendingOpen = []
    word = []
  }
  for (const char of Array.from(clean)) {
    index += 1
    if (char === '\n') {
      flushWord()
      tokens.push({ chars: [], space: false, newline: true, cjk: false })
    } else if (/\s/u.test(char)) {
      flushWord()
      const last = tokens.at(-1)
      if (last && !last.space && !last.newline) tokens.push({ chars: [' '], space: true, newline: false, cjk: false })
    } else if (NO_START.has(char)) {
      if (word.length) word.push(char)
      else {
        const last = tokens.at(-1)
        if (last && !last.space && !last.newline) last.chars.push(char)
        else tokens.push({ chars: [char], space: false, newline: false, cjk: isCjk(char) })
      }
    } else if (NO_END.has(char)) {
      // An opening bracket joins what follows it: a pending one is kept, not flushed on its own.
      if (word.length) flushWord()
      pendingOpen.push(char)
    } else if (isCjk(char)) {
      if (word.length) flushWord()
      const last = tokens.at(-1)
      // Inside a phrase: the character joins the token before it.
      if (breaks && !pendingOpen.length && (breaks.get(index) ?? 0) < 1 && last?.cjk && !last.space && !last.newline && isCjk(last.chars.at(-1) ?? '')) {
        last.chars.push(char)
        continue
      }
      tokens.push({ chars: [...pendingOpen, char], space: false, newline: false, cjk: true })
      pendingOpen = []
    } else {
      word.push(char)
    }
  }
  flushWord()
  while (tokens.at(-1)?.space) tokens.pop()
  return tokens
}

export function charAdvance(face: TextFace, char: string) {
  const glyph = face.glyph(char)
  return (glyph?.advance ?? 500) / face.unitsPerEm
}

export function tokenWidth(face: TextFace, token: Token, tracking = 0) {
  return token.chars.reduce((sum, char) => sum + charAdvance(face, char) + tracking, 0)
}

/** Gap before `token` when it follows `previous` on the same line, in em. */
function joinGap(previous: Token | undefined, token: Token) {
  if (!previous || previous.space || token.space) return 0
  return previous.cjk !== token.cjk ? CJK_LATIN_GAP : 0
}

/**
 * A Chinese phrase wider than a whole line splits into its characters (punctuation stays glued to the
 * character before it). Returns whether `tokens[i]` was split.
 */
function splitPhrase(face: TextFace, tokens: Token[], i: number, maxWidth: number, tracking: number) {
  const token = tokens[i]
  if (!token.cjk || token.chars.length < 2 || tokenWidth(face, token, tracking) <= maxWidth + 1e-6) return false
  const parts: Token[] = []
  for (const char of token.chars) {
    const last = parts.at(-1)
    if (last && (NO_START.has(char) || NO_END.has(last.chars.at(-1) ?? ''))) last.chars.push(char)
    else parts.push({ chars: [char], space: false, newline: false, cjk: true })
  }
  if (parts.length < 2) return false
  tokens.splice(i, 1, ...parts)
  return true
}

export interface SetLine {
  tokens: Token[]
  /** Line width in em, trailing space excluded. */
  width: number
}

/**
 * Fills one line from `tokens[start]` up to `maxWidth` em. Always takes at least one token
 * so an over-long word overflows instead of looping. Returns the index after the line.
 */
export function fillLine(face: TextFace, tokens: Token[], start: number, maxWidth: number, tracking = 0): { line: SetLine; next: number } {
  let i = start
  while (i < tokens.length && tokens[i].space) i += 1
  const taken: Token[] = []
  let width = 0
  while (i < tokens.length) {
    const token = tokens[i]
    if (token.newline) {
      i += 1
      break
    }
    const add = joinGap(taken.at(-1), token) + tokenWidth(face, token, tracking)
    if (!token.space && width + add > maxWidth + 1e-6 && splitPhrase(face, tokens, i, maxWidth, tracking)) continue
    if (taken.length > 0 && !token.space && width + add > maxWidth + 1e-6) break
    taken.push(token)
    width += add
    i += 1
  }
  while (taken.at(-1)?.space) {
    const dropped = taken.pop()!
    width -= tokenWidth(face, dropped, tracking)
  }
  return { line: { tokens: taken, width }, next: i }
}

export function setLines(face: TextFace, text: string, maxWidth: number, tracking = 0, maxLines = Infinity) {
  const tokens = tokenize(text)
  if (maxLines === Infinity) return { lines: setParagraphs(face, tokens, maxWidth, tracking), overflow: false }
  const lines: SetLine[] = []
  let i = 0
  while (i < tokens.length && lines.length < maxLines) {
    const { line, next } = fillLine(face, tokens, i, maxWidth, tracking)
    if (line.tokens.length > 0 || tokens[i]?.newline) lines.push(line)
    i = next
  }
  return { lines, overflow: i < tokens.length }
}

/** Raggedness of a line that is not a paragraph's last: the squared share of the line left empty. */
const RAG = 100
/** A paragraph whose last line holds a single character. */
const LONE_LAST = 1000

/** Line width of tokens[from..to) in em, leading and trailing spaces dropped. */
function rangeWidth(face: TextFace, tokens: Token[], from: number, to: number, tracking: number) {
  while (from < to && tokens[from].space) from += 1
  while (to > from && tokens[to - 1].space) to -= 1
  let width = 0
  for (let i = from; i < to; i += 1) width += joinGap(i > from ? tokens[i - 1] : undefined, tokens[i]) + tokenWidth(face, tokens[i], tracking)
  return { width, from, to }
}

/**
 * Every paragraph set for the least total raggedness: a line may end after any token, its cost is
 * RAG × (empty share)², and the last line costs LONE_LAST when it holds one character. A token wider
 * than the line (a long Latin word) sits on a line of its own and overflows, as fillLine does.
 */
function setParagraphs(face: TextFace, tokens: Token[], maxWidth: number, tracking: number): SetLine[] {
  // Phrases wider than the line split first, so every remaining Chinese token fits.
  for (let i = 0; i < tokens.length; i += 1) splitPhrase(face, tokens, i, maxWidth, tracking)
  if (!tokens.length) return []
  const lines: SetLine[] = []
  let start = 0
  while (start <= tokens.length) {
    let end = start
    while (end < tokens.length && !tokens[end].newline) end += 1
    lines.push(...setParagraph(face, tokens, start, end, maxWidth, tracking))
    if (end >= tokens.length) break
    start = end + 1
  }
  return lines
}

function setParagraph(face: TextFace, tokens: Token[], start: number, end: number, maxWidth: number, tracking: number): SetLine[] {
  if (start >= end) return [{ tokens: [], width: 0 }]
  // best[j]: least cost of setting tokens[start..j) with a line ending at j; from[j]: where that line starts.
  const n = end - start
  const best = new Array<number>(n + 1).fill(Infinity)
  const from = new Array<number>(n + 1).fill(-1)
  best[0] = 0
  for (let j = 1; j <= n; j += 1) {
    if (tokens[start + j - 1].space) continue
    for (let i = j - 1; i >= 0; i -= 1) {
      if (best[i] === Infinity) continue
      const { width, from: a, to: b } = rangeWidth(face, tokens, start + i, start + j, tracking)
      if (b <= a) continue
      const over = width > maxWidth + 1e-6
      if (over && b - a > 1) break
      const last = j === n
      // A lone character is one letter or Han with at most its punctuation (「格。」 is one).
      const chars = tokens.slice(a, b).reduce((sum, t) => sum + t.chars.filter((ch) => !NO_START.has(ch) && !NO_END.has(ch)).length, 0)
      const cost = last ? (chars <= 1 && n > 1 ? LONE_LAST : 0) : over ? 0 : RAG * ((maxWidth - width) / maxWidth) ** 2
      if (best[i] + cost < best[j]) {
        best[j] = best[i] + cost
        from[j] = i
      }
      if (over) break
    }
  }
  const out: SetLine[] = []
  let j = n
  while (j > 0 && from[j] < 0) j -= 1
  while (j > 0) {
    const i = from[j]
    const { width, from: a, to: b } = rangeWidth(face, tokens, start + i, start + j, tracking)
    out.unshift({ tokens: tokens.slice(a, b), width })
    j = i
  }
  return out
}
