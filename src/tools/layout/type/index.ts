import type { FaceName } from '../face'
import { interlockLayouts, interlockLockups, interlockSet, type InterlockMarks, type InterlockStyle } from './interlock'
import { bleedLayouts, CUT_MOST, TITLE_FRAMES, type TitleFrame } from './bleed'
import { TURNS, TURN_TEXTS, turnedParts, turnLayouts, type TurnSide, type TurnText } from './turn'
import { footLayouts } from './foot'
import { gridLayouts } from './grid'
import { ladderLayouts, type LadderName } from './ladder'
import { abs, hash, PAGE, rank, relationError, TOL, union, type TypeLayout } from './common'
import { behindPosters, cropPosters, type ArtMask, type CutKind, type CutPoster } from './cut'
import type { Occupancy } from '../../occupancy'
import { drawHalo, lockupRoom, placeOver, type OverBody, type OverPoster } from './over'
import { cornersPoster, curvePoster, diagonalPoster, edgePoster, halfSurroundPoster, surroundPoster, PICTURE_PLACES, pictureLockups, placePicture, type ArtInk, type PicturePoster } from './picture'
import { missingIn, TypeDrawer, type TypeRun } from './setter'
import { steppedLayouts } from './stepped'
import { typeText } from './text'
import { PAIRINGS, verticalLayouts, type PairingName } from './vertical'

/**
 * Type-only posters: the layouts that passed the sample review, set without the tool's art. Both are made
 * by the math decomposition and solved on ink (docs/LAYOUT_OPTICAL.md):
 * - `interlock`: a title split into pieces that interlock on their ink lines (interlock.ts).
 * - `stepped`: the 编辑式 stepped block.
 * - `justified`, `column`, `columns`: page grids measured on reference posters (grid.ts).
 *   `columns` sizes its type by a ladder of ink heights (ladder.ts).
 * - `vertical`: a vertical title with a turned Latin subtitle, in one of four face pairings (vertical.ts).
 * - `foot`: the title with its subtitle as the head, the smallest text as the foot (foot.ts).
 */
export const TYPE_POSTERS = ['interlock', 'stepped', 'justified', 'column', 'columns', 'vertical', 'foot'] as const
export type TypePosterKind = (typeof TYPE_POSTERS)[number]
/** How many different layouts a pick runs through. */
export const TYPE_PICKS = 8

export const TYPE_FACES: Record<TypePosterKind, FaceName[]> = {
  interlock: ['hanSong', 'hanSans', 'hanText', 'italic', 'mono'],
  stepped: ['grotesk'],
  justified: ['hanSans', 'grotesk', 'hanText', 'mono'],
  column: ['hanSans', 'grotesk', 'hanText', 'mono'],
  columns: ['hanSans', 'italic', 'hanText', 'mono'],
  foot: ['hanSans', 'grotesk', 'hanText', 'mono'],
  vertical: Array.from(new Set<FaceName>(['hanText', 'mono', ...Object.values(PAIRINGS).flatMap((pair) => [pair.title, pair.latin])])),
}

export interface TypePoster {
  layout: TypeLayout
  /** The type, in poster px (the page's short side is 800): scale it by short side / 800. */
  svg: string
  defs: string
  /** The largest relation miss, measured on the glyph outlines (px at the 800 px short side). */
  error: number
  missing: string[]
  count: number
}

const memo = new Map<string, TypeLayout[]>()

/** The name a kind's seed is drawn from: `interlock` keeps its first one, so a saved poster keeps its layouts. */
const SEED_NAMES: Partial<Record<TypePosterKind, string>> = { interlock: 'akong' }
const seedOf = (kind: TypePosterKind, text: ReturnType<typeof typeText>) => hash(`${SEED_NAMES[kind] ?? kind}|${text.title}|${text.subtitle}|${text.info}|${text.date}`) % 100000

