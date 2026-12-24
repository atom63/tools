import type { GlyphFont } from '../glyph-fill/font'
import { flattenPath, sampleCoverage } from '../glyph-fill/outline'

/**
 * The pattern library: tiles whose ink coverage is set by the region's tone, so a region's
 * pattern reads at its lightness. A family decides the look (lines, dots, grid ...); the
 * coverage sets the line width, dot radius or glyph size. Every tile is an SVG `<pattern>`
 * in user space, so exports stay vector and crisp at any size.
 */
export type PatternFamily = 'lines' | 'dots' | 'squares' | 'grid' | 'tri' | 'check' | 'glyph' | 'solid' | 'blank'

export const GEOMETRIC_FAMILIES: PatternFamily[] = ['lines', 'lines', 'lines', 'dots', 'grid', 'squares', 'tri', 'check']

export interface PatternSpec {
  family: PatternFamily
  /** Ink share of the tile, 0..1. */
  coverage: number
  /** Tile edge in canvas px. */
  pitch: number
  /** Degrees. Lines use 0 / 90 / 45 / -45; glyphs stay upright. */
  angle: number
  ink: string
  paper: string
  /** Whole tiles the pattern travels over one flow cycle (signed), so flow 0 → 1 loops seamlessly. */
  speed: number
  glyph?: string
}

function fmt(value: number, digits = 2) {
  return Number(value.toFixed(digits)).toString()
}

const glyphCoverageCache = new Map<string, number>()

/**
 * Share of a square tile a glyph fills when its larger side spans the tile. Measured once per
 * character on a 32 × 32 grid.
 */
function glyphFullCoverage(font: GlyphFont, char: string) {
  const outline = font.outline(char)
  if (!outline) return 0.4
  const key = `${font.unitsPerEm}|${char}|${outline.d.length}`
  const cached = glyphCoverageCache.get(key)
  if (cached !== undefined) return cached
  const { bbox } = outline
  const size = Math.max(bbox.x2 - bbox.x1, bbox.y2 - bbox.y1)
  const cells = 32
  const cell = size / cells
  const ox = (bbox.x1 + bbox.x2) / 2 - size / 2
  const oy = (bbox.y1 + bbox.y2) / 2 - size / 2
  const grid = sampleCoverage(flattenPath(outline.commands), { cols: cells, rows: cells, cell, originX: ox, originY: oy }, 2)
  let sum = 0
  for (const v of grid.coverage) sum += v
  const value = Math.max(0.05, sum / (cells * cells))
  glyphCoverageCache.set(key, value)
  return value
}

/** Glyph outline centred in the tile at `fill` of its edge (larger side), as a path with a transform. */
function glyphInTile(font: GlyphFont, char: string, pitch: number, fill: number, colour: string) {
  const outline = font.outline(char)
  if (!outline) return ''
  const { bbox } = outline
  const size = Math.max(bbox.x2 - bbox.x1, bbox.y2 - bbox.y1)
  const k = (pitch * fill) / size
  const tx = pitch / 2 - ((bbox.x1 + bbox.x2) / 2) * k
  const ty = pitch / 2 - ((bbox.y1 + bbox.y2) / 2) * k
  return `<path transform="matrix(${fmt(k, 5)} 0 0 ${fmt(k, 5)} ${fmt(tx)} ${fmt(ty)})" d="${outline.d}" fill="${colour}" />`
}

/**
 * How a glyph tile looks at the spec's coverage: up to 0.81 of the glyph's full reach it is ink
 * on paper; past that the tile turns to ink and the glyph is cut out of it. `fill` is the
 * glyph's larger side as a share of the pitch.
 */
export function glyphLook(spec: PatternSpec, font: GlyphFont) {
  const P = spec.pitch
  const lo = Math.min(0.5, MIN_STROKE / P)
  const c = Math.min(1 - lo, Math.max(lo, spec.coverage))
  const full = glyphFullCoverage(font, spec.glyph ?? '')
  const reach = full * 0.81
  if (c <= reach) return { ground: spec.paper, colour: spec.ink, fill: Math.max(0.28, Math.sqrt(c / full)) }
  return { ground: spec.ink, colour: spec.paper, fill: Math.min(0.9, Math.max(0.3, Math.sqrt((1 - c) / full))) }
}

