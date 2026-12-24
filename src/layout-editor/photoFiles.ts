import type { ImageRef } from '../config/types'
import { holdUpload, keepUpload, uploadFile } from '../lib/keptUploads'
import { freePhotoName, mapPhotos, pagePhotos, isPhotoType, photoDataUrl, readPhoto, type PhotoBytes } from '../page/photos'
import type { AxisPage } from '../page/types'
import { renderPool } from '../render/pool'
import { getToolImageInfo, registerToolImageInfo, toolImageInfo } from '../tools/image/store'

/*
 * Between a page file, which carries its photos, and a page in the editor, which names photos this browser
 * holds by their key.
 */

export interface TakenPhoto {
  key: string
  file: File
}

const toFile = ({ type, base64 }: PhotoBytes, name: string) => new File([Uint8Array.from(atob(base64), (character) => character.charCodeAt(0))], name, { type })

/** A photo as a file a page can carry: as it came, or drawn into a PNG when its type (a HEIC, a BMP, an SVG) is not one. */
export async function plainPhoto(file: Blob): Promise<Blob> {
  if (isPhotoType(file.type)) return file
  const href = URL.createObjectURL(file)
  try {
    const image = new Image()
    image.src = href
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = image.naturalWidth
    canvas.height = image.naturalHeight
    canvas.getContext('2d')!.drawImage(image, 0, 0)
    return await new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('the photo cannot be drawn'))), 'image/png'))
  } finally {
    URL.revokeObjectURL(href)
  }
}

async function toBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  const pieces: string[] = []
  for (let at = 0; at < bytes.length; at += 0x8000) pieces.push(String.fromCharCode(...bytes.subarray(at, at + 0x8000)))
  return btoa(pieces.join(''))
}

/**
 * A page file's page with the photos it carries decoded, named by key and no longer in the page; what does not
 * decode here stays in it. `missing` are the photos it names as files and has not got.
 */
export async function takePhotos({ photos = {}, ...page }: AxisPage): Promise<{ page: AxisPage; photos: TakenPhoto[]; missing: string[] }> {
  const taken = new Map<string, TakenPhoto>()
  const missing = new Set<string>()
  for (const ref of pagePhotos(page)) {
    if (!('file' in ref) || !ref.file || taken.has(ref.file)) continue
    const carried = Object.hasOwn(photos, ref.file) ? readPhoto(photos[ref.file]) : undefined
    try {
      if (!carried) throw new Error('not carried')
      const file = toFile(carried, ref.file)
      const image = await renderPool().decode(file)
      registerToolImageInfo(toolImageInfo(image))
      holdUpload(image.key, file)
      taken.set(ref.file, { key: image.key, file })
    } catch {
      if (!('upload' in ref)) missing.add(ref.file)
    }
  }
  const named = (ref: ImageRef): ImageRef => {
    const photo = 'file' in ref && ref.file ? taken.get(ref.file) : undefined
    return photo ? { upload: photo.key, file: photo.file.name } : ref
  }
  const left = Object.entries(photos).filter(([name]) => !taken.has(name))
  return { page: { ...mapPhotos(page, named), ...(left.length ? { photos: Object.fromEntries(left) } : {}) }, photos: [...taken.values()], missing: [...missing] }
}

/** Keeps the photos taken from a file in this browser. Once their page is kept: a photo no page draws makes room for newer ones. */
export async function keepPhotos(photos: TakenPhoto[]) {
  for (const { key, file } of photos) await keepUpload(key, file.name, file)
}

/** The page as a file that opens anywhere: with the photos it draws in it. One this browser no longer has stays named only. */
export async function carryPhotos(page: AxisPage): Promise<AxisPage> {
  const photos: Record<string, string> = { ...page.photos }
  const names = new Map<string, string>()
  for (const ref of pagePhotos(page)) {
    if (!('upload' in ref) || names.has(ref.upload)) continue
    const file = await uploadFile(ref.upload).then((kept) => kept && plainPhoto(kept)).catch(() => undefined)
    if (!file) continue
    const label = ref.file ?? getToolImageInfo(ref.upload)?.label ?? 'photo'
    const name = freePhotoName(label, file.type, (candidate) => Object.hasOwn(photos, candidate))
    names.set(ref.upload, name)
    photos[name] = photoDataUrl({ type: file.type, base64: await toBase64(file) })
  }
  if (!names.size) return page
  return { ...mapPhotos(page, (ref) => ('upload' in ref && names.has(ref.upload) ? { file: names.get(ref.upload)! } : ref)), photos }
}
