import { cropPixels, frameToRect, type CropFrame } from './crop'
import { ANALYSIS_MAX_SIDE, type ToolImageInfo } from './store'

function fitted(width: number, height: number, maxSide: number) {
  const scale = Math.min(1, maxSide / Math.max(width, height))
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) }
}

/**
 * One line on what preprocessing did to the photo, so the numbers behind the picture are visible:
 * "chair.jpg · 4032×3024 → 1800×1350 · crop 4:5 1080×1350 · mask 512×640". `words` are the
 * crop and mask words in the UI language.
 */
export function preprocessLine(image: ToolImageInfo, frame: CropFrame, words = { crop: 'crop', mask: 'mask' }) {
  const parts = [`${image.source.width}×${image.source.height}`]
  if (image.source.width !== image.width || image.source.height !== image.height) parts[0] += ` → ${image.width}×${image.height}`
  let size = { width: image.width, height: image.height }
  const rect = frameToRect(frame, image.width, image.height)
  if (rect) {
    const box = cropPixels(rect, image.width, image.height)
    size = { width: box.w, height: box.h }
    parts.push(`${words.crop} ${frame.aspect === 'free' ? '' : `${frame.aspect} `}${box.w}×${box.h}`)
  }
  const mask = fitted(size.width, size.height, ANALYSIS_MAX_SIDE)
  parts.push(`${words.mask} ${mask.width}×${mask.height}`)
  return parts.join(' · ')
}

