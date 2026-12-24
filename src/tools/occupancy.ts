import type { ResolvedSubject } from './mask'

/**
 * Where a tool's artwork has ink, as a coarse grid over the whole canvas (0 = empty,
 * 1 = covered). Overlay layers (the Type Layout layer) read it to keep text off the
 * artwork, or to wrap lines around it. Tools fill it from what they already know
 * (glyph boxes, the placed subject mask), so no rasterising is needed.
 */
export interface Occupancy {
  cols: number
  rows: number
  /** Canvas px per cell. */
  cell: number
  data: Float32Array
  /**
   * The ink's coverage of any canvas rectangle, where the tool knows it finer than the grid (a subject mask).
   * The picture poster reads the art's silhouette from it; without it, the silhouette is the grid's cells.
   */
  fine?: (x0: number, y0: number, x1: number, y1: number) => number
}

export function createOccupancy(width: number, height: number, cell = Math.max(2, Math.round(Math.max(width, height) / 160))): Occupancy {
  const cols = Math.ceil(width / cell)
  const rows = Math.ceil(height / cell)
  return { cols, rows, cell, data: new Float32Array(cols * rows) }
}

/** Marks a canvas rectangle as covered (max-combined with what is there). */
export function stampRect(occupancy: Occupancy, x: number, y: number, w: number, h: number, value = 1) {
  const { cell, cols, rows, data } = occupancy
  const c0 = Math.max(0, Math.floor(x / cell))
  const r0 = Math.max(0, Math.floor(y / cell))
  const c1 = Math.min(cols, Math.ceil((x + w) / cell))
  const r1 = Math.min(rows, Math.ceil((y + h) / cell))
  for (let r = r0; r < r1; r += 1) {
    for (let c = c0; c < c1; c += 1) {
      const i = r * cols + c
      if (data[i] < value) data[i] = value
    }
  }
}

/** Glyph boxes (centre + size), as Glyph Fill and Photo Glyph place them. */
export function stampGlyphs(occupancy: Occupancy, glyphs: { cx: number; cy: number; size: number }[]) {
  for (const glyph of glyphs) {
    const half = glyph.size / 2
    stampRect(occupancy, glyph.cx - half, glyph.cy - half, glyph.size, glyph.size)
  }
}

/** The subject mask, placed on the canvas (`placement` maps image px to canvas px). */
export function stampSubject(occupancy: Occupancy, subject: ResolvedSubject, placement: { x: number; y: number; s: number }) {
  const { cell, cols, rows, data } = occupancy
  const k = subject.scale * placement.s
  const toMaskX = (x: number) => (x - placement.x) / k
  const toMaskY = (y: number) => (y - placement.y) / k
  occupancy.fine = (x0, y0, x1, y1) => subject.coverage(toMaskX(x0), toMaskY(y0), toMaskX(x1), toMaskY(y1))
  for (let r = 0; r < rows; r += 1) {
    const y0 = toMaskY(r * cell)
    const y1 = toMaskY((r + 1) * cell)
    if (y1 < 0 || y0 > subject.mask.height) continue
    for (let c = 0; c < cols; c += 1) {
      const x0 = toMaskX(c * cell)
      const x1 = toMaskX((c + 1) * cell)
      if (x1 < 0 || x0 > subject.mask.width) continue
      const value = subject.coverage(x0, y0, x1, y1)
      const i = r * cols + c
      if (data[i] < value) data[i] = value
    }
  }
}

/** Mean coverage over a canvas rectangle. */
export function occupancyIn(occupancy: Occupancy, x: number, y: number, w: number, h: number) {
  const { cell, cols, rows, data } = occupancy
  const c0 = Math.max(0, Math.floor(x / cell))
  const r0 = Math.max(0, Math.floor(y / cell))
  const c1 = Math.min(cols, Math.ceil((x + w) / cell))
  const r1 = Math.min(rows, Math.ceil((y + h) / cell))
  let sum = 0
  let count = 0
  for (let r = r0; r < r1; r += 1) {
    for (let c = c0; c < c1; c += 1) {
      sum += data[r * cols + c]
      count += 1
    }
  }
  return count ? sum / count : 0
}