/** Line width or gap never thinner than this many canvas px, so fine tiles survive export at 1x. */
const MIN_STROKE = 1.4

/** Tile content for a spec, in tile coordinates (0..pitch). */
function tileBody(spec: PatternSpec, font: GlyphFont | undefined) {
  const P = spec.pitch
  const lo = Math.min(0.5, MIN_STROKE / P)
  const c = Math.min(1 - lo, Math.max(lo, spec.coverage))
  const { ink, paper } = spec
  const rect = (x: number, y: number, w: number, h: number, fill = ink) => `<rect x="${fmt(x)}" y="${fmt(y)}" width="${fmt(w)}" height="${fmt(h)}" fill="${fill}" />`
  const ground = rect(0, 0, P, P, paper)
  switch (spec.family) {
    case 'solid':
      return rect(0, 0, P, P, ink)
    case 'blank':
      return ground
    case 'lines': {
      const w = P * c
      return ground + rect(0, (P - w) / 2, P, w)
    }
    case 'grid': {
      const w = P * (1 - Math.sqrt(1 - c))
      return ground + rect(0, (P - w) / 2, P, w) + rect((P - w) / 2, 0, w, P)
    }
    case 'squares': {
      const s = P * Math.sqrt(c)
      return ground + rect((P - s) / 2, (P - s) / 2, s, s)
    }
    case 'check': {
      // Two squares on the diagonal of four; the coverage moves their size around one half.
      const s = (P / 2) * Math.sqrt(c * 2)
      return ground + rect(P / 4 - s / 2, P / 4 - s / 2, s, s) + rect((3 * P) / 4 - s / 2, (3 * P) / 4 - s / 2, s, s)
    }
    case 'dots': {
      // Staggered: a dot at the centre and a quarter at each corner, two per tile.
      if (c <= 0.7) {
        const r = P * Math.sqrt(c / (2 * Math.PI))
        const dot = (x: number, y: number) => `<circle cx="${fmt(x)}" cy="${fmt(y)}" r="${fmt(r)}" fill="${ink}" />`
        return ground + dot(P / 2, P / 2) + dot(0, 0) + dot(P, 0) + dot(0, P) + dot(P, P)
      }
      const r = P * Math.sqrt((1 - c) / (2 * Math.PI))
      const hole = (x: number, y: number) => `<circle cx="${fmt(x)}" cy="${fmt(y)}" r="${fmt(r)}" fill="${paper}" />`
      return rect(0, 0, P, P, ink) + hole(P / 2, P / 2) + hole(0, 0) + hole(P, 0) + hole(0, P) + hole(P, P)
    }
    case 'tri': {
      if (c <= 0.5) {
        const l = P * Math.sqrt(2 * c)
        return ground + `<path d="M0 ${fmt(P)}V${fmt(P - l)}L${fmt(l)} ${fmt(P)}Z" fill="${ink}" />`
      }
      const l = P * Math.sqrt(2 * (1 - c))
      return rect(0, 0, P, P, ink) + `<path d="M${fmt(P)} 0H${fmt(P - l)}L${fmt(P)} ${fmt(l)}Z" fill="${paper}" />`
    }
    case 'glyph': {
      const look = font && spec.glyph ? glyphLook(spec, font) : undefined
      if (!look || !font || !spec.glyph) return ground + rect(0, (P - P * c) / 2, P, P * c)
      return rect(0, 0, P, P, look.ground) + glyphInTile(font, spec.glyph, P, look.fill, look.colour)
    }
  }
}

/**
 * The `<pattern>` element for a spec. `flow` (0..1) slides the tiles by `speed` whole tiles,
 * across the lines for line families, so the flow track loops without a seam.
 */
export function patternElement(id: string, spec: PatternSpec, flow: number, font: GlyphFont | undefined) {
  const P = spec.pitch
  const shift = flow * spec.speed * P
  // Lines slide across themselves; everything else drifts along the tile's own x axis.
  const translate = spec.family === 'lines' ? `translate(0 ${fmt(shift)})` : `translate(${fmt(shift)} 0)`
  const rotate = spec.angle ? `rotate(${fmt(spec.angle)}) ` : ''
  return `<pattern id="${id}" patternUnits="userSpaceOnUse" width="${fmt(P)}" height="${fmt(P)}" patternTransform="${rotate}${translate}">${tileBody(spec, font)}</pattern>`
}
