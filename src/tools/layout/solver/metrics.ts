import { contentBox, roleSizes, sizesFor } from './geometry'
import type { Box, Layout, LayoutProblem } from './types'

/**
 * Layout quality measures from the poster-layout literature, reported by verify:layout-solver against a
 * stored baseline (scripts/fixtures/layout-metrics.json) so a change to the engine cannot quietly make
 * layouts worse. They are not part of the score (yet): the weights come later, learned from references.
 *
 * Every measure is 0..1 with 1 best, except typeScale.
 * - overlap: 1 − the text area two text boxes share (PosterLayout "Ove").
 * - occlusion: 1 − the share of text area over the art (PosterLayout "Occ"): over fixed art's ink by its
 *   own clearance test, else over the photo box.
 * - utilisation: the share of the free content area (outside the art) the text spans as one group,
 *   by its bounding box (PosterLayout "Uti", with the art as the salient region).
 * - rectangularity: the share of the blocks' bounding box the blocks fill (GRIDS): a compact,
 *   rectangular composition scores high, scattered blocks low.
 * - typeScale: title size ÷ body size, the hierarchy's contrast (PosterCopilot's size term); 0 without a title.
 */
export interface LayoutMetrics {
  overlap: number
  occlusion: number
  utilisation: number
  rectangularity: number
  typeScale: number
}

export const METRIC_KEYS: (keyof LayoutMetrics)[] = ['overlap', 'occlusion', 'utilisation', 'rectangularity', 'typeScale']

const area = (b: Box) => Math.max(0, b.w) * Math.max(0, b.h)
function intersection(a: Box, b: Box) {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)
  return w > 0 && h > 0 ? w * h : 0
}
function bounds(boxes: Box[]): Box {
  const x = Math.min(...boxes.map((b) => b.x))
  const y = Math.min(...boxes.map((b) => b.y))
  return { x, y, w: Math.max(...boxes.map((b) => b.x + b.w)) - x, h: Math.max(...boxes.map((b) => b.y + b.h)) - y }
}

export function layoutMetrics(p: LayoutProblem, layout: Layout): LayoutMetrics {
  const text = (['head', 'body', 'meta'] as const).map((role) => layout.boxes[role]).filter((b): b is Box => !!b)
  const textArea = text.reduce((sum, b) => sum + area(b), 0)
  const photo = layout.boxes.photo

  let shared = 0
  for (let i = 0; i < text.length; i += 1) for (let j = i + 1; j < text.length; j += 1) shared += intersection(text[i], text[j])
  const overlap = textArea ? Math.max(0, 1 - shared / textArea) : 1

  let covered = 0
  for (const b of text) {
    if (p.art?.clear) covered += p.art.clear(b, 0, 0) ? 0 : area(b)
    else if (photo) covered += intersection(b, photo)
  }
  const occlusion = textArea ? Math.max(0, 1 - covered / textArea) : 1

  const c = contentBox(p)
  const free = area(c) - (photo ? intersection(photo, c) : 0)
  const utilisation = text.length && free > 0 ? Math.min(1, area(bounds(text)) / free) : 0

  const blocks = photo ? [...text, photo] : text
  const blockArea = blocks.reduce((sum, b) => sum + area(b), 0) - shared
  const rectangularity = blocks.length ? Math.min(1, blockArea / area(bounds(blocks))) : 1

  const body = sizesFor(p, layout).body ?? roleSizes(p).body
  const typeScale = p.text.title && body > 0 ? layout.titleSize / body : 0

  return { overlap, occlusion, utilisation, rectangularity, typeScale }
}
