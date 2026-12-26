import { encodeJpeg } from '../image/jpeg'
import { bytesToBase64, downscale, type RasterImage } from '../image/raster'
import { cropKey, croppedToolImage } from '../image/crop'
import { ANALYSIS_MAX_SIDE, type ToolImage } from '../image/store'
import { DEFAULT_MASK_CHOKE, DEFAULT_MASK_DEFRINGE, maskChokeKey, maskDefringeKey, maskToleranceKey } from '../request'
import type { ToolInputValues } from '../types'
import { maskToPath } from './contour'
import { defringe } from './defringe'
import { createCoverage, cutoutMask, DEFAULT_MASK_OPTIONS, extractSubjectMask, type SubjectMask } from './extract'

export interface ResolvedSubject {
  image: ToolImage
  mask: SubjectMask
  /** Silhouette path in `image.href` pixel coordinates (fill-rule evenodd). */
  path: string
  /**
   * The photo to draw clipped by `path`: `image.href` with the subject's edge
   * decontaminated (defringed), same size. Pixels away from the silhouette are untouched,
   * so it also stands in for the full photo.
   */
  href: string
  coverage: ReturnType<typeof createCoverage>
  /** href pixels per mask pixel. */
  scale: number
}

/**
 * Encodes pixels as a JPEG data URL with the pure-JS encoder, so Node and every browser
 * produce identical bytes. The cut-out differs from its photo only near the edge, so the
 * encoder reuses the photo's blocks everywhere else.
 */
function encodeJpegHref(pixels: RasterImage, quality: number, base: RasterImage) {
  return `data:image/jpeg;base64,${bytesToBase64(encodeJpeg(pixels, quality, base))}`
}

const cache = new Map<string, ResolvedSubject>()
const CACHE_LIMIT = 24

function numberInput(inputs: ToolInputValues, key: string, fallback: number, max: number) {
  const raw = inputs[key]
  const value = raw === undefined || raw === '' ? fallback : Number(raw)
  return Number.isFinite(value) ? Math.max(0, Math.min(max, value)) : fallback
}

/**
 * Resolves an image input (with its crop) to its subject mask, silhouette path, cleaned-up photo and coverage lookup.
 * Masks take a few hundred ms, so results are cached per image + mask settings.
 */
export function resolveSubject(inputs: ToolInputValues, inputId: string): ResolvedSubject | undefined {
  const image = croppedToolImage(inputs[inputId], inputs[cropKey(inputId)])
  if (!image) return undefined
  const tolerance = numberInput(inputs, maskToleranceKey(inputId), 0, 100)
  const choke = numberInput(inputs, maskChokeKey(inputId), DEFAULT_MASK_CHOKE, 4)
  const strength = numberInput(inputs, maskDefringeKey(inputId), DEFAULT_MASK_DEFRINGE, 100) / 100
  const key = `${image.key}|${tolerance}|${choke}|${strength}`
  const cached = cache.get(key)
  if (cached) return cached
  // Auto (0) takes the cut-out made beforehand where there is one; a tolerance set by hand cuts the photo live. Such a
  // cut-out has no backdrop rim for the default choke to take off, so only what is asked for beyond it counts.
  const prepared = tolerance ? undefined : image.cutout
  const extra = Math.max(0, choke - DEFAULT_MASK_CHOKE)
  // Tools read the photo's colours through the mask pixel by pixel, so it always has the size of the analysis image.
  const mask = prepared ? cutoutMask(downscale(prepared, ANALYSIS_MAX_SIDE), extra) : extractSubjectMask(image.analysis, { ...DEFAULT_MASK_OPTIONS, tolerance, choke })
  const scale = image.width / mask.width
  // The silhouette and the clean-up of its edge follow the cut-out at the photo's own size.
  const edge = prepared ? cutoutMask(prepared, extra * scale) : mask
  const edgeScale = image.width / edge.width
  const cleaned = defringe(image.pixels, edge, { strength, scale: edgeScale })
  const href = cleaned === image.pixels ? image.href : encodeJpegHref(cleaned, 92, image.pixels)
  const resolved: ResolvedSubject = {
    image,
    mask,
    path: maskToPath(edge, edgeScale).d,
    href,
    coverage: createCoverage(mask),
    scale,
  }
  if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value as string)
  cache.set(key, resolved)
  return resolved
}
