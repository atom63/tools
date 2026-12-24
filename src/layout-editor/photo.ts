import type { ImageRef } from '../config/types'
import { tools } from '../tools'
import { getToolImageInfo } from '../tools/image/store'

/** A photo's key (`sample:chair`, `upload:…`) as a page file names it. */
export const photoRef = (key: string): ImageRef => (key.startsWith('upload:') ? { upload: key, file: getToolImageInfo(key)?.label ?? key } : { sample: key.replace(/^sample:/, '') })

/** The key of the photo a page file names. */
export const photoKey = (ref: ImageRef): string => ('sample' in ref ? `sample:${ref.sample}` : 'upload' in ref ? ref.upload : '')

/** The input a tool's photo goes to; undefined when it takes none. */
export const photoInput = (toolId: string): string | undefined => tools.find(({ id }) => id === toolId)?.inputs.find(({ kind }) => kind === 'image')?.id
