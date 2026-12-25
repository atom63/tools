import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { basename, dirname, join, resolve } from 'node:path'
import { FRAME_RANGES, isPage, pagePalettes, OVERRIDE_RANGES, resolvePage, TEXT_DEFAULTS, TEXT_RANGES } from '../src/page/resolve'
import { EFFECTS } from '../src/effects/effects'
import { FOLD_AMOUNT, FOLD_DEPTH, FOLD_GROUND, FOLD_LINES, FOLD_THICKNESS } from '../src/fold/fold'
import { ACRYLIC, ACRYLICS, TOUCHES } from '../src/acrylic/acrylic'
import { FINISHES, LIGHT_AT, PATTERNS, reliefRange, SHEET_FINISHES, TINTS } from '../src/finish/finish'
import { PAPER_AMOUNT, PAPER_KINDS, PAPER_SEED } from '../src/paper/paper'
import { CORNER_RANGE, MOVE_RANGES, MOVES, PAGE_TARGETS } from '../src/page/motion'
import { freePhotoName, mapPhotos, pagePhotos, photoDataUrl, photoType, readPhoto } from '../src/page/photos'
import { GRID_DEFAULTS, GRID_RANGES, pageGrid } from '../src/page/grid'
import { drawFrames, drawPictures, framedPictures, inkBounds, lyingPicture, pageDrawer, preparePage, sideOf, type Notice, type PageOutput, type Picture } from '../src/page/render'
import { ALIGNS, FITS, PAGE_FORMAT, SHEET_FIELDS, TEXT_COLORS, type AxisPage, type ResolvedPage } from '../src/page/types'
import { readToolAsset } from '../scripts/toolAssets'
import { RISO_INKS } from '../src/separation/inks'
import { DEFAULT_SEPARATION, SEPARATION_LIMITS } from '../src/separation/settings'
import { tools } from '../src/tools'
import { FACE_NAMES } from '../src/tools/layout/face'
import { RATIO_IDS, RATIO_SIZES } from '../src/tools/ratios'
import { CURVES } from '../src/motion/curves'
import { LETTER_MOVES, LETTER_ORDERS, LETTER_UNITS } from '../src/motion/letters'
import { MAX_TIMELINE_FRAMES } from '../src/tools/timeline'
import type { ToolInputValues } from '../src/tools/types'
import type { PageBack, RenderSession } from './browser'
import { backPass, LYING_TRIM, hasBack, lyingPass } from '../src/page/effects'
import { configName, formatIssues, loadPictures } from './load'

export interface LoadedPage {
  page: ResolvedPage
  /** The page at a loop position; without one, the still its `t` names. */
  draw: (t?: number) => PageOutput
  /** What is printed on its back, when anything is. */
  back?: PageBack
  name: string
  dir: string
  warnings: string
}

export function noticeText(notice: Notice): string {
  if ('px' in notice) return `the text is ${notice.px} px ${notice.kind} than its frame`
  if (notice.kind === 'missing') return `its face has no ${notice.text}; left out`
  return `the frame is too narrow for ${notice.text}, cut over two lines; widen the frame or set a smaller size`
}

/** Reads a page file, loads and draws its elements' pictures; throws with its errors. */
export async function loadPage(path: string, session: () => Promise<RenderSession>, options: { guides?: boolean } = {}): Promise<LoadedPage> {
  const absolute = resolve(path)
  const label = basename(absolute)
  const page = resolvePage(JSON.parse(await readFile(absolute, 'utf8')), tools)
  if (!('elements' in page)) throw new Error(formatIssues(path, page.issues).trimEnd())
  const loaded = await loadSides(page, absolute, session, page.photos, options)
  return { page, ...loaded, name: configName(absolute), dir: dirname(absolute), warnings: formatIssues(label, page.issues) + loaded.warnings }
}

/** Px of a sheet's drawing to each canvas px: it is turned and scaled once more on the page. */
const SHEET_SCALE = 2

/** Draws what is on both sides of a page, and first the sheets that lie on it. */
async function loadSides(page: ResolvedPage, absolute: string, session: () => Promise<RenderSession>, photos: Record<string, string>, options: { guides?: boolean } = {}, trim = 0): Promise<Pick<LoadedPage, 'draw' | 'back' | 'warnings'>> {
  const { draw, warnings } = await loadSide(sideOf(page, 'front'), absolute, session, photos, options)
  if (!hasBack(page)) return { draw, warnings }
  const behind = await loadSide(sideOf(page, 'back'), absolute, session, photos)
  const { print, finishes } = behind.draw()
  return { draw, back: { svg: print, effects: backPass(page, finishes, trim) }, warnings: warnings + behind.warnings }
}