/** The ranked layouts of a kind for this text and page. Memoised: a pick change only re-draws. */
export function typeLayouts(kind: TypePosterKind, fields: { title: string; subtitle: string; body: string; meta: string }, ratio: number, ladder: LadderName = 'golden', pairing: PairingName = 'songItalic', style: InterlockStyle = 'auto', marks: InterlockMarks = 'none') {
  const page = ratio >= 1 ? { width: Math.round(PAGE * ratio), height: PAGE } : { width: PAGE, height: Math.round(PAGE / ratio) }
  const key = JSON.stringify([kind, fields, page, kind === 'columns' ? ladder : kind === 'vertical' ? pairing : kind === 'interlock' ? `${style}|${marks}` : ''])
  const hit = memo.get(key)
  if (hit) return hit
  const text = typeText(fields)
  const seed = seedOf(kind, text)
  const all = kind === 'interlock' ? interlockLayouts(text, page, seed, 120, interlockSet(style, marks)) : kind === 'stepped' ? steppedLayouts(text, page, seed) : kind === 'columns' ? ladderLayouts(text, page, seed, ladder) : kind === 'vertical' ? verticalLayouts(text, page, seed, pairing) : kind === 'foot' ? footLayouts(text, page) : gridLayouts(text, page, seed, kind)
  // Only layouts whose relations hold on the outlines; stepped picks must differ in most of their hangs.
  const sound = all.filter((layout) => relationError(layout.runs, layout.relations) <= TOL / 2)
  const alike = kind === 'stepped' ? (a: TypeLayout, b: TypeLayout) => {
    const x = a.sig.split(',')
    const y = b.sig.split(',')
    return x.filter((v, i) => v !== y[i]).length < Math.ceil(x.length * 0.6)
  } : undefined
  const ranked = rank(sound, TYPE_PICKS, alike)
  if (memo.size > 64) memo.clear()
  memo.set(key, ranked)
  return ranked
}

/** Under this size (px at the 800 px short side) type is small: it takes `text`, the ink at 4.5:1. */
export const LARGE_TYPE = 24
export interface TypeColours {
  ink: string
  accent: string
  text?: string
}
const fillOf = (run: TypeRun, colours: TypeColours) => (run.accent ? colours.accent : run.size < LARGE_TYPE && !run.outline ? colours.text ?? colours.ink : colours.ink)

/** The pick-th (1-based, wrapping) layout of a kind, drawn in `ink` with `accent` for the accented piece. */
export function typePoster(kind: TypePosterKind, fields: { title: string; subtitle: string; body: string; meta: string }, ratio: number, pick: number, colours: TypeColours, ladder: LadderName = 'golden', pairing: PairingName = 'songItalic', style: InterlockStyle = 'auto', marks: InterlockMarks = 'none', frame: 'off' | TitleFrame = 'off', margin = 48, turn: 'off' | TurnSide = 'off', turnText: TurnText = 'name'): TypePoster | undefined {
  let ranked = typeLayouts(kind, fields, ratio, ladder, pairing, style, marks)
  // The title frame (bleed.ts): its own lockups at the type area's width, the frame's top on the margin, the paper's edge or one margin off the paper. Where none fits, the poster as it is.
  if (kind === 'interlock' && frame !== 'off') {
    const bled = bleedLayouts(typeText(fields), ratio >= 1 ? { width: Math.round(PAGE * ratio), height: PAGE } : { width: PAGE, height: Math.round(PAGE / ratio) }, margin, TITLE_FRAMES[frame] * margin, interlockSet(style, marks))
    if (bled.length) ranked = bled
  }
  // A turned line (turn.ts): the poster's own lockups without the date and the Latin small text, which stand turned on a side margin, with the flat line of the foot in the other bottom corner. Where none clears, the poster as it is.
  else if (kind === 'interlock' && turn !== 'off') {
    const { turned, kept, foot } = turnedParts(typeText(fields), turnText)
    const page = ratio >= 1 ? { width: Math.round(PAGE * ratio), height: PAGE } : { width: PAGE, height: Math.round(PAGE / ratio) }
    const stood = turnLayouts(typeLayouts(kind, { ...fields, meta: kept.join(' · ') }, ratio, ladder, pairing, style, marks), turned, page, margin, turn, interlockSet(style, marks).date, foot, interlockSet(style, marks).info)
    if (stood.length) ranked = stood
  }
  // A title of one character, or columns too wide for the page, has no vertical poster.
  if (!ranked.length && (kind === 'vertical' || kind === 'foot')) ranked = typeLayouts('justified', fields, ratio)
  // A title too short for its column (two characters stand too wide) takes the justified grid instead.
  if (!ranked.length && kind === 'column') ranked = typeLayouts('justified', fields, ratio)
  if (!ranked.length) return undefined
  const layout = ranked[(Math.max(1, Math.round(pick)) - 1) % ranked.length]
  const drawer = new TypeDrawer()
  const svg = layout.runs.map((run) => drawer.draw(run, fillOf(run, colours))).join('\n')
  const missing = Array.from(new Set(layout.runs.flatMap(missingIn)))
  return { layout, svg, defs: drawer.defsSvg(), error: relationError(layout.runs, layout.relations), missing, count: ranked.length }
}

