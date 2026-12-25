import opentype from 'opentype.js'
import type { ParameterDefinition } from '../../engine/parameterSchema'
import { noteMissing } from '../missing'
import type { PathCommand } from './outline'

export const GLYPH_FONT_ASSET = 'fonts/NotoSansSC-Black-subset.woff'
/** Geist, the Atom63 design system's typeface, at its Black weight. Latin, digits and symbols only. */
export const GEIST_FONT_ASSET = 'fonts/Geist-Black.ttf'
/** Noto Serif SC Black (思源宋体), GB2312 level 1 + ASCII. Loaded only when a tool picks 宋体. */
export const SONG_FONT_ASSET = 'fonts/NotoSerifSC-Black-subset.woff'
/** Instrument Serif Italic, Latin only. Loaded only when a tool picks the serif italic. */
export const ITALIC_FONT_ASSET = 'fonts/InstrumentSerif-Italic.woff'

/**
 * Outline faces a glyph tool can draw with. `atom63` takes Latin, digits and symbols from
 * Geist Black (the DS typeface) and falls back to Noto Sans SC Black for CJK, so a mixed
 * container or fill string still renders. `song` is Noto Serif SC Black (思源宋体) with the sans for
 * the rarer characters its subset leaves out. `italic` takes Latin from Instrument Serif Italic and
 * CJK from the 宋体, so a mixed string reads as one serif voice. The palette preset picks a face;
 * the face parameter can override it.
 */
export type GlyphFace = 'noto' | 'atom63' | 'song' | 'italic'

export interface GlyphOutline {
  /** Path in font units at size = unitsPerEm, y pointing down, baseline at y = 0. */
  commands: PathCommand[]
  bbox: { x1: number; y1: number; x2: number; y2: number }
  /** SVG path data for the same outline. */
  d: string
}

export interface GlyphFont {
  unitsPerEm: number
  has: (char: string) => boolean
  outline: (char: string) => GlyphOutline | undefined
  /** Horizontal advance in font units (0 when the face lacks the glyph). */
  advance: (char: string) => number
}

export function parseGlyphFont(buffer: ArrayBuffer): GlyphFont {
  const font = opentype.parse(buffer)
  const cache = new Map<string, GlyphOutline | undefined>()

  const has = (char: string) => {
    const glyph = font.charToGlyph(char)
    return glyph.index !== 0 && glyph.unicode !== undefined
  }

  return {
    unitsPerEm: font.unitsPerEm,
    has,
    advance: (char) => (has(char) ? (font.charToGlyph(char).advanceWidth ?? font.unitsPerEm) : 0),
    outline(char) {
      if (cache.has(char)) return cache.get(char)
      let result: GlyphOutline | undefined
      if (has(char)) {
        const path = font.charToGlyph(char).getPath(0, 0, font.unitsPerEm)
        const box = path.getBoundingBox()
        if (path.commands.length > 0 && box.x2 > box.x1 && box.y2 > box.y1) {
          result = {
            commands: path.commands as PathCommand[],
            bbox: { x1: box.x1, y1: box.y1, x2: box.x2, y2: box.y2 },
            d: path.toPathData(1),
          }
        }
      }
      cache.set(char, result)
      return result
    },
  }
}

/** Draws with `primary` where it has the glyph and with `fallback` everywhere else. Both are 1000 units per em. */
function withFallback(primary: GlyphFont, fallback: GlyphFont): GlyphFont {
  if (primary.unitsPerEm !== fallback.unitsPerEm) throw new Error('Glyph faces must share units per em')
  return {
    unitsPerEm: primary.unitsPerEm,
    has: (char) => primary.has(char) || fallback.has(char),
    outline: (char) => primary.outline(char) ?? fallback.outline(char),
    advance: (char) => (primary.has(char) ? primary.advance(char) : fallback.advance(char)),
  }
}

/** Every face a glyph tool can draw with, by the assets it needs, primary first. */
const FACE_ASSETS: Record<GlyphFace, string[]> = {
  noto: [GLYPH_FONT_ASSET],
  atom63: [GEIST_FONT_ASSET, GLYPH_FONT_ASSET],
  song: [SONG_FONT_ASSET, GLYPH_FONT_ASSET],
  italic: [ITALIC_FONT_ASSET, SONG_FONT_ASSET, GLYPH_FONT_ASSET],
}

