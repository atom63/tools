import { UPLOAD_MAX_SIDE } from '../render/decodeImageFile'
import { rasterFingerprint } from '../tools/image/raster'
import { registerToolImage, type ToolImage } from '../tools/image/store'

export const UPLOAD_ACCEPT = 'image/jpeg,image/png,image/webp,image/avif,image/gif'

/**
 * Main-thread fallback of `decodeImageFile` for browsers without OffscreenCanvas.
 * Decodes a dropped or chosen file, fits it to `UPLOAD_MAX_SIDE` and registers it as a tool image.
 * The source size is kept so the input can say what preprocessing did ("4032×3024 → 1800×1350").
 */
export async function decodeUpload(file: File): Promise<ToolImage> {
  if (!file.type.startsWith('image/')) throw new Error(`Not an image file (${file.type || file.name})`)
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  const source = { width: bitmap.width, height: bitmap.height }
  const scale = Math.min(1, UPLOAD_MAX_SIDE / Math.max(bitmap.width, bitmap.height))
  const width = Math.max(1, Math.round(bitmap.width * scale))
  const height = Math.max(1, Math.round(bitmap.height * scale))
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) throw new Error('Canvas 2D is unavailable')
  context.drawImage(bitmap, 0, 0, width, height)
  bitmap.close()
  const pixels = context.getImageData(0, 0, width, height)
  let translucent = false
  for (let i = 3; i < pixels.data.length; i += 4) {
    if (pixels.data[i] < 250) {
      translucent = true
      break
    }
  }
  const raster = { width, height, data: pixels.data }
  const key = `upload:${rasterFingerprint(raster)}`
  // Keep transparency for cut-outs; JPEG keeps ordinary photos small inside the SVG.
  const href = translucent ? canvas.toDataURL('image/png') : canvas.toDataURL('image/jpeg', 0.9)
  return registerToolImage({ key, label: file.name, href, width, height, pixels: raster, source })
}

/** The first image file in a drop, if any. */
export function droppedImage(transfer: DataTransfer | null) {
  return Array.from(transfer?.files ?? []).find((file) => file.type.startsWith('image/'))
}

/** True while something that may be a file is dragged over (types are all the browser reveals then). */
export function draggingFiles(transfer: DataTransfer | null) {
  return Array.from(transfer?.types ?? []).includes('Files')
}
