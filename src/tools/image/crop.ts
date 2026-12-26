import type { RasterImage } from './raster'
import { getToolImage, registerToolImage, type ToolImage } from './store'

/**
 * Crop as a creative input: which part of the photo a tool sees. Stored on the image input as
 * `${inputId}.crop` = "aspect|zoom|cx|cy" (empty = the whole photo), so it travels with presets
 * and lands in the export sidecar like the mask settings. The pixel rect is derived from it.
 */
export interface CropRect {
  x: number
  y: number
  w: number
  h: number
}

/** Aspect choices offered by the crop control; `free` keeps the photo's own shape. */
export const CROP_ASPECTS = [
  { id: 'free', label: '原比例 Original', ratio: 0 },
  { id: '1:1', label: '1:1', ratio: 1 },
  { id: '4:5', label: '4:5', ratio: 4 / 5 },
  { id: '3:4', label: '3:4', ratio: 3 / 4 },
  { id: '2:3', label: '2:3', ratio: 2 / 3 },
  { id: '16:9', label: '16:9', ratio: 16 / 9 },
  { id: '9:16', label: '9:16', ratio: 9 / 16 },
] as const

export type CropAspectId = (typeof CROP_ASPECTS)[number]['id']

/** The crop control's own state; the rect is derived from it. */
export interface CropFrame {
  aspect: CropAspectId
  /** 1 = the largest rect of that aspect that fits the photo; 4 = a quarter of it. */
  zoom: number
  /** Centre of the rect in fractions of the photo. */
  cx: number
  cy: number
}

export const FULL_FRAME: CropFrame = { aspect: 'free', zoom: 1, cx: 0.5, cy: 0.5 }

export function cropKey(inputId: string) {
  return `${inputId}.crop`
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
}

function round4(value: number) {
  return Math.round(value * 10_000) / 10_000
}

export function isFullFrame(frame: CropFrame) {
  return frame.aspect === 'free' && frame.zoom <= 1.0001
}

export function parseCropFrame(raw: string | undefined): CropFrame {
  if (!raw) return FULL_FRAME
  const [aspect, zoom, cx, cy] = raw.split('|')
  const known = CROP_ASPECTS.find((item) => item.id === aspect)
  const values = [Number(zoom), Number(cx), Number(cy)]
  if (!known || values.some((value) => !Number.isFinite(value))) return FULL_FRAME
  return { aspect: known.id, zoom: clamp(values[0], 1, 4), cx: clamp(values[1], 0, 1), cy: clamp(values[2], 0, 1) }
}

export function formatCropFrame(frame: CropFrame) {
  return isFullFrame(frame) ? '' : [frame.aspect, round4(frame.zoom), round4(frame.cx), round4(frame.cy)].join('|')
}

/** The rect a frame cuts from a photo of the given size, in fractions, kept inside the photo. */
export function frameToRect(frame: CropFrame, width: number, height: number): CropRect | undefined {
  if (isFullFrame(frame)) return undefined
  const ratio = CROP_ASPECTS.find((item) => item.id === frame.aspect)?.ratio || width / height
  // Largest rect of this aspect inside the photo, in pixels, then shrunk by the zoom.
  let w = width
  let h = width / ratio
  if (h > height) {
    h = height
    w = height * ratio
  }
  w /= frame.zoom
  h /= frame.zoom
  const x = clamp(frame.cx * width - w / 2, 0, width - w)
  const y = clamp(frame.cy * height - h / 2, 0, height - h)
  return { x: x / width, y: y / height, w: w / width, h: h / height }
}

/** Integer pixel box of a crop on an image of the given size. */
export function cropPixels(rect: CropRect, width: number, height: number) {
  const x = Math.round(rect.x * width)
  const y = Math.round(rect.y * height)
  const w = Math.max(1, Math.min(width - x, Math.round(rect.w * width)))
  const h = Math.max(1, Math.min(height - y, Math.round(rect.h * height)))
  return { x, y, w, h }
}

function cropRaster(image: RasterImage, box: { x: number; y: number; w: number; h: number }): RasterImage {
  const data = new Uint8ClampedArray(box.w * box.h * 4)
  for (let row = 0; row < box.h; row += 1) {
    const from = ((box.y + row) * image.width + box.x) * 4
    data.set(image.data.subarray(from, from + box.w * 4), row * box.w * 4)
  }
  return { width: box.w, height: box.h, data }
}

/**
 * The cropped photo as a data URL: a tiny SVG that shows the source through a viewBox, so the
 * crop costs no re-encode, keeps transparency and is identical in Node and every browser.
 */
function cropHref(image: ToolImage, box: { x: number; y: number; w: number; h: number }) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${box.w}" height="${box.h}" viewBox="${box.x} ${box.y} ${box.w} ${box.h}"><image href="${image.href}" width="${image.width}" height="${image.height}"/></svg>`
  return `data:image/svg+xml,${encodeURIComponent(svg)}`
}

const cropped = new Map<string, ToolImage>()
const CACHE_LIMIT = 16

/** The image an input points at, with its crop applied. Cached per image + crop. */
export function croppedToolImage(imageKey: string | undefined, crop: string | undefined): ToolImage | undefined {
  const image = getToolImage(imageKey)
  const rect = image ? frameToRect(parseCropFrame(crop), image.width, image.height) : undefined
  if (!image || !rect) return image
  const box = cropPixels(rect, image.width, image.height)
  const key = `${image.key}#crop=${box.x},${box.y},${box.w},${box.h}`
  const hit = cropped.get(key)
  if (hit) return hit
  const entry = registerToolImage(
    {
      key,
      label: image.label,
      href: cropHref(image, box),
      width: box.w,
      height: box.h,
      pixels: cropRaster(image.pixels, box),
      cutout: image.cutout && cropRaster(image.cutout, box),
      source: image.source,
    },
  )
  if (cropped.size >= CACHE_LIMIT) cropped.delete(cropped.keys().next().value as string)
  cropped.set(key, entry)
  return entry
}
