import { toolRng, type SeedBlend } from '../seed'
import type { ToolCanvas } from '../types'
import type { GlyphFont, GlyphOutline } from './font'
import { flattenPath, insideDistance, sampleCoverage, type CoverageGrid } from './outline'

export type GlyphFillMode = 'uniform' | 'coverage' | 'edge'
export type GlyphTone = 'ink' | 'accent' | 'secondary'

export interface GlyphFillSettings {
  container: string
  fill: string
  /** Cells across the container's width. */
  detail: number
  /** Fill glyph size relative to its cell. Above 1 the glyphs press into each other. */
  fillScale: number
  mode: GlyphFillMode
  /** Minimum cell coverage that receives a fill glyph. */
  threshold: number
  seed: number
  /** Point between `seed` and another seed on the continuous seed axis. */
  seedBlend?: SeedBlend
}

export interface PlacedGlyph {
  char: string
  /** Cell centre in canvas px. */
  cx: number
  cy: number
  /** Glyph box size in canvas px. */
  size: number
  tone: GlyphTone
}

export interface GlyphFillResult {
  placed: PlacedGlyph[]
  fillChars: string[]
  grid?: CoverageGrid
  missingContainer: boolean
}

export const FALLBACK_FILL = '●'

/** First user-perceived character of a string (handles surrogate pairs). */
export function firstChar(value: string) {
  return Array.from(value.trim())[0] ?? ''
}

export function usableFillChars(font: GlyphFont, fill: string, container: string) {
  const chars = Array.from(fill).filter((char) => char.trim() && font.outline(char))
  if (chars.length > 0) return chars.slice(0, 8)
  if (font.outline(container)) return [container]
  return [FALLBACK_FILL]
}

function containerGrid(outline: GlyphOutline, canvas: ToolCanvas, detail: number) {
  const { bbox } = outline
  const bw = bbox.x2 - bbox.x1
  const bh = bbox.y2 - bbox.y1
  const k = Math.min(canvas.content.w / bw, canvas.content.h / bh)
  const drawW = bw * k
  const drawH = bh * k
  const left = canvas.content.x + (canvas.content.w - drawW) / 2
  const top = canvas.content.y + (canvas.content.h - drawH) / 2

  const cols = Math.max(4, Math.round(detail))
  const cell = drawW / cols
  const rows = Math.max(1, Math.ceil(drawH / cell))
  const originX = left
  const originY = top - (rows * cell - drawH) / 2

  const edges = flattenPath(
    outline.commands.map((command) => ({
      ...command,
      x: command.x === undefined ? undefined : left + (command.x - bbox.x1) * k,
      y: command.y === undefined ? undefined : top + (command.y - bbox.y1) * k,
      x1: command.x1 === undefined ? undefined : left + (command.x1 - bbox.x1) * k,
      y1: command.y1 === undefined ? undefined : top + (command.y1 - bbox.y1) * k,
      x2: command.x2 === undefined ? undefined : left + (command.x2 - bbox.x1) * k,
      y2: command.y2 === undefined ? undefined : top + (command.y2 - bbox.y1) * k,
    })),
  )
  return sampleCoverage(edges, { cols, rows, cell, originX, originY })
}

function remap(value: number, fromMin: number, fromMax: number, toMin: number, toMax: number) {
  if (fromMax <= fromMin) return toMax
  const t = Math.min(1, Math.max(0, (value - fromMin) / (fromMax - fromMin)))
  return toMin + t * (toMax - toMin)
}

export function computeGlyphFill(font: GlyphFont, canvas: ToolCanvas, settings: GlyphFillSettings): GlyphFillResult {
  const container = firstChar(settings.container)
  const outline = container ? font.outline(container) : undefined
  const fillChars = usableFillChars(font, settings.fill, container)
  if (!outline) return { placed: [], fillChars, missingContainer: true }

  const grid = containerGrid(outline, canvas, settings.detail)
  const threshold = Math.min(0.95, Math.max(0.05, settings.threshold))
  const distance = settings.mode === 'edge' ? insideDistance(grid, threshold) : undefined
  const rng = toolRng(settings.seed, settings.seedBlend)
  const placed: PlacedGlyph[] = []
  const base = grid.cell * settings.fillScale

  for (let row = 0; row < grid.rows; row += 1) {
    for (let col = 0; col < grid.cols; col += 1) {
      const index = row * grid.cols + col
      const coverage = grid.coverage[index]
      if (coverage < threshold) continue
      // Draw the pick for every filled cell so the sequence does not depend on mode.
      const char = fillChars.length === 1 ? fillChars[0] : fillChars[Math.floor(rng.next() * fillChars.length)]
      let size = base
      let tone: GlyphTone = 'ink'

      if (settings.mode === 'coverage') {
        size = base * remap(coverage, threshold, 1, 0.38, 1)
      } else if (settings.mode === 'edge' && distance) {
        const d = distance[index]
        if (d <= 1) {
          tone = 'accent'
          size = base * 1.12
        } else if (d === 2) {
          size = base * 0.82
        } else {
          size = base * 0.5
        }
      }

      placed.push({
        char,
        cx: grid.originX + (col + 0.5) * grid.cell,
        cy: grid.originY + (row + 0.5) * grid.cell,
        size,
        tone,
      })
    }
  }

  return { placed, fillChars, grid, missingContainer: false }
}
