import type { ImageRef } from '../config/types'
import type { AxisPage, GraphicElement } from '../page/types'
import { tools } from '../tools'
import { getToolImageInfo } from '../tools/image/store'

/** A photo's key (`sample:chair`, `upload:…`) as a page file names it. */
export const photoRef = (key: string): ImageRef => (key.startsWith('upload:') ? { upload: key, file: getToolImageInfo(key)?.label ?? key } : { sample: key.replace(/^sample:/, '') })

/** The key of the photo a page file names. */
export const photoKey = (ref: ImageRef): string => ('sample' in ref ? `sample:${ref.sample}` : 'upload' in ref ? ref.upload : '')

/** The input a tool's photo goes to; undefined when it takes none. */
export const photoInput = (toolId: string): string | undefined => tools.find(({ id }) => id === toolId)?.inputs.find(({ kind }) => kind === 'image')?.id

/**
 * The picture a photo picked for the chosen element goes to: the element itself, or, for a tool that only shows
 * what is under it (a pane of glass), the nearest picture under it that takes a photo.
 */
export function photoHolder({ elements }: Pick<AxisPage, 'elements'>, chosen: string | undefined): GraphicElement | undefined {
  const at = elements.findIndex(({ id }) => id === chosen)
  const element = elements[at]
  if (!element || !('tool' in element)) return undefined
  if (photoInput(element.tool)) return element
  if (!tools.find(({ id }) => id === element.tool)?.piece?.under) return undefined
  return elements.slice(0, at).findLast((under): under is GraphicElement => 'tool' in under && !!photoInput(under.tool))
}
