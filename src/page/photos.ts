import type { ImageRef } from '../config/types'
import type { AxisPage } from './types'

/*
 * The photos a page's pictures are made from. A page file can carry them itself (`photos`, data URLs by file
 * name), so it opens anywhere; a `{ "file" }` that is not among them is looked for beside the page.
 */

/** The photo types a page can carry, by the ending a file of that type has. */
const TYPES: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', avif: 'image/avif' }
const HEAD = /^data:(image\/(?:jpeg|png|webp|gif|avif));base64,(?=.)/

export interface PhotoBytes {
  type: string
  base64: string
}

/** A carried photo taken apart; undefined when it is not a photo a page can carry. */
export function readPhoto(dataUrl: unknown): PhotoBytes | undefined {
  const head = typeof dataUrl === 'string' ? HEAD.exec(dataUrl) : null
  if (!head) return undefined
  const base64 = (dataUrl as string).slice(head[0].length)
  // Megabytes long: looked over for a wrong character, which never backtracks.
  return base64.length % 4 || /[^A-Za-z0-9+/=]/.test(base64) ? undefined : { type: head[1], base64 }
}

export const photoDataUrl = ({ type, base64 }: PhotoBytes) => `data:${type};base64,${base64}`

/** The type of a photo file by its name's ending; undefined when a page cannot carry it. */
export const photoType = (name: string): string | undefined => TYPES[name.split('.').pop()?.toLowerCase() ?? '']

/** Whether a page can carry a photo of this type. */
export const isPhotoType = (type: string) => Object.values(TYPES).includes(type)

const isRef = (value: unknown): value is ImageRef => typeof value === 'object' && value !== null

type Elements = AxisPage['elements']

const inElements = (elements: Elements, change: (ref: ImageRef) => ImageRef): Elements => {
  let changed = false
  const next = elements.map((element) => {
    if (!('tool' in element) || !element.inputs) return element
    const inputs = Object.fromEntries(Object.entries(element.inputs).map(([id, value]) => [id, isRef(value) ? change(value) : value]))
    if (Object.entries(inputs).every(([id, value]) => value === element.inputs![id])) return element
    changed = true
    return { ...element, inputs }
  })
  return changed ? next : elements
}

/** The page with every photo it names, on its sheets too, put through `change`. What stays the same stays the same object. */
export function mapPhotos(page: AxisPage, change: (ref: ImageRef) => ImageRef): AxisPage {
  const elements = inElements(page.elements, change)
  const sheets = page.sheets && Object.entries(page.sheets).map(([name, sheet]) => [name, sheet, inElements(sheet.elements, change)] as const)
  const sheetsChanged = sheets?.some(([, sheet, next]) => next !== sheet.elements)
  if (elements === page.elements && !sheetsChanged) return page
  return { ...page, elements, ...(sheetsChanged ? { sheets: Object.fromEntries(sheets!.map(([name, sheet, next]) => [name, next === sheet.elements ? sheet : { ...sheet, elements: next }])) } : {}) }
}

/** Every photo the page names, on its sheets too. */
export function pagePhotos(page: AxisPage): ImageRef[] {
  const refs: ImageRef[] = []
  mapPhotos(page, (ref) => {
    refs.push(ref)
    return ref
  })
  return refs
}

/** `name` as a photo's file name nothing else has: no folders, no leading dot, the ending of its `type` where it has no photo's, and numbered when `taken` says another photo has it. */
export function freePhotoName(name: string, type: string, taken: (name: string) => boolean): string {
  const last = name.split(/[\\/]/).pop()!.replace(/^\.+/, '') || 'photo'
  const own = Object.entries(TYPES).find(([, each]) => each === type)?.[0]
  // A name with another type's ending gets the right one after it: the folder and the page go by it.
  const plain = !own || photoType(last) === type ? last : `${last}.${own}`
  const dot = plain.lastIndexOf('.')
  const [stem, ending] = dot > 0 ? [plain.slice(0, dot), plain.slice(dot)] : [plain, '']
  for (let n = 1; ; n += 1) {
    const candidate = n === 1 ? plain : `${stem}-${n}${ending}`
    if (!taken(candidate)) return candidate
  }
}

/** A photo's file name, with an ending from its type when it has none (the workspace folder knows photos by it). */
export const withExtension = (name: string, type: string) => (/\.[a-z0-9]+$/i.test(name) ? name : `${name || 'photo'}.${type.replace(/^image\//, '').replace('jpeg', 'jpg')}`)