async function loadSide(page: ResolvedPage, absolute: string, session: () => Promise<RenderSession>, photos: Record<string, string>, options: { guides?: boolean } = {}): Promise<Pick<LoadedPage, 'draw' | 'warnings'>> {
  const { pictures, inputs, ...drawn } = await drawnPictures(page, absolute, session, photos)
  let { warnings } = drawn
  const drawer = pageDrawer(page, pictures, options)
  const draw = (t = page.t) => drawer(t, drawFrames(page, inputs, t))
  for (const notice of draw().notices) warnings += `${basename(absolute)}: warning ${notice.id}: ${noticeText(notice)}\n`
  return { draw, warnings }
}

/** The pictures on one side of the page at `absolute`, each with where its ink is. The faces its text needs are loaded too. */
export async function drawnPictures(page: ResolvedPage, absolute: string, session: () => Promise<RenderSession>, photos: Record<string, string>): Promise<{ pictures: Record<string, Picture>; inputs: Record<string, ToolInputValues>; warnings: string }> {
  let warnings = ''
  const inputs: Record<string, ToolInputValues> = {}
  for (const element of page.elements) {
    // A hidden element is not drawn, so its photo need not be there.
    if (element.kind !== 'graphic' || page.overrides[element.id]?.hidden) continue
    const loaded = await loadPictures(element.config, absolute, session, [], `${element.id}.`, photos)
    inputs[element.id] = loaded.inputs
    warnings += loaded.warnings
  }
  await preparePage(page, inputs, readToolAsset)
  const pictures = drawPictures(page, inputs)
  for (const picture of framedPictures(page, pictures)) {
    const { data } = await (await session()).pixels(picture.svg, picture.width, picture.height)
    picture.ink = inkBounds(data, picture.width, picture.height, picture.background) ?? picture.ink
  }
  for (const { id, ...element } of page.elements) {
    if (element.kind !== 'sheet' || page.overrides[id]?.hidden) continue
    const { sheet, flip } = element
    const { width, height } = RATIO_SIZES[sheet.canvas]
    const { draw, back, warnings: about } = await loadSides(sheet, absolute, session, photos, {}, LYING_TRIM)
    const { print, finishes } = draw()
    const png = await (await session()).rasterize(print, width * SHEET_SCALE, height * SHEET_SCALE, lyingPass(sheet, flip, finishes), back)
    pictures[id] = lyingPicture(sheet, `data:image/png;base64,${Buffer.from(png).toString('base64')}`, page.palette.roles.background)
    warnings += about
  }
  return { pictures, inputs, warnings }
}

/** The page file at `path` with the photos it names beside it in the file itself, so it opens anywhere. */
export async function packPage(path: string): Promise<AxisPage> {
  const absolute = resolve(path)
  const page = await readPageFile(absolute)
  const photos: Record<string, string> = {}
  const names = new Map<string, string>()
  for (const ref of pagePhotos(page)) {
    if ('sample' in ref) continue
    if ('from' in ref) throw new Error(`${basename(absolute)}: ${ref.from} is a configuration; render it and give the picture as { "file": … } to pack it`)
    if (!ref.file) throw new Error(`${basename(absolute)}: a photo has no file name; give it as { "file": … }`)
    if (names.has(ref.file)) continue
    const type = photoType(ref.file)
    const carried = readPhoto(page.photos?.[ref.file])
    if (!carried && !type) throw new Error(`${basename(absolute)}: ${ref.file} is not a JPEG, PNG, WebP, GIF or AVIF image`)
    const name = freePhotoName(ref.file, carried?.type ?? type!, (taken) => Object.hasOwn(photos, taken))
    names.set(ref.file, name)
    photos[name] = carried ? page.photos![ref.file] : photoDataUrl({ type: type!, base64: await readFile(resolve(dirname(absolute), ref.file), 'base64').catch(() => {
      throw new Error(`${basename(absolute)}: ${ref.file} not found (looked in ${dirname(absolute)})`)
    }) })
  }
  const packed = { ...mapPhotos(page, (ref) => ('file' in ref && ref.file ? { file: names.get(ref.file)! } : ref)), photos }
  if (!Object.keys(photos).length) delete (packed as AxisPage).photos
  return packed
}

