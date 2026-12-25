import opentype from 'opentype.js'
import { ITALIC_FONT_ASSET, SONG_FONT_ASSET } from '../glyph-fill/font'
import type { ToolAssetLoader } from '../types'

/**
 * Text faces that keep font metrics (advance widths and the baseline), so lines set with proper
 * spacing; the glyph tools' faces centre each outline in its ink box instead. Each face is a fallback
 * chain: the first font that has a character draws it, scaled to 1000 units per em. TextKit picks one
 * per character: M PLUS 1 Code for Latin, digits and kana; 黑体 or a heavy Song for display Han; a
 * weight-matched sans for small Han. The layout engine and Micrographics set all their type with them.
 * Every face loads on demand.
 */
const LATIN_FAMILIES = ['poppins', 'montserrat', 'outfit', 'redHat', 'host'] as const
type LatinFace = `${(typeof LATIN_FAMILIES)[number]}${'Light' | 'Medium' | 'Bold'}`

/**
 * The picked typefaces, by face name (scripts/fonts/build_picked_fonts.py). The Chinese ones stand
 * apart: a Latin face and a file of marks draw what they lack, and `names/` has each one's own name for a list.
 */
const PICKED_LATIN = {
  interTight: 'InterTight-Regular', interTightBold: 'InterTight-Bold',
  instrumentSans: 'InstrumentSans-Regular', instrumentSansBold: 'InstrumentSans-Bold',
  funnel: 'FunnelDisplay-Regular', funnelBold: 'FunnelDisplay-Bold',
  mattone: 'Mattone-Regular', mattoneBlack: 'Mattone-Black',
  zalandoWide: 'ZalandoSansExpanded-Regular', zalandoWideBold: 'ZalandoSansExpanded-Bold',
  gothicWide: 'SpecialGothicExpanded-Regular',
  bartle: 'BBHBartle-Regular',
  bebas: 'BebasNeue-Regular',
  instrumentSerif: 'InstrumentSerif-Regular',
  newsreader: 'Newsreader-Medium',
  youngSerif: 'YoungSerif-Regular',
  gupter: 'Gupter-Regular', gupterBold: 'Gupter-Bold',
  specialElite: 'SpecialElite-Regular',
  libertinusMono: 'LibertinusMono-Regular',
  plexMono: 'IBMPlexMono-Regular', plexMonoMedium: 'IBMPlexMono-Medium',
  spaceMono: 'SpaceMono-Regular', spaceMonoBold: 'SpaceMono-Bold',
} as const
const PICKED_HAN = {
  hanNarrow: 'HanNarrow-Bold', hanWide: 'HanWide-Bold', hanDin: 'HanDin-Bold', hanGlow: 'HanGlow-Black', hanFlex: 'HanFlex-Bold',
  kaiChill: 'KaiChill-Regular', kaiTW: 'KaiTW-Regular', kaiUming: 'KaiUming-Regular',
  qiji: 'Qiji-Regular',
} as const
type PickedHan = keyof typeof PICKED_HAN

export type FaceName =
  | keyof typeof PICKED_LATIN | PickedHan
  | 'mono' | 'monoBold' | 'monoLight' | 'hanSans' | 'hanSong' | 'hanSongLight' | 'hanText' | 'hanTextBold' | 'hanTextLight' | 'italic' | 'grotesk'
  | LatinFace

/** Behind every face: the accents that the Chinese files lack, the letters of Polish, Czech or Turkish, and a euro sign. */
const MORE = { sans: 'fonts/MoreSans-Regular.woff', sansBold: 'fonts/MoreSans-Bold.woff', sansBlack: 'fonts/MoreSans-Black.woff', serif: 'fonts/MoreSerif-Regular.woff', serifBold: 'fonts/MoreSerif-Bold.woff' }
const SERIF = /Song|Serif|italic|newsreader|gupter|specialElite|libertinus|^kai|^qiji/
const BLACK: FaceName[] = ['hanSans', 'hanGlow', 'mattoneBlack', 'bartle']
const moreFor = (face: FaceName) => {
  const bold = /Bold|^han(?!Text|Song)|^bebas|^gothicWide/.test(face)
  return SERIF.test(face) ? (bold || face === 'hanSong' || face === 'youngSerif' ? MORE.serifBold : MORE.serif) : BLACK.includes(face) ? MORE.sansBlack : bold ? MORE.sansBold : MORE.sans
}

