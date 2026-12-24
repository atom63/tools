import type { GlyphFont } from '../glyph-fill/font'
import { glyphLook, type PatternSpec } from './patterns'
import type { Region, RegionGrid } from './regions'

/**
 * Glyph tiles placed one by one instead of through an SVG `<pattern>`: a pattern clipped by a
 * region outline cuts characters in half at the edge, while here every glyph sits whole inside
 * its region. Glyphs near the edge shrink to the size that still fits (read from a distance
 * field of the region), and ones that would be too small to read are left out. The lattice is
 * the same as the pattern's (and slides with the flow track the same way), so the legend swatch
 * and the picture agree, and a flow loop moves glyphs smoothly toward an edge as they shrink.
 */

const distanceCache = new WeakMap<Region, Float32Array>()

/**
 * Chamfer distance (cells, 1 / √2 steps) from each cell centre to the nearest cell outside the
 * region; cells past the grid's border count as outside.
 */
function distanceField(region: Region, grid: RegionGrid) {
  const cached = distanceCache.get(region)
  if (cached) return cached
  const { cols, rows } = grid
  const d = new Float32Array(cols * rows)
  const big = cols + rows
  const D = Math.SQRT2
  for (let i = 0; i < d.length; i += 1) d[i] = region.traced[i] ? big : 0
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= cols || y >= rows ? 0 : d[y * cols + x])
  for (let y = 0; y < rows; y += 1) {
    for (let x = 0; x < cols; x += 1) {
      const i = y * cols + x
      if (d[i] === 0) continue
      d[i] = Math.min(d[i], at(x - 1, y) + 1, at(x, y - 1) + 1, at(x - 1, y - 1) + D, at(x + 1, y - 1) + D)
    }
  }
  for (let y = rows - 1; y >= 0; y -= 1) {
    for (let x = cols - 1; x >= 0; x -= 1) {
      const i = y * cols + x
      if (d[i] === 0) continue
      d[i] = Math.min(d[i], at(x + 1, y) + 1, at(x, y + 1) + 1, at(x + 1, y + 1) + D, at(x - 1, y + 1) + D)
    }
  }
  distanceCache.set(region, d)
  return d
}

function fmt(value: number, digits = 2) {
  return Number(value.toFixed(digits)).toString()
}

/** Smallest glyph kept, as a share of its full size; smaller ones are left out. */
const MIN_SCALE = 0.45
/** Clearance from the traced outline, in cells (the outline is smoothed, so it wanders a little). */
const CLEARANCE = 0.35

/** Smallest pitch (canvas px) a glyph tile shrinks to for a thin region. */
const MIN_PITCH = 16

/**
 * Pitch for a glyph region so whole glyphs fit across it: a stem or rim thinner than one glyph
 * would otherwise lose every glyph and read as a flat fill. The thickness is twice the 95th
 * percentile of the region's edge distance, so a big region with a thin tail keeps its pitch.
 */
export function fitGlyphPitch(region: Region, grid: RegionGrid, spec: PatternSpec, font: GlyphFont) {
  if (!spec.glyph || !font.outline(spec.glyph)) return spec.pitch
  const field = distanceField(region, grid)
  const values: number[] = []
  for (const v of field) if (v > 0) values.push(v)
  if (values.length === 0) return spec.pitch
  values.sort((a, b) => a - b)
  const d95 = values[Math.floor(values.length * 0.95)]
  const thickness = 2 * Math.max(0, d95 - 0.5 - CLEARANCE) * grid.cell
  const { fill } = glyphLook(spec, font)
  const fit = (thickness * 0.85) / fill
  return fit >= spec.pitch ? spec.pitch : Math.max(Math.min(spec.pitch, MIN_PITCH), fit)
}

export interface WholeGlyphs {
  /** The region's fill under the glyphs (paper, or ink for cut-out glyphs). */
  ground: string
  /** `<use>` elements of the glyph, in a group of its colour. */
  body: string
  count: number
}

/**
 * Whole glyphs for one glyph-family region. `href` is the id of the glyph's outline path in
 * the SVG's defs (in font units).
 */
