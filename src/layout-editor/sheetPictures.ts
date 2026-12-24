import { applyEffects, effectsSupported } from '../effects/browser'
import { canvasPng } from '../engine/rasterize'
import { backPass, hasBack, LYING_TRIM, lyingPass } from '../page/effects'
import { elementRequest, lyingPicture, prepareText, renderPage, sideOf, type Picture } from '../page/render'
import type { ResolvedPage } from '../page/types'
import { outputKey } from '../render/outputs'
import { rasterise } from '../render/rasterise'
import { fetchToolAsset } from '../tools/assets'
import { RATIO_SIZES } from '../tools/ratios'
import { drawGraphic, elementInputs } from './usePagePictures'

/** The most px of a sheet to each canvas px of its own, as the CLI draws it: a larger export turns and scales that once more. */
const FINEST = 2

/** The back of a page, printed and handled, for the folds it shows through; undefined when nothing is printed there. */
export async function backCanvas(page: ResolvedPage, pictures: Record<string, Picture>, scale: number, trim = 0): Promise<HTMLCanvasElement | undefined> {
  if (!hasBack(page) || !effectsSupported()) return undefined
  const { print, width, height, finishes } = renderPage(sideOf(page, 'back'), pictures)
  const canvas = await rasterise(print, Math.round(width * scale), Math.round(height * scale))
  const pass = backPass(page, finishes, trim)
  if (pass) await applyEffects(canvas, pass)
  return canvas
}

/** The tools' pictures on both sides of a sheet, with what each is drawn from. */
export const sheetGraphics = (sheet: ResolvedPage) =>
  sheet.elements.flatMap((element) => {
    if (element.kind !== 'graphic' || sheet.overrides[element.id]?.hidden) return []
    const { inputs, lost } = elementInputs(element)
    const request = elementRequest(sheet, element, inputs)
    return [{ element, request, lost, key: outputKey(element.config.tool.id, request) }]
  })

const dataUrl = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error ?? new Error('The sheet could not be read'))
    reader.readAsDataURL(blob)
  })

/** Every picture of a page, its sheets' too, drawn once and outside the editor. */
export async function drawPagePictures(page: ResolvedPage, signal?: AbortSignal): Promise<Record<string, Picture>> {
  const graphics = sheetGraphics(page).map(async ({ element, request, key }) => [element.id, await drawGraphic(element, request, key, signal)] as const)
  const sheets = page.elements.flatMap((element) => {
    if (element.kind !== 'sheet' || page.overrides[element.id]?.hidden) return []
    return [drawSheet(element.sheet, element.flip, page.palette.roles.background, 1, signal).then(({ href, ...picture }) => {
      URL.revokeObjectURL(href)
      return [element.id, picture] as const
    })]
  })
  const [drawn] = await Promise.all([Promise.all([...graphics, ...sheets]), prepareText(page, fetchToolAsset)])
  return Object.fromEntries(drawn)
}

/** A sheet with its print, its paper and its wear on both sides, before it is folded. */
interface Printed {
  front: HTMLCanvasElement
  back?: HTMLCanvasElement
}

/** The sheets printed last at the canvas's own size: while a hand folds one, only the folding is drawn. */
const printed = new Map<string, Printed>()
const PRINTED = 3

async function printSheet(sheet: ResolvedPage, flip: boolean, scale: number, signal?: AbortSignal): Promise<Printed> {
  const graphics = sheetGraphics(sheet)
  const shaded = effectsSupported()
  // How far it is folded and how thin it is are said by the folding alone.
  const key = JSON.stringify([shaded || flip, graphics.map((item) => item.key), { ...sheet, fold: sheet.fold?.lines }], (name, value) => (name === 'config' || name === 'issues' ? undefined : value))
  const kept = scale <= 1 ? printed.get(key) : undefined
  if (kept) return kept
  const drawn = graphics.map(async ({ element, request, key }) => [element.id, await drawGraphic(element, request, key, signal)] as const)
  const [pictures] = await Promise.all([Promise.all(drawn).then((items) => Object.fromEntries(items)), prepareText(sheet, fetchToolAsset)])
  signal?.throwIfAborted()
  const { width, height } = RATIO_SIZES[sheet.canvas]
  const { svg, print, finishes } = renderPage(sideOf(sheet, flip && !shaded ? 'back' : 'front'), pictures)
  const front = await rasterise(shaded ? print : svg, width * scale, height * scale)
  const back = await backCanvas(sheet, pictures, scale, LYING_TRIM)
  signal?.throwIfAborted()
  if (shaded) {
    const pass = lyingPass(sheet, flip, finishes)
    const steps = pass.steps.slice(0, -1)
    if (steps.length) await applyEffects(front, { ...pass, clear: false, steps })
  }
  const result = { front, back }
  if (scale <= 1) {
    printed.set(key, result)
    for (const old of [...printed.keys()].slice(0, -PRINTED)) printed.delete(old)
  }
  return result
}

/** A sheet as it lies on a page of this ground colour, folded, on a clear ground. A browser without WebGL 2 shows it open and clean. */
export async function drawSheet(sheet: ResolvedPage, flip: boolean, ground: string, scale: number, signal?: AbortSignal): Promise<Picture & { href: string }> {
  const { front, back } = await printSheet(sheet, flip, scale, signal)
  signal?.throwIfAborted()
  const shaded = effectsSupported()
  let canvas = front
  if (shaded) {
    canvas = Object.assign(document.createElement('canvas'), { width: front.width, height: front.height })
    canvas.getContext('2d')!.drawImage(front, 0, 0)
    const pass = lyingPass(sheet, flip)
    await applyEffects(canvas, { ...pass, steps: pass.steps.slice(-1) }, back)
  }
  const png = await canvasPng(canvas)
  const picture = lyingPicture(shaded ? sheet : { ...sheet, fold: undefined }, await dataUrl(png), ground)
  return { ...picture, ...(shaded ? {} : { open: true as const }), href: URL.createObjectURL(png) }
}

/** The page's pictures as an export of this scale takes them: on the canvas its sheets are drawn at 1x. */
export async function exportPictures(page: ResolvedPage, pictures: Record<string, Picture>, scale: number): Promise<Record<string, Picture>> {
  if (scale <= 1) return pictures
  const fine = { ...pictures }
  for (const element of page.elements) {
    if (element.kind !== 'sheet' || page.overrides[element.id]?.hidden) continue
    const { href, ...picture } = await drawSheet(element.sheet, element.flip, page.palette.roles.background, Math.min(FINEST, scale))
    URL.revokeObjectURL(href)
    fine[element.id] = picture
  }
  return fine
}
