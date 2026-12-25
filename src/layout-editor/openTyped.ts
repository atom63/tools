import { restoreUploads } from '../lib/keptUploads'
import { composePage, elementRequest, inkBounds, prepareText, type Picture } from '../page/render'
import { resolvePage } from '../page/resolve'
import type { AxisPage } from '../page/types'
import { renderOutput } from '../render/outputs'
import { tools } from '../tools'
import { fetchToolAsset } from '../tools/assets'
import { loadFaces } from '../tools/layout/face'
import { loadPhrases } from '../tools/layout/phrases'
import { generateFaces, generateLayout } from './generate'
import { elementInputs, picturePixels } from './usePagePictures'
import { typedPage, type TypedConfig } from './typedConfig'

/**
 * The page a configuration with type opens as, arranged by the layout engine as "Generate" would. Where the
 * engine has no room for these words, or the picture cannot be drawn, the plain setting stays.
 */
export async function arrangeTyped(typed: TypedConfig): Promise<AxisPage> {
  // A photo of its own draws once this browser has it back.
  await restoreUploads()
  const page = typedPage(typed)
  try {
    const resolved = resolvePage(page, tools)
    const id = page.layout?.picture
    if (!('elements' in resolved) || !id) return page
    const element = resolved.elements.find((item) => item.id === id)
    if (element?.kind !== 'graphic') return page
    const request = elementRequest(resolved, element, elementInputs(element).inputs)
    const words = Object.values(page.layout ?? {}).filter((value) => typeof value === 'string').join('')
    const [{ svg, width, height }] = await Promise.all([
      renderOutput(element.config.tool.id, request, { lane: 1 }),
      prepareText(resolved, fetchToolAsset),
      loadFaces(generateFaces(page), fetchToolAsset, words),
      loadPhrases(),
    ])
    const { background } = request.palette
    const pixels = await picturePixels({ svg, width, height, background })
    if (!pixels) return page
    const picture: Picture = { svg, width, height, background, ink: inkBounds(pixels.data, width, height, background) ?? request.canvas.content }
    const made = generateLayout(page, resolved, composePage(resolved, { [id]: picture }).layers, 1, pixels)
    return 'page' in made ? made.page : page
  } catch {
    return page
  }
}
