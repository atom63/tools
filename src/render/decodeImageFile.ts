import { rasterFingerprint } from '../tools/image/raster'
import type { ImageTransfer } from './executor'

/** Long side kept for uploads: enough for a 2x export of a 1600 px canvas, small enough to embed. */
export const UPLOAD_MAX_SIDE = 1800

function blobToDataUrl(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error ?? new Error('Unable to read the encoded image'))
    reader.readAsDataURL(blob)
  })
}

/** True where a file can be decoded without the DOM: in a worker, or on the main thread off the page. */
export function offscreenDecodeSupported() {
  return typeof OffscreenCanvas !== 'undefined' && typeof createImageBitmap !== 'undefined'
}

/**
 * Decodes a dropped or chosen file, fits it to `UPLOAD_MAX_SIDE` and returns its pixels and an
 * embeddable data URL. Uses OffscreenCanvas, so it runs inside the render worker.
 * The source size is kept so the input can say what preprocessing did ("4032×3024 → 1800×1350").
 */
export async function decodeImageFile(file: Blob, label: string): Promise<ImageTransfer> {
  if (!file.type.startsWith('image/')) throw new Error(`Not an image file (${file.type || label})`)
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  const source = { width: bitmap.width, height: bitmap.height }
  const scale = Math.min(1, UPLOAD_MAX_SIDE / Math.max(bitmap.width, bitmap.height))
  const width = Math.max(1, Math.round(bitmap.width * scale))
  const height = Math.max(1, Math.round(bitmap.height * scale))
  const canvas = new OffscreenCanvas(width, height)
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
  // Keep transparency for cut-outs; JPEG keeps ordinary photos small inside the SVG.
  const encoded = await canvas.convertToBlob(translucent ? { type: 'image/png' } : { type: 'image/jpeg', quality: 0.9 })
  return { key: `upload:${rasterFingerprint(raster)}`, label, href: await blobToDataUrl(encoded), width, height, pixels: raster, source }
}
