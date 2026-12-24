import { toolRng, type SeedBlend } from '../seed'
import type { ResolvedSubject } from '../mask'
import { insideDistance, type CoverageGrid } from '../glyph-fill/outline'
import type { Placement, Rect } from '../image-stretch/engine'

export type PhotoGlyphMode = 'uniform' | 'coverage' | 'edge' | 'tone'
export type PhotoGlyphRegion = 'subject' | 'ground'
export type PhotoGlyphTone = 'ink' | 'accent' | 'secondary'

export interface PhotoGlyphSettings {
  /** Fill text. One character repeats; a longer string is read in order, like a sentence. */
  chars: string[]
  /** Cells across the subject's width. */
  detail: number
  /** Glyph size relative to its cell. */
  fillScale: number
  mode: PhotoGlyphMode
  /** Fill the subject, or the ground around it (the subject stays as a negative shape). */
  region: PhotoGlyphRegion
  seed: number
  /** Point between `seed` and another seed on the continuous seed axis. */
  seedBlend?: SeedBlend
}

export interface PhotoGlyph {
  char: string
  cx: number
  cy: number
  size: number
  tone: PhotoGlyphTone
  /** Average photo colour under the cell (subject pixels only), as #rrggbb. */
  photo: string
}

const THRESHOLD = 0.5

function hex(r: number, g: number, b: number) {
  return `#${[r, g, b].map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('')}`
}

function remap(value: number, fromMin: number, fromMax: number, toMin: number, toMax: number) {
  if (fromMax <= fromMin) return toMax
  const t = Math.min(1, Math.max(0, (value - fromMin) / (fromMax - fromMin)))
  return toMin + t * (toMax - toMin)
}

/**
 * Builds a square-cell grid over the subject (or the whole content box for the ground)
 * and samples, per cell, the mask coverage plus the alpha-weighted photo colour.
 */
export function photoGrid(subject: ResolvedSubject, placement: Placement, content: Rect, settings: Pick<PhotoGlyphSettings, 'detail' | 'region'>) {
  const { mask, image } = subject
  const k = subject.scale
  const bbox = mask.bbox
  const subjectRect = {
    x: placement.x + bbox.x * k * placement.s,
    y: placement.y + bbox.y * k * placement.s,
    w: bbox.w * k * placement.s,
    h: bbox.h * k * placement.s,
  }
  const area = settings.region === 'ground' ? content : subjectRect
  const cols = Math.max(4, Math.round(settings.detail * (area.w / subjectRect.w)))
  const cell = area.w / cols
  const rows = Math.max(1, Math.ceil(area.h / cell))
  const originX = area.x
  const originY = area.y - (rows * cell - area.h) / 2

  const pixels = image.analysis
  const toMask = (x: number, y: number) => [(x - placement.x) / placement.s / k, (y - placement.y) / placement.s / k] as const
  const coverage = new Float32Array(cols * rows)
  const colour = new Array<[number, number, number] | undefined>(cols * rows)
  const luma = new Float32Array(cols * rows)

  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      const index = row * cols + col
      const [mx0, my0] = toMask(originX + col * cell, originY + row * cell)
      const [mx1, my1] = toMask(originX + (col + 1) * cell, originY + (row + 1) * cell)
      const inside = subject.coverage(mx0, my0, mx1, my1)
      coverage[index] = settings.region === 'ground' ? 1 - inside : inside
      if (inside <= 0) continue
      // Alpha-weighted mean colour of the subject pixels under the cell.
      const ax = Math.max(0, Math.floor(mx0))
      const ay = Math.max(0, Math.floor(my0))
      const bx = Math.min(mask.width, Math.max(ax + 1, Math.ceil(mx1)))
      const by = Math.min(mask.height, Math.max(ay + 1, Math.ceil(my1)))
      let r = 0
      let g = 0
      let b = 0
      let w = 0
      for (let y = ay; y < by; y += 1) {
        for (let x = ax; x < bx; x += 1) {
          const a = mask.alpha[y * mask.width + x]
          if (a <= 0) continue
          const i = (y * pixels.width + x) * 4
          r += pixels.data[i] * a
          g += pixels.data[i + 1] * a
          b += pixels.data[i + 2] * a
          w += a
        }
      }
      if (w > 0) {
        colour[index] = [r / w, g / w, b / w]
        luma[index] = (0.2126 * r + 0.7152 * g + 0.0722 * b) / w / 255
      }
    }
  }

  const grid: CoverageGrid = { cols, rows, cell, originX, originY, coverage }
  return { grid, colour, luma }
}

