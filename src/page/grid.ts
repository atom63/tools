import { RATIO_SIZES, type RatioId } from '../tools/ratios'
import type { Frame, PageGridSettings } from './types'

/** A box on the page, canvas px. */
export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

/** The type area's columns and rows: what every frame of the page is measured in. */
export interface PageGrid extends Required<PageGridSettings> {
  /** The page inside its margins. */
  area: Rect
  /** One column's width and one row's height. */
  cell: { w: number; h: number }
}

export const GRID_DEFAULTS = { columns: 12, margin: 96, gutter: 32, bleed: 0 } as const
export const GRID_RANGES = { columns: [1, 24], rows: [1, 48], margin: [0, 400], gutter: [0, 200], bleed: [0, 60] } as const

/** The grid of a page. Rows left open are as many as make a row about as tall as a column is wide. Undefined when the gutters leave no room. */
export function pageGrid(ratio: RatioId, settings: PageGridSettings = {}): PageGrid | undefined {
  const { width, height } = RATIO_SIZES[ratio]
  const { columns, margin, gutter, bleed } = { ...GRID_DEFAULTS, ...settings }
  const area = { x: margin, y: margin, w: width - 2 * margin, h: height - 2 * margin }
  const w = (area.w - (columns - 1) * gutter) / columns
  if (w < 1) return undefined
  const rows = settings.rows ?? Math.min(GRID_RANGES.rows[1], Math.max(1, Math.round((area.h + gutter) / (w + gutter))))
  const h = (area.h - (rows - 1) * gutter) / rows
  return h < 1 ? undefined : { columns, rows, margin, gutter, bleed, area, cell: { w, h } }
}

/** Where a frame lies on the page. */
export function frameRect(grid: PageGrid, frame: Frame): Rect {
  if (!('columns' in frame)) return { ...frame }
  const { area, cell, gutter } = grid
  const span = ([from, to]: readonly [number, number], start: number, size: number) => [start + (from - 1) * (size + gutter), (to - from + 1) * (size + gutter) - gutter]
  const [x, w] = span(frame.columns, area.x, cell.w)
  const [y, h] = span(frame.rows, area.y, cell.h)
  return { x, y, w, h }
}
