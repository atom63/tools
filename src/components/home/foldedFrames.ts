import { applyEffects, effectsSupported } from '../../effects/browser'
import { effectPass } from '../../page/effects'
import { pageDrawer, prepareText } from '../../page/render'
import { resolvePage } from '../../page/resolve'
import type { AxisPage } from '../../page/types'
import { rasterise } from '../../render/rasterise'
import { tools } from '../../tools'
import { fetchToolAsset } from '../../tools/assets'
import { FPS, type Frames } from './loop'

/** A folded page opening and closing: the page is drawn once, and every frame folds that picture. Undefined where it cannot be folded. */
export async function foldedFrames(page: AxisPage, width: number): Promise<Frames | undefined> {
  const resolved = resolvePage(page, tools)
  if (!('elements' in resolved) || !effectsSupported()) return undefined
  await prepareText(resolved, fetchToolAsset)
  const { print: svg, width: wide, height: high, finishes, acrylics } = pageDrawer(resolved, {})(0)
  const height = Math.round((width * high) / wide)
  const sheet = await rasterise(svg, width, height)
  const total = Math.round(resolved.timeline.seconds * FPS)
  const frames: ImageBitmap[] = []
  for (let index = 0; index < total; index += 1) {
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    canvas.getContext('2d')!.drawImage(sheet, 0, 0)
    const pass = effectPass(resolved, index / total, finishes, acrylics)
    if (pass) await applyEffects(canvas, pass)
    frames.push(await createImageBitmap(canvas))
  }
  return { frames, width, height }
}