const ASSETS: Record<FaceName, string[]> = withMore({
  // Micrographics labels, chosen per character by TextKit: M PLUS 1 Code for Latin, digits and
  // kana (Latin exactly half a kana's width, so mixed lines keep a grid), Geist Mono for the few
  // symbols M PLUS lacks; Han at display size in 黑体 (the Black sans every tool loads already)
  // or a heavy Song (loaded when a sheet asks for it); Han at label size in the sans of the
  // label's own weight (loaded only for Chinese sheets). Built by scripts/fonts/build_label_fonts.py.
  mono: ['fonts/MPLUS1Code-Regular.woff', 'fonts/GeistMono-Regular.woff'],
  monoBold: ['fonts/MPLUS1Code-Bold.woff', 'fonts/GeistMono-Bold.woff'],
  monoLight: ['fonts/MPLUS1Code-Light.woff', 'fonts/GeistMono-Regular.woff'],
  hanSans: ['fonts/NotoSansSC-Black-subset.woff'],
  hanSong: [SONG_FONT_ASSET, 'fonts/NotoSansSC-Black-subset.woff'],
  hanText: ['fonts/NotoSansSC-Regular-subset.woff'],
  hanTextBold: ['fonts/NotoSansSC-Bold-subset.woff'],
  hanTextLight: ['fonts/NotoSansSC-Light-subset.woff'],
  // The type-only posters (src/tools/layout/type/): an italic serif for the interlocked lockup's Latin subtitle, and Geist with
  // the text sans behind it for the stepped poster's mixed lines (scripts/fonts/build_geist_regular.py).
  italic: [ITALIC_FONT_ASSET],
  grotesk: ['fonts/Geist-Regular.woff', 'fonts/NotoSansSC-Regular-subset.woff'],
  // The poster type library (scripts/fonts/build_poster_fonts.py): a thin Song to set large and
  // five Latin sans in three weights.
  hanSongLight: ['fonts/NotoSerifSC-Light-subset.woff'],
  ...latinFaces(),
  ...picked(PICKED_LATIN),
  ...picked(PICKED_HAN, (face, file) => [`fonts/${file}.woff`, ...(face.startsWith('han') ? ['fonts/InterTight-Bold.woff', 'fonts/PunctSans-Bold.woff'] : ['fonts/InstrumentSerif-Regular.woff', 'fonts/PunctSerif-Light.woff'])]),
})

function withMore(files: Record<FaceName, string[]>) {
  return Object.fromEntries((Object.entries(files) as [FaceName, string[]][]).map(([face, paths]) => [face, [...paths, moreFor(face)]])) as Record<FaceName, string[]>
}

/** Every face, in the order above. */
export const FACE_NAMES = Object.keys(ASSETS) as FaceName[]
/** The font file a face draws with first. */
export const faceAsset = (face: FaceName) => ASSETS[face][0]
/** A file that can write the face's own name: a small one where the face is large. */
export const nameAsset = (face: FaceName) => (face in PICKED_HAN ? `fonts/names/${PICKED_HAN[face as PickedHan]}.woff` : faceAsset(face))

function picked<Face extends string>(files: Record<Face, string>, paths = (_face: string, file: string) => [`fonts/${file}.woff`]) {
  return Object.fromEntries(Object.entries<string>(files).map(([face, file]) => [face, paths(face, file)])) as Record<Face, string[]>
}

function latinFaces() {
  const files = { poppins: 'Poppins', montserrat: 'Montserrat', outfit: 'Outfit', redHat: 'RedHatDisplay', host: 'HostGrotesk' } as const
  const out = {} as Record<LatinFace, string[]>
  for (const family of LATIN_FAMILIES) for (const weight of ['Light', 'Medium', 'Bold'] as const) out[`${family}${weight}`] = [`fonts/${files[family]}-${weight}.woff`]
  return out
}

/**
 * What stands behind a Simplified face for the characters it lacks: the Big5 level 1 characters outside
 * GB2312 and kana, from Noto Sans TC or Noto Serif TC at the face's weight, and the rare half of GB2312 for
 * a face that keeps it in a file of its own. `loadFaces` fetches these only
 * when a text has such a character, so a Simplified poster never pays for them.
 */
const EXTRA: Partial<Record<FaceName, string[]>> = {
  hanSans: ['fonts/NotoSansTC-Black-extra.woff'],
  hanText: ['fonts/NotoSansTC-Regular-extra.woff'],
  hanTextBold: ['fonts/NotoSansTC-Bold-extra.woff'],
  hanTextLight: ['fonts/NotoSansTC-Light-extra.woff'],
  grotesk: ['fonts/NotoSansTC-Regular-extra.woff'],
  hanSong: ['fonts/NotoSerifTC-Black-extra.woff'],
  hanSongLight: ['fonts/NotoSerifTC-Light-extra.woff'],
  ...picked(PICKED_HAN, (face, file) => [`fonts/${file}-extra.woff`, face === 'hanGlow' ? 'fonts/NotoSansTC-Black-extra.woff' : face.startsWith('han') ? 'fonts/NotoSansTC-Bold-extra.woff' : 'fonts/NotoSerifTC-Light-extra.woff']),
}

