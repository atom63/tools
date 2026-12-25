import { getFace, type FaceName, type TextFace } from './face'
import { setLines } from './typeset'
import { TextKit, type LabelFaces } from '../micrographics/text'
import type { TextMeasure } from './solver/types'

export type TitleFace = 'hei' | 'song'
export const TITLE_FACES: TitleFace[] = ['hei', 'song']

/** Faces by script (docs/ARTWORK_QA.md): Latin and digits in M PLUS 1 Code; display Han in 黑体 or the heavy Song; small Han in Noto Sans SC. */
export function facesFor(titleFace: TitleFace): FaceName[] {
  return ['mono', 'monoBold', 'monoLight', 'hanText', titleFace === 'song' ? 'hanSong' : 'hanSans']
}

const HAN = /[㐀-鿿豈-﫿]/u

/**
 * The label faces at this display threshold (canvas px): Han at or above it is set in the display face,
 * below it in the text sans; everything else in the mono. Undefined until the faces are loaded.
 */
export function layoutFaces(titleFace: TitleFace, displayFrom: number): LabelFaces | undefined {
  const regular = getFace('mono')
  const bold = getFace('monoBold')
  const light = getFace('monoLight')
  const hanText = getFace('hanText')
  const hanDisplay = getFace(titleFace === 'song' ? 'hanSong' : 'hanSans')
  if (!regular || !bold || !light || !hanText || !hanDisplay) return undefined
  // CJK punctuation (，。「」) is not in the mono: it falls back to the Han sans of the same role.
  return { regular: chain(regular, hanText), bold: chain(bold, hanDisplay), light: chain(light, hanText), hanDisplay, hanText, displayFrom }
}

/** The first face that has a character of its own draws it; what stands behind every face comes last. */
function chain(first: TextFace, then: TextFace): TextFace {
  const glyph = (char: string) => {
    const own = first.glyph(char)
    return own && !own.borrowed ? own : (then.glyph(char) ?? own)
  }
  return { name: first.name, unitsPerEm: first.unitsPerEm, glyph }
}

/** One face for wrapping body text: Han from the text sans, the rest from the mono, as TextKit draws them. */
function bodyFace(faces: LabelFaces): TextFace {
  const hanText = faces.hanText ?? faces.hanDisplay
  return {
    name: 'hanText',
    unitsPerEm: 1000,
    glyph: (char) => (HAN.test(char) ? (hanText.glyph(char) ?? faces.regular.glyph(char)) : (faces.regular.glyph(char) ?? hanText.glyph(char))),
  }
}

/** Measures with the faces the renderer draws with; undefined until they are loaded. */
export function faceMeasure(titleFace: TitleFace, displayFrom: number): TextMeasure | undefined {
  const faces = layoutFaces(titleFace, displayFrom)
  if (!faces) return undefined
  const kit = new TextKit(faces)
  const text = bodyFace(faces)
  return {
    width: (line, size, bold) => kit.width(line, size, { bold }),
    wrap: (body, size, width) =>
      setLines(text, body, width / size).lines.map((line) => line.tokens.map((token) => token.chars.join('')).join('')),
  }
}
