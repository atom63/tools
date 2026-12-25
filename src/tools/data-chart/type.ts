import { setText } from '../../page/text'
import type { Align } from '../../page/types'
import { getFace, loadFaces, type FaceName } from '../layout/face'
import { loadPhrases } from '../layout/phrases'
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
const LATIN = /^[\u0020-\u007e\u00a0-\u00ff\u2013\u2014\u2018\u2019\u201c\u201d\u2026]*$/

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
}

/** No line ever breaks: it is set in more room than any needs. */
const ROOM = 1e5

/** Lines that run down the page are counted from the right. */
const FLIPPED = { start: 'end', center: 'center', end: 'start' } as const

/** A line whose box starts, stands in the middle or ends at a point, each way. */
export function setLine(voice: Voice, { text, main, size, down = false }: Line, x: number, y: number, align: Align = 'start', anchor: Align = 'start'): { runs: TypeRun[]; box: { x: number; y: number; w: number; h: number } } | undefined {
  const face = faceFor(voice, main, text)
  if (!text.trim() || !(size > 0) || !getFace(face)) return undefined
  const from = { start: 0, center: ROOM / 2, end: ROOM }
  return setText({ text: written(text, face), face, size, color: 'ink', leading: 1, tracking: 0, vertical: down, outline: false }, { x: x - from[align], y: y - from[anchor], w: ROOM, h: ROOM }, ...(down ? ([anchor, FLIPPED[align]] as const) : ([align, anchor] as const)))
}

/** How long a line is for each px of its size. */
export function longOf(voice: Voice, text: string, main: boolean, down = false): number {
  const box = setLine(voice, { text, main, size: 100, down }, 0, 0)?.box
  return box ? (down ? box.h : box.w) / 100 : 0
}
