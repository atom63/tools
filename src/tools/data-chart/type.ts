import { setText } from '../../page/text'
import type { Align } from '../../page/types'
import { getFace, loadFaces, type FaceName } from '../layout/face'
import { loadPhrases, phraseBreakAt } from '../layout/phrases'
import type { TypeRun } from '../layout/type/setter'
import type { ToolAssetLoader } from '../types'

/* A chart's type: a large voice and a small one, each with a face for Latin and one for Chinese. */

export const VOICES = {
  sans: { label: '黑体 Sans', main: ['interTightBold', 'hanSans'], small: ['interTight', 'hanText'] },
  narrow: { label: '窄体 Narrow', main: ['bebas', 'hanNarrow'], small: ['interTight', 'hanText'] },
  wide: { label: '宽体 Wide', main: ['zalandoWideBold', 'hanWide'], small: ['zalandoWide', 'hanText'] },
  mono: { label: '等宽 Mono', main: ['plexMonoMedium', 'hanDin'], small: ['plexMono', 'hanText'] },
  serif: { label: '宋体 Serif', main: ['youngSerif', 'hanSong'], small: ['newsreader', 'hanSongLight'] },
} as const satisfies Record<string, { label: string; main: [FaceName, FaceName]; small: [FaceName, FaceName] }>
export type Voice = keyof typeof VOICES

export const voiceOf = (value: unknown): Voice => (Object.keys(VOICES) as Voice[]).find((voice) => voice === value) ?? 'sans'

/** What the Latin faces are sure to have; the Chinese ones draw everything else, and the Latin beside it. */
const LATIN = /^[\n\u0020-\u007e\u00a0-\u00ff\u2013\u2014\u2018\u2019\u201c\u201d\u2026]*$/

const HAN = /[\u3000-\u30ff\u3400-\u9fff\uff00-\uffef]/

/** Faces that have the signs for yuan and pound in full width only; every other one has the narrow ones only. */
const WIDE_SIGNS: FaceName[] = ['hanSans', 'hanText', 'hanSong']
const narrow = (text: string) => text.replace(/￥/g, '¥').replace(/￡/g, '£')
const written = (text: string, face: FaceName) => (WIDE_SIGNS.includes(face) ? text.replace(/¥/g, '￥').replace(/£/g, '￡') : narrow(text))

const faceFor = (voice: Voice, main: boolean, text: string): FaceName => VOICES[voice][main ? 'main' : 'small'][LATIN.test(narrow(text)) ? 0 : 1]

/** Loads the faces these cells need; undefined when there is nothing to wait for. */
export function loadVoice(voice: Voice, cells: string[], loadAsset: ToolAssetLoader): Promise<void> | undefined {
  const wanted = new Map<FaceName, string>()
  for (const text of cells) for (const face of [faceFor(voice, true, text), faceFor(voice, false, text)]) wanted.set(face, (wanted.get(face) ?? '') + written(text, face))
  const waiting = [...[...wanted].map(([face, text]) => loadFaces([face], loadAsset, text)), loadPhrases()].filter((one) => one !== undefined)
  return waiting.length ? Promise.all(waiting).then(() => undefined) : undefined
}

export interface Line {
  text: string
  /** In the large voice. */
  main: boolean
  size: number
  /** Down the page: Chinese upright, Latin on its side. */
  down?: boolean
  /** Not one of the rows: a heading, a timeline's scale or what stands under it. */
  aside?: boolean
  /** The whole that this line is a part of: all of it is in one face. */
  whole?: string
}

/** From one line of a broken cell to the next, a share of the size. */
export const LEADING = 1.15
/** How high a cell is, in sizes of its type. */
export const highOf = (text: string) => 1 + (text.split('\n').length - 1) * LEADING

/** Breaks a cell into lines about `most` long, in sizes of its type: between words, and in Chinese between phrases. */
export function breakCell(voice: Voice, text: string, main: boolean, most: number): string {
  const all = longOf(voice, text, main)
  const count = Math.ceil(all / most)
  if (count < 2) return text
  const lines = ['']
  const chars = Array.from(text)
  let start = 0
  for (let i = 1; i <= chars.length; i += 1) {
    const [before, after] = [chars[i - 1], chars[i] ?? '']
    // A number stays whole, `1 200` too.
    if (before === ' ' && /\d/.test(chars[i - 2] ?? '') && /\d/.test(after)) continue
    // No line starts with the sign that ends the one before it.
    if (after && !(before === ' ' || (HAN.test(before + after) && !/[\p{Po}\p{Pe}\p{Pf}]/u.test(after) && !/[\p{Ps}\p{Pi}]/u.test(before) && phraseBreakAt(text, i)))) continue
    const piece = chars.slice(start, i).join('')
    const line = lines[lines.length - 1]
    // As even as they come: a line ends where it has its share.
    if (line && lines.length < count && longOf(voice, line + piece.trimEnd(), main) > (all / count) * 1.12) lines.push(piece)
    else lines[lines.length - 1] = line + piece
    start = i
  }
  return lines.map((line) => line.trim()).join('\n')
}

/** No line ever breaks: it is set in more room than any needs. */
const ROOM = 1e5

/** Lines that run down the page are counted from the right. */
const FLIPPED = { start: 'end', center: 'center', end: 'start' } as const

/** A line whose box starts, stands in the middle or ends at a point, each way. */
export function setLine(voice: Voice, { text, main, size, down = false, whole = text }: Line, x: number, y: number, align: Align = 'start', anchor: Align = 'start'): { runs: TypeRun[]; box: { x: number; y: number; w: number; h: number } } | undefined {
  const face = faceFor(voice, main, whole)
  if (!text.trim() || !(size > 0) || !getFace(face)) return undefined
  const from = { start: 0, center: ROOM / 2, end: ROOM }
  return setText({ text: written(text, face), face, size, color: 'ink', leading: 1, tracking: 0, vertical: down, outline: false }, { x: x - from[align], y: y - from[anchor], w: ROOM, h: ROOM }, ...(down ? ([anchor, FLIPPED[align]] as const) : ([align, anchor] as const)))
}

/** How long a line is for each px of its size. */
export function longOf(voice: Voice, text: string, main: boolean, down = false): number {
  const boxes = text.split('\n').map((line) => setLine(voice, { text: line, main, size: 100, down, whole: text }, 0, 0)?.box)
  return Math.max(0, ...boxes.map((box) => (box ? (down ? box.h : box.w) / 100 : 0)))
}