const parsed = new Map<string, GlyphFont>()
const loading = new Map<string, Promise<GlyphFont>>()
const composed = new Map<GlyphFace, GlyphFont>()

function loadAssetFont(path: string, loadAsset: (path: string) => Promise<ArrayBuffer>) {
  let pending = loading.get(path)
  if (!pending) {
    pending = loadAsset(path).then(
      (buffer) => {
        const font = parseGlyphFont(buffer)
        parsed.set(path, font)
        return font
      },
      (error: unknown) => {
        loading.delete(path)
        throw error
      },
    )
    loading.set(path, pending)
  }
  return pending
}

/** True when every asset of every face in `faces` is parsed, so `getGlyphFont` returns them. */
export function glyphFacesLoaded(faces: GlyphFace[]) {
  return faces.every((face) => FACE_ASSETS[face].every((path) => parsed.has(path)))
}

/**
 * Loads the faces a request needs, each asset once, shared between tools. The serif faces are
 * only fetched when a tool picks them, so the default tools still load one CJK face (1.5 MB).
 * Returns undefined when everything is loaded already, so a caller can skip a re-render.
 */
export function loadGlyphFaces(faces: GlyphFace[], loadAsset: (path: string) => Promise<ArrayBuffer>): Promise<void> | undefined {
  if (glyphFacesLoaded(faces)) return undefined
  const paths = [...new Set(faces.flatMap((face) => FACE_ASSETS[face]))]
  return Promise.all(paths.map((path) => loadAssetFont(path, loadAsset))).then(() => undefined)
}

/** Loads the default faces (Noto Sans SC Black and Geist Black) that every glyph tool starts with. */
export async function loadGlyphFont(loadAsset: (path: string) => Promise<ArrayBuffer>) {
  await loadGlyphFaces(['noto', 'atom63'], loadAsset)
}

/**
 * The face, with its fallbacks chained, or undefined while one of its assets is still loading.
 * Pass `fallbackWhileLoading` to draw with the sans face until a lazily loaded face arrives.
 */
export function getGlyphFont(face: GlyphFace = 'noto', fallbackWhileLoading = false): GlyphFont | undefined {
  const ready = composed.get(face)
  if (ready) return ready
  const fonts = FACE_ASSETS[face].map((path) => parsed.get(path))
  if (fonts.some((font) => !font)) return fallbackWhileLoading && face !== 'noto' ? getGlyphFont('noto') : undefined
  const chained = (fonts as GlyphFont[]).reduceRight((fallback, primary) => withFallback(primary, fallback))
  const font: GlyphFont = {
    ...chained,
    has(char) {
      const has = chained.has(char)
      if (!has) noteMissing(char)
      return has
    },
    outline(char) {
      const outline = chained.outline(char)
      if (!outline) noteMissing(char)
      return outline
    },
  }
  composed.set(face, font)
  return font
}

/** Select parameter that picks the face of a glyph tool; `auto` follows the palette preset. */
export const FACE_PARAMETER = 'glyph.face'
export const FACE_OPTIONS = ['auto', 'noto', 'song', 'italic', 'atom63'] as const
export type FaceOption = (typeof FACE_OPTIONS)[number]
export const FACE_OPTION_LABELS: Record<FaceOption, string> = {
  auto: '跟配色 Auto',
  noto: '黑体 Sans',
  song: '宋体 Song',
  italic: '衬线斜体 Serif Italic',
  atom63: 'Geist',
}

/** The face a request asks for: the face parameter, else the palette preset's face, else sans. */
export function requestedFace(value: unknown, paletteFace: GlyphFace | undefined): GlyphFace {
  const option = (FACE_OPTIONS as readonly string[]).includes(String(value)) ? (value as FaceOption) : 'auto'
  return option === 'auto' ? (paletteFace ?? 'noto') : option
}

export const FACE_PARAMETER_DEFINITION: ParameterDefinition = {
  id: FACE_PARAMETER,
  hint: 'auto 跟配色走；也可固定黑体、宋体、衬线斜体或 Geist。',
  kind: 'select',
  label: '字体 Face',
  options: [...FACE_OPTIONS],
  optionLabels: FACE_OPTION_LABELS,
  defaultValue: 'auto',
}