export interface PictureType {
  poster: PicturePoster
  /** The type, in poster px. */
  svg: string
  defs: string
  missing: string[]
  count: number
}

const pictureMemo = new Map<string, TypeLayout[]>()

/**
 * The pick-th picture poster (picture.ts): a lockup solved at the type area's width and the picture grown
 * to fill the type area with it. Picks walk the places (picture above on the axis, below, above on the left
 * margin), then the lockups. Nothing when no lockup leaves the picture room (a wide page, a very long title).
 */
export function picturePoster(fields: { title: string; subtitle: string; body: string; meta: string }, page: { width: number; height: number }, margin: number, pick: number, ink: ArtInk, colours: TypeColours, style: InterlockStyle = 'auto', marks: InterlockMarks = 'none', corners = false, surround: boolean | 'half' | 'edge' | 'diagonal' | 'curve' = false): PictureType | undefined {
  // Four corners (picture.ts): a title of four characters in the corners, the picture between. Where the title or the page has none, the pair as it is.
  if (corners || surround) {
    // Surround (picture.ts): the picture in the middle, type on all four sides.
    const poster = (surround === 'curve' ? curvePoster(typeText(fields), ink, page, margin, interlockSet(style, marks)) : surround === 'diagonal' ? diagonalPoster(typeText(fields), ink, page, margin, interlockSet(style, marks)) : surround === 'edge' ? edgePoster(typeText(fields), ink, page, margin, interlockSet(style, marks)) : surround === 'half' ? halfSurroundPoster(typeText(fields), ink, page, margin, interlockSet(style, marks)) : surround ? surroundPoster(typeText(fields), ink, page, margin, interlockSet(style, marks)) : undefined) ?? (corners ? cornersPoster(typeText(fields), ink, page, margin, interlockSet(style, marks)) : undefined)
    if (poster) {
      const drawer = new TypeDrawer()
      const svg = poster.runs.map((run) => drawer.draw(run, fillOf(run, colours))).join('\n')
      return { poster, svg, defs: drawer.defsSvg(), missing: Array.from(new Set(poster.runs.flatMap(missingIn))), count: 1 }
    }
  }
  const key = JSON.stringify([fields, page, margin, style, marks])
  let lockups = pictureMemo.get(key)
  if (!lockups) {
    lockups = pictureLockups(typeText(fields), page, margin, 4, interlockSet(style, marks))
    if (pictureMemo.size > 32) pictureMemo.clear()
    pictureMemo.set(key, lockups)
  }
  if (!lockups.length) return undefined
  const count = lockups.length * PICTURE_PLACES.length
  const index = (Math.max(1, Math.round(pick)) - 1) % count
  // The picked pair, or the next one that fits.
  for (let step = 0; step < count; step += 1) {
    const i = (index + step) % count
    const poster = placePicture(lockups[Math.floor(i / PICTURE_PLACES.length)], ink, page, margin, PICTURE_PLACES[i % PICTURE_PLACES.length])
    if (!poster) continue
    const drawer = new TypeDrawer()
    const svg = poster.runs.map((run) => drawer.draw(run, fillOf(run, colours))).join('\n')
    return { poster, svg, defs: drawer.defsSvg(), missing: Array.from(new Set(poster.runs.flatMap(missingIn))), count }
  }
  return undefined
}

export interface CutType {
  poster: CutPoster
  /** The type, in poster px. */
  svg: string
  defs: string
  missing: string[]
  count: number
}

const cutMemo = new Map<string, CutPoster[]>()

/**
 * The pick-th poster whose picture cuts into the type or the page (cut.ts): `behind` sets a short title
 * behind the picture, `crop` hangs a lockup top left and bleeds the picture off the right and bottom edges.
 * Nothing when the rules leave no poster (a long title for `behind`, a wide page, a flat picture for `crop`).
 */
