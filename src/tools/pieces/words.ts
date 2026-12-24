import { setText } from '../../page/text'
import type { Align } from '../../page/types'
import { getFace, loadFaces, type FaceName } from '../layout/face'
import { loadPhrases } from '../layout/phrases'
import { TypeDrawer, type TypeRun } from '../layout/type/setter'
import { isCjk } from '../layout/typeset'
import type { ToolAssetLoader } from '../types'
import type { Box } from './draw'

/* Type on the pieces: Chinese in a heavy or a plain Hei, Latin and numbers in a grotesque. */

const PLAIN: FaceName = 'hanText'
const face = (text: string, heavy: boolean): FaceName => ([...text].some(isCjk) ? (heavy ? 'hanSans' : PLAIN) : 'hostMedium')

/** Loads the faces of these texts; undefined when there is nothing to wait for. */
export function loadWords(texts: string[], loadAsset: ToolAssetLoader): Promise<void> | undefined {
  const wanted = new Map<FaceName, string>()
  for (const text of texts) for (const heavy of [true, false]) if (text.trim()) wanted.set(face(text, heavy), (wanted.get(face(text, heavy)) ?? '') + text)
  const waiting = [...[...wanted].map(([name, text]) => loadFaces([name], loadAsset, text)), loadPhrases()].filter((one) => one !== undefined)
  return waiting.length ? Promise.all(waiting).then(() => undefined) : undefined
}

export interface Words {
  text: string
  size: number
  heavy?: boolean
  leading?: number
  align?: Align
  anchor?: Align
}

export interface SetWords {
  runs: TypeRun[]
  box: Box
  over: { w: number; h: number }
}

/** Sets words in a box; undefined while their face is not loaded, or when there are none. */
export function setWords({ text, size, heavy = false, leading = 1, align = 'start', anchor = 'start' }: Words, box: Box): SetWords | undefined {
  const name = face(text, heavy)
  if (!text.trim() || !getFace(name)) return undefined
  return setText({ text, face: name, size, color: 'ink', leading, tracking: 0, vertical: false, outline: false }, box, align, anchor)
}

/** The largest size, up to `most`, at which the words keep their own lines and stay inside `w` by `h`. */
export function fitSize(words: Omit<Words, 'size'>, w: number, h: number, most = Infinity): number {
  const trial = setWords({ ...words, size: 100 }, { x: 0, y: 0, w: 1e6, h: 1e6 })
  return trial ? Math.min(most, (100 * w) / Math.max(1, trial.box.w), (100 * h) / Math.max(1, trial.box.h)) : 0
}

/** Writes set words once each glyph; `defs` goes in the picture's `<defs>`. */
export function drawWords(sets: (SetWords | undefined)[], color: string): { defs: string; body: string } {
  const drawer = new TypeDrawer()
  const body = sets.map((set) => set?.runs.map((run) => drawer.draw(run, color)).join('') ?? '').join('')
  return { defs: drawer.defsSvg(), body }
}