/** The page file at `path` with the photos it carries written to `dir`, named there by the page. Gives the names written. */
export async function unpackPage(path: string, dir: string): Promise<{ page: AxisPage; written: string[] }> {
  const { photos = {}, ...page } = await readPageFile(resolve(path))
  const names = new Map<string, string>()
  const written: string[] = []
  for (const [name, dataUrl] of Object.entries(photos)) {
    const photo = readPhoto(dataUrl)
    if (!photo) continue
    const bytes = Buffer.from(photo.base64, 'base64')
    await mkdir(dir, { recursive: true })
    const taken = new Set<string>()
    for (;;) {
      const free = freePhotoName(name, photo.type, (candidate) => taken.has(candidate))
      const at = join(dir, free)
      // The file system says what is there (on a Mac `Lamp.jpg` is `lamp.jpg`): another file is never written over.
      const made = await writeFile(at, bytes, { flag: 'wx' }).then(() => true, (error: NodeJS.ErrnoException) => {
        if (error.code !== 'EEXIST') throw error
        return false
      })
      if (made) written.push(at)
      if (made || (await readFile(at).catch(() => undefined))?.equals(bytes)) {
        names.set(name, free)
        break
      }
      taken.add(free)
    }
  }
  return { page: mapPhotos(page, (ref) => ('file' in ref && ref.file && names.has(ref.file) ? { file: names.get(ref.file)! } : ref)), written }
}

export async function readPageFile(absolute: string): Promise<AxisPage> {
  const raw: unknown = JSON.parse(await readFile(absolute, 'utf8'))
  if (!isPage(raw)) throw new Error(`${basename(absolute)}: not a page file (axis/2)`)
  const read = resolvePage(raw, tools)
  if (!('elements' in read)) throw new Error(formatIssues(basename(absolute), read.issues).trimEnd())
  return raw as unknown as AxisPage
}

/** What a page file accepts, for `axis describe page`. */
export function describePage() {
  return {
    format: PAGE_FORMAT,
    canvas: RATIO_SIZES,
    palettes: pagePalettes(tools).map(({ id, label, roles }) => ({ id, label, roles })),
    grid: { defaults: GRID_DEFAULTS, ranges: GRID_RANGES, defaultRows: Object.fromEntries(RATIO_IDS.map((ratio) => [ratio, pageGrid(ratio)!.rows])) },
    frame: { ranges: FRAME_RANGES, aligns: ALIGNS, fits: FITS },
    text: { defaults: TEXT_DEFAULTS, faces: FACE_NAMES, colors: TEXT_COLORS, ranges: TEXT_RANGES },
    overrides: { ranges: OVERRIDE_RANGES, flags: ['hidden', 'locked'] },
    timeline: { targets: MOVES.map((move) => `<element id>.${move}`).concat('<text id>.letters', '<shape id>.corners', '<element id>.seed', '<element id>.parameters.<a number of its tool>', ...PAGE_TARGETS), ranges: { ...MOVE_RANGES, corners: CORNER_RANGE }, letters: { moves: LETTER_MOVES, by: LETTER_UNITS, orders: LETTER_ORDERS, stagger: [0, 1] }, eases: CURVES, maxFrames: MAX_TIMELINE_FRAMES },
    effects: EFFECTS,
    separation: { inks: ['palette', ...RISO_INKS.map(({ id }) => id)], defaults: DEFAULT_SEPARATION, ranges: SEPARATION_LIMITS },
    paper: { kinds: PAPER_KINDS, amount: PAPER_AMOUNT, seed: PAPER_SEED },
    finish: { element: FINISHES, sheet: SHEET_FINISHES, tints: TINTS, patterns: PATTERNS, relief: { foil: reliefRange('foil'), holo: reliefRange('holo'), uv: reliefRange('uv'), emboss: reliefRange('emboss') }, light: LIGHT_AT },
    acrylic: { kinds: ACRYLICS, ranges: ACRYLIC, touch: TOUCHES },
    photos: 'data URLs by file name; `axis pack` writes them, `axis unpack` takes them out',
    sheets: { fields: SHEET_FIELDS, side: ['front', 'back'] },
    fold: { maxLines: FOLD_LINES, minDepth: FOLD_DEPTH, amount: FOLD_AMOUNT, thickness: FOLD_THICKNESS, ground: FOLD_GROUND },
  }
}