export function cutPoster(kind: CutKind, fields: { title: string; subtitle: string; body: string; meta: string }, page: { width: number; height: number }, margin: number, pick: number, ink: ArtInk, mask: ArtMask, colours: TypeColours, style: InterlockStyle = 'auto', marks: InterlockMarks = 'none'): CutType | undefined {
  // The picture's ink is part of the question: its box, mass and centre stand for it in the key.
  const key = JSON.stringify([kind, fields, page, margin, style, marks, ink.l, ink.r, ink.t, ink.b, Math.round(ink.n), Math.round(ink.mx), Math.round(ink.my)])
  let posters = cutMemo.get(key)
  if (!posters) {
    posters = (kind === 'behind' ? behindPosters : cropPosters)(typeText(fields), page, margin, ink, mask, interlockSet(style, marks))
    if (cutMemo.size > 16) cutMemo.clear()
    cutMemo.set(key, posters)
  }
  if (!posters.length) return undefined
  const poster = posters[(Math.max(1, Math.round(pick)) - 1) % posters.length]
  const drawer = new TypeDrawer()
  const svg = poster.runs.map((run) => drawer.draw(run, fillOf(run, colours))).join('\n')
  return { poster, svg, defs: drawer.defsSvg(), missing: Array.from(new Set(poster.runs.flatMap(missingIn))), count: posters.length }
}

export interface OverType {
  poster: OverPoster
  /** The paper halo, then the type, in poster px. */
  halo: string
  svg: string
  defs: string
  missing: string[]
  count: number
}

/**
 * The lockups for a picture that fills the page: the type-only poster's own (interlockLayouts: 54–62% of the short
 * side wide, with every tracking, gap and edge rule of that poster), not ones stretched to the type area's
 * width. Stretched ones failed the sample review: middle lines tracked to 0.9 em, the Latin line pushed
 * out of the middle level, a title 88% of the page wide.
 */
export function overLockups(fields: { title: string; subtitle: string; body: string; meta: string }, page: { width: number; height: number }, margin: number, style: InterlockStyle = 'auto', marks: InterlockMarks = 'none'): TypeLayout[] {
  // Where the page is too short for them beside the picture's body, the same lockups are solved narrower.
  const room = lockupRoom(page, margin)
  const tall = (layout: TypeLayout) => { const u = union(layout.runs.map(abs)); return u.b - u.t }
  let lockups = typeLayouts('interlock', fields, page.width / page.height, undefined, undefined, style, marks).filter((layout) => tall(layout) <= room).slice(0, 4)
  if (!lockups.length) {
    const text = typeText(fields)
    const seed = seedOf('interlock', text)
    for (const share of [0.46, 0.4, 0.34]) {
      const fit = interlockLockups(text, page, share * Math.min(page.width, page.height), seed, 120, interlockSet(style, marks)).filter((layout) => relationError(layout.runs, layout.relations) <= TOL / 2 && tall(layout) <= room)
      if (fit.length) { lockups = rank(fit, 4); break }
    }
  }
  return lockups
}

/**
 * The pick-th poster on a picture that fills the page (over.ts): a lockup hung on the type area, in the place
 * that covers the least of the picture, every glyph with a tight step of paper around it. Picks walk the
 * lockups in their calmest place, then their next places.
 */
export function overPoster(fields: { title: string; subtitle: string; body: string; meta: string }, page: { width: number; height: number }, margin: number, pick: number, fieldOf: (body: OverBody) => Occupancy | undefined, k: number, colours: TypeColours & { ground: string }, style: InterlockStyle = 'auto', marks: InterlockMarks = 'none'): OverType | undefined {
  const lockups = overLockups(fields, page, margin, style, marks)
  if (!lockups.length) return undefined
  // Picks walk the lockups, then each one's places: only the picked lockup asks the picture to be drawn.
  const index = Math.max(1, Math.round(pick)) - 1
  const places = placeOver(lockups[index % lockups.length], page, margin, fieldOf, k)
  if (!places.length) return undefined
  const poster = places[Math.floor(index / lockups.length) % places.length]
  const count = lockups.length * places.length
  const drawer = new TypeDrawer()
  const halo = drawHalo(drawer, poster.runs, colours.ground)
  const svg = poster.runs.map((run) => drawer.draw(run, fillOf(run, colours))).join('\n')
  return { poster, halo, svg, defs: drawer.defsSvg(), missing: Array.from(new Set(poster.runs.flatMap(missingIn))), count }
}

export type { ArtInk, PicturePoster } from './picture'
export type { OverBody, OverPoster, OverPlace } from './over'
export { HALO } from './over'
export { bleedLayouts, CUT_MOST, TITLE_FRAMES, type TitleFrame, TURNS, TURN_TEXTS, turnedParts, turnLayouts, type TurnSide, type TurnText }
export type { ArtMask, CutKind, CutPoster, PairMeasures } from './cut'
