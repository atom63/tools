import { makeToolCanvas } from './canvas'
import type { ToolCanvas, ToolDefinition } from './types'

/** The canvas ratios a procedure can draw at, in the order every list shows them. */
export const RATIO_IDS = ['4:5', '3:4', '1:1', '16:9', '9:16'] as const
export type RatioId = (typeof RATIO_IDS)[number]

/** Short side 1600; the long side is rounded to an even number so video frames divide cleanly. */
export const RATIO_SIZES: Record<RatioId, { width: number; height: number }> = {
  '4:5': { width: 1600, height: 2000 },
  '3:4': { width: 1600, height: 2134 },
  '1:1': { width: 1600, height: 1600 },
  '16:9': { width: 2844, height: 1600 },
  '9:16': { width: 1600, height: 2844 },
}

/** The ratio of a size, when it is exactly one of the table's sizes (no other keys). */
export function ratioForSize(size: unknown): RatioId | undefined {
  if (!size || typeof size !== 'object' || Array.isArray(size)) return undefined
  const keys = Object.keys(size)
  if (keys.length !== 2 || !keys.includes('width') || !keys.includes('height')) return undefined
  const { width, height } = size as { width: unknown; height: unknown }
  return RATIO_IDS.find((ratio) => RATIO_SIZES[ratio].width === width && RATIO_SIZES[ratio].height === height)
}

/** The ratio of the procedure's own size (a 1600 square when it names none). */
export function defaultRatio(tool: Pick<ToolDefinition, 'id' | 'canvas'>): RatioId {
  const width = tool.canvas?.width ?? 1600
  const height = tool.canvas?.height ?? 1600
  const ratio = ratioForSize({ width, height })
  if (!ratio) throw new Error(`${tool.id}: ${width}×${height} is not one of the canvas ratios`)
  return ratio
}

/** Every ratio the procedure offers, its default included. */
export function toolRatios(tool: Pick<ToolDefinition, 'id' | 'canvas' | 'ratios'>): RatioId[] {
  if (!tool.ratios) return [defaultRatio(tool)]
  return RATIO_IDS.filter((ratio) => tool.ratios!.includes(ratio))
}

export function toolCanvas(tool: ToolDefinition, ratio?: RatioId): ToolCanvas {
  const size = RATIO_SIZES[ratio ?? defaultRatio(tool)]
  return makeToolCanvas(size.width, size.height, tool.canvas?.marginRatio ?? 0.08)
}
