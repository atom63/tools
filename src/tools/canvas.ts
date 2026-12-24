import type { ToolCanvas } from './types'

export function makeToolCanvas(width: number, height: number, marginRatio = 0.06): ToolCanvas {
  const margin = Math.round(Math.min(width, height) * marginRatio)
  return {
    width,
    height,
    content: { x: margin, y: margin, w: width - margin * 2, h: height - margin * 2 },
  }
}