export function wholeGlyphs(region: Region, grid: RegionGrid, spec: PatternSpec, flow: number, font: GlyphFont, href: string): WholeGlyphs | undefined {
  const outline = spec.glyph ? font.outline(spec.glyph) : undefined
  if (!outline || !spec.glyph) return undefined
  const look = glyphLook(spec, font)
  const field = distanceField(region, grid)
  const { cols, rows, cell, originX, originY } = grid
  // Edge distance in px at a canvas point: bilinear over cell centres, minus half a cell (centre → edge).
  const edge = (x: number, y: number) => {
    const gx = (x - originX) / cell - 0.5
    const gy = (y - originY) / cell - 0.5
    if (gx < -0.5 || gy < -0.5 || gx > cols - 0.5 || gy > rows - 0.5) return -1
    const x0 = Math.max(0, Math.min(cols - 1, Math.floor(gx)))
    const y0 = Math.max(0, Math.min(rows - 1, Math.floor(gy)))
    const x1 = Math.min(cols - 1, x0 + 1)
    const y1 = Math.min(rows - 1, y0 + 1)
    const tx = Math.max(0, Math.min(1, gx - x0))
    const ty = Math.max(0, Math.min(1, gy - y0))
    const v =
      (field[y0 * cols + x0] * (1 - tx) + field[y0 * cols + x1] * tx) * (1 - ty) +
      (field[y1 * cols + x0] * (1 - tx) + field[y1 * cols + x1] * tx) * ty
    return (v - 0.5 - CLEARANCE) * cell
  }

  const { bbox } = outline
  const size = Math.max(bbox.x2 - bbox.x1, bbox.y2 - bbox.y1)
  const P = spec.pitch
  const full = (P * look.fill) / size
  const hw = ((bbox.x2 - bbox.x1) / 2) * full
  const hh = ((bbox.y2 - bbox.y1) / 2) * full
  // Points of the glyph box at scale s: every one must be at least on the edge.
  const fits = (cx: number, cy: number, s: number) => {
    for (const [ux, uy] of BOX) if (edge(cx + ux * hw * s, cy + uy * hh * s) < 0) return false
    return true
  }

  // Region bounds in cells → lattice range.
  let minX = cols
  let maxX = -1
  let minY = rows
  let maxY = -1
  for (let y = 0; y < rows; y += 1) {
    for (let x = 0; x < cols; x += 1) {
      if (!region.traced[y * cols + x]) continue
      if (x < minX) minX = x
      if (x > maxX) maxX = x
      if (y < minY) minY = y
      if (y > maxY) maxY = y
    }
  }
  if (maxX < 0) return { ground: look.ground, body: '', count: 0 }
  const shift = flow * spec.speed * P
  const left = originX + minX * cell
  const right = originX + (maxX + 1) * cell
  const top = originY + minY * cell
  const bottom = originY + (maxY + 1) * cell
  const m0 = Math.floor((left - shift - P / 2) / P)
  const m1 = Math.ceil((right - shift - P / 2) / P)
  const n0 = Math.floor((top - P / 2) / P)
  const n1 = Math.ceil((bottom - P / 2) / P)
  const bx = (bbox.x1 + bbox.x2) / 2
  const by = (bbox.y1 + bbox.y2) / 2
  const uses: string[] = []
  for (let n = n0; n <= n1; n += 1) {
    const cy = P / 2 + n * P
    for (let m = m0; m <= m1; m += 1) {
      const cx = P / 2 + m * P + shift
      if (edge(cx, cy) <= 0) continue
      let s = 1
      if (!fits(cx, cy, 1)) {
        // Largest scale that fits, by bisection (the fit only gets easier as the glyph shrinks).
        let lo = 0
        let hi = 1
        for (let step = 0; step < 8; step += 1) {
          const mid = (lo + hi) / 2
          if (fits(cx, cy, mid)) lo = mid
          else hi = mid
        }
        s = lo
      }
      if (s < MIN_SCALE) continue
      const k = full * s
      uses.push(`<use href="#${href}" transform="matrix(${fmt(k, 5)} 0 0 ${fmt(k, 5)} ${fmt(cx - bx * k)} ${fmt(cy - by * k)})" />`)
    }
  }
  return { ground: look.ground, body: uses.length ? `<g fill="${look.colour}">${uses.join('')}</g>` : '', count: uses.length }
}

/** Glyph box sample points (unit half-extents): centre, corners, edge midpoints and the quarter points between. */
const BOX: [number, number][] = [
  [0, 0],
  [-1, -1],
  [1, -1],
  [-1, 1],
  [1, 1],
  [0, -1],
  [0, 1],
  [-1, 0],
  [1, 0],
  [-0.5, -1],
  [0.5, -1],
  [-0.5, 1],
  [0.5, 1],
  [-1, -0.5],
  [-1, 0.5],
  [1, -0.5],
  [1, 0.5],
]