export interface FaceGlyph {
  /** Path in font units, y down, baseline at 0. Empty for spaces. */
  d: string
  advance: number
  /** Ink bounds of the path in font units (y down, baseline at 0); undefined for spaces. */
  bounds?: { x0: number; y0: number; x1: number; y1: number }
  /**
   * A drawn symbol only (type/symbols.ts): the optical box layout counts. Above and below, the lines of the
   * text it is made to; left and right, the shape's optical edges. Its real bounds may stand past them, as a
   * round letter overshoots a flat one.
   */
  lines?: { x0: number; y0: number; x1: number; y1: number }
  /** Stable id fragment for <defs>. */
  key: string
  /** Drawn by the file that stands behind every face, not by one of the face's own. */
  borrowed?: true
}

export interface TextFace {
  name: FaceName
  unitsPerEm: number
  glyph: (char: string) => FaceGlyph | undefined
}

/** One parsed font file, shared by every face that lists it. */
const parsed = new Map<string, Promise<opentype.Font>>()

function parse(path: string, loadAsset: ToolAssetLoader) {
  let pending = parsed.get(path)
  if (!pending) {
    pending = loadAsset(path).then(
      (buffer) => opentype.parse(buffer),
      (error: unknown) => {
        parsed.delete(path)
        throw error
      },
    )
    parsed.set(path, pending)
  }
  return pending
}

function makeFace(name: FaceName, fonts: opentype.Font[]): TextFace {
  const behind = ASSETS[name].length - 1
  const cache = new Map<string, FaceGlyph | undefined>()
  return {
    name,
    unitsPerEm: 1000,
    glyph(char) {
      if (cache.has(char)) return cache.get(char)
      let result: FaceGlyph | undefined
      for (const [index, font] of fonts.entries()) {
        const glyph = font.charToGlyph(char)
        if (glyph.index === 0 || glyph.unicode === undefined) continue
        const scale = 1000 / font.unitsPerEm
        const path = glyph.getPath(0, 0, 1000)
        const box = path.commands.length ? path.getBoundingBox() : undefined
        result = {
          d: path.toPathData(1),
          bounds: box ? { x0: box.x1, y0: box.y1, x1: box.x2, y1: box.y2 } : undefined,
          advance: (glyph.advanceWidth ?? font.unitsPerEm) * scale,
          key: `${name}${index}-${char.codePointAt(0)?.toString(16)}`,
          ...(index === behind ? { borrowed: true as const } : {}),
        }
        break
      }
      cache.set(char, result)
      return result
    },
  }
}

const faces = new Map<FaceName, TextFace>()
const loading = new Map<FaceName, Promise<TextFace>>()
const extended = new Map<FaceName, Promise<void>>()

/** Rebuilds a loaded face with its extra fonts behind it, once. */
function extend(name: FaceName, loadAsset: ToolAssetLoader) {
  let pending = extended.get(name)
  if (!pending) {
    pending = Promise.all([...ASSETS[name], ...(EXTRA[name] ?? [])].map((path) => parse(path, loadAsset))).then(
      (fonts) => {
        faces.set(name, makeFace(name, fonts))
      },
      (error: unknown) => {
        extended.delete(name)
        throw error
      },
    )
    extended.set(name, pending)
  }
  return pending
}

function loadFace(name: FaceName, loadAsset: ToolAssetLoader) {
  let pending = loading.get(name)
  if (!pending) {
    pending = Promise.all(ASSETS[name].map((path) => parse(path, loadAsset))).then(
      (fonts) => {
        const face = makeFace(name, fonts)
        faces.set(name, face)
        return face
      },
      (error: unknown) => {
        loading.delete(name)
        throw error
      },
    )
    loading.set(name, pending)
  }
  return pending
}

/**
 * Loads the faces that are not loaded yet; undefined when all of them are. With `text`, a face that lacks one
 * of its characters also loads the fonts that stand behind it (Traditional Chinese, kana).
 */
export function loadFaces(names: FaceName[], loadAsset: ToolAssetLoader, text?: string): Promise<void> | undefined {
  const missing = names.filter((name) => !faces.has(name))
  const chars = text ? Array.from(new Set(Array.from(text))).filter((char) => /[\u3040-\u30ff\u3400-\u9fff]/u.test(char)) : []
  const lacks = (name: FaceName) => !!EXTRA[name] && !extended.has(name) && chars.some((char) => !faces.get(name)?.glyph(char))
  if (!missing.length && !names.some(lacks)) return undefined
  return Promise.all(missing.map((name) => loadFace(name, loadAsset)))
    .then(() => Promise.all(names.filter(lacks).map((name) => extend(name, loadAsset))))
    .then(() => undefined)
}

export function getFace(name: FaceName) {
  return faces.get(name)
}