/** Cells (8-connected steps) from each ground cell to the nearest subject cell. */
function distanceFromSubject(grid: CoverageGrid) {
  const { cols, rows, coverage } = grid
  const distance = new Uint16Array(cols * rows).fill(0xffff)
  const queue: number[] = []
  for (let i = 0; i < coverage.length; i += 1) {
    if (coverage[i] < THRESHOLD) {
      distance[i] = 0
      queue.push(i)
    }
  }
  for (let head = 0; head < queue.length; head += 1) {
    const i = queue[head]
    const x = i % cols
    const y = Math.floor(i / cols)
    for (let dy = -1; dy <= 1; dy += 1) {
      for (let dx = -1; dx <= 1; dx += 1) {
        const nx = x + dx
        const ny = y + dy
        if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue
        const n = ny * cols + nx
        if (distance[n] === 0xffff) {
          distance[n] = distance[i] + 1
          queue.push(n)
        }
      }
    }
  }
  return distance
}

export function computePhotoGlyph(subject: ResolvedSubject, placement: Placement, content: Rect, settings: PhotoGlyphSettings) {
  const { grid, colour, luma } = photoGrid(subject, placement, content, settings)
  const distance = settings.mode === 'edge' ? insideDistance(grid, THRESHOLD) : undefined
  // On the ground, coverage mode grows the glyphs with distance from the subject: a halo of small glyphs hugs the silhouette.
  const halo = settings.region === 'ground' && settings.mode === 'coverage' ? distanceFromSubject(grid) : undefined
  const chars = settings.chars
  const rng = toolRng(settings.seed, settings.seedBlend, (s) => s * 4099 + 11)
  // Seed picks where the sentence starts, so a reshuffle moves the reading without breaking it.
  let cursor = chars.length > 1 ? Math.floor(rng.next() * chars.length) : 0

  // Tone mode: luminance range of the filled cells, so dark and light photos both use the full size range.
  let lo = 1
  let hi = 0
  if (settings.mode === 'tone') {
    for (let i = 0; i < grid.coverage.length; i += 1) {
      if (grid.coverage[i] < THRESHOLD || !colour[i]) continue
      lo = Math.min(lo, luma[i])
      hi = Math.max(hi, luma[i])
    }
  }

  const base = grid.cell * settings.fillScale
  const placed: PhotoGlyph[] = []
  for (let row = 0; row < grid.rows; row += 1) {
    for (let col = 0; col < grid.cols; col += 1) {
      const index = row * grid.cols + col
      const coverage = grid.coverage[index]
      if (coverage < THRESHOLD) continue
      const char = chars[cursor % chars.length]
      cursor += 1
      let size = base
      let tone: PhotoGlyphTone = 'ink'
      if (halo) {
        const d = halo[index]
        size = base * remap(d, 1, 2, 0.4, 1) * remap(coverage, THRESHOLD, 1, 0.6, 1)
      } else if (settings.mode === 'coverage') {
        size = base * remap(coverage, THRESHOLD, 1, 0.38, 1)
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
      } else if (settings.mode === 'tone' && colour[index]) {
        // Darker photo areas get bigger glyphs (a halftone made of characters).
        size = base * remap(hi - luma[index], 0, Math.max(0.05, hi - lo), 0.25, 1.1)
      }
      const c = colour[index]
      placed.push({
        char,
        cx: grid.originX + (col + 0.5) * grid.cell,
        cy: grid.originY + (row + 0.5) * grid.cell,
        size,
        tone,
        photo: c ? hex(c[0], c[1], c[2]) : '',
      })
    }
  }
  return { placed, grid }
}
