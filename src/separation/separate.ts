/*
 * Spot-colour separation: the pure core, shared by the studio and the CLI. No DOM.
 *
 * A picture is split into one plate per palette role (ink, accent, secondary): each pixel goes to the role
 * whose paper-to-ink line it lies nearest, with coverage = its position along that line.
 */

import { inkColour, paperColour, type SeparationSettings } from './settings'

export type PlateRole = 'ink' | 'accent' | 'secondary'
export const PLATE_ROLES: readonly PlateRole[] = ['ink', 'accent', 'secondary']
export const PLATE_ANGLES: Record<PlateRole, number> = { ink: 45, accent: 75, secondary: 15 }

/** RGBA, row-major. */
export interface Raster {
  width: number
  height: number
  data: Uint8ClampedArray
}

/** Structurally `ToolRunRequest['palette']`. */
export interface SeparationPalette {
  background: string
  ink: string
  accent: string
  secondary?: string
}

/** One byte per pixel: 0 = paper, 255 = solid ink. */
export interface Plate {
  role: PlateRole
  coverage: Uint8ClampedArray
}

/** Within this RGB distance a pixel is that colour exactly. */
const SOLID = 8
/** Lines this close to the best are tied. */
const TIE = 3
/** A tie looks this far for a solid neighbour. */
const RADIUS = 2

function channels(hex: string): [number, number, number] {
  let digits = hex.trim().replace(/^#/, '')
  if (digits.length === 3) digits = [...digits].map((d) => d + d).join('')
  if (!/^[0-9a-f]{6}([0-9a-f]{2})?$/i.test(digits)) throw new Error(`separation: colour ${hex} is not hex`)
  const n = Number.parseInt(digits.slice(0, 6), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

function distance(a: readonly number[], b: readonly number[]): number {
  const x = a[0] - b[0]
  const y = a[1] - b[1]
  const z = a[2] - b[2]
  return Math.sqrt(x * x + y * y + z * z)
}

/** Window offsets nearest first (Chebyshev), then in scan order. */
const NEIGHBOURS: [number, number][] = (() => {
  const out: [number, number][] = []
  for (let dy = -RADIUS; dy <= RADIUS; dy++) for (let dx = -RADIUS; dx <= RADIUS; dx++) if (dx || dy) out.push([dx, dy])
  return out.sort((a, b) => Math.max(Math.abs(a[0]), Math.abs(a[1])) - Math.max(Math.abs(b[0]), Math.abs(b[1])))
})()

/** The used roles' plates, in `PLATE_ROLES` order. */
export function unmix(raster: Raster, palette: SeparationPalette, over?: SeparationOptions['over']): Plate[] {
  const { width, height, data } = raster
  const bg = channels(palette.background)
  const roles: PlateRole[] = []
  const colours: [number, number, number][] = []
  for (const role of PLATE_ROLES) {
    const hex = palette[role]
    if (!hex) continue
    const c = channels(hex)
    if (distance(c, bg) <= SOLID || colours.some((o) => distance(c, o) <= SOLID)) continue
    roles.push(role)
    colours.push(c)
  }
  if (!roles.length) return []

  const n = width * height
  const count = roles.length
  // Overprinted, an ink is mixed with the paper, and where two meet they make a colour that is on both plates.
  const mixed = (a: number[], b: number[]) => a.map((v, ch) => (over === 'multiply' ? (v * b[ch]) / 255 : 255 - ((255 - v) * (255 - b[ch])) / 255))
  const onPaper = over ? colours.map((c) => mixed(c, bg)) : []
  const blends = [
    ...onPaper.map((colour, k) => ({ on: [k], colour })),
    ...onPaper.flatMap((paper, i) => colours.slice(i + 1).flatMap((c, j) => [mixed(colours[i], c), mixed(paper, c)].map((colour) => ({ on: [i, i + 1 + j], colour })))),
  ]
  // The colour each ink has at full strength, and once more as it is overprinted.
  const ends = [colours, onPaper].flatMap((set) => set.map((colour, k) => ({ k, colour }))).filter(({ colour }) => distance(colour, bg) > SOLID)
  // Paper-to-ink line per candidate: direction and squared length.
  const dirs = ends.map(({ colour: c }) => [c[0] - bg[0], c[1] - bg[1], c[2] - bg[2]])
  const lengths2 = dirs.map((d) => d[0] * d[0] + d[1] * d[1] + d[2] * d[2])
  const longest = lengths2.map((_, i) => i).sort((a, b) => lengths2[b] - lengths2[a])

  // Pixel i composited over the paper, into `p`.
  const p = [0, 0, 0]
  const composite = (i: number) => {
    const a = data[i * 4 + 3] / 255
    for (let ch = 0; ch < 3; ch++) p[ch] = data[i * 4 + ch] * a + bg[ch] * (1 - a)
  }

  // Solid pass: -2 = undecided, -1 = paper, k = solid candidate k.
  const solid = new Int8Array(n).fill(-2)
  const coverage = colours.map(() => new Uint8ClampedArray(n))
  const used = new Uint8Array(count)
  for (let i = 0; i < n; i++) {
    composite(i)
    if (distance(p, bg) <= SOLID) {
      solid[i] = -1
      continue
    }
    let best = -1
    let bestD = SOLID
    for (let k = 0; k < count; k++) {
      const d = distance(p, colours[k])
      if (d <= bestD) {
        best = k
        bestD = d
      }
    }
    if (best >= 0) {
      solid[i] = best
      coverage[best][i] = 255
      used[best] = 1
      continue
    }
    const blend = blends.reduce<(typeof blends)[number] | undefined>((near, one) => (distance(p, one.colour) <= (near ? distance(p, near.colour) : SOLID) ? one : near), undefined)
    if (blend) {
      solid[i] = blend.on[0]
      for (const k of blend.on) {
        coverage[k][i] = 255
        used[k] = 1
      }
    }
  }

  // Line pass.
  const ts = new Float64Array(ends.length)
  const ds = new Float64Array(ends.length)
  const tied: number[] = []
  for (let i = 0; i < n; i++) {
    if (solid[i] !== -2) continue
    composite(i)
    const px = p[0] - bg[0]
    const py = p[1] - bg[1]
    const pz = p[2] - bg[2]
    let best = Infinity
    for (let k = 0; k < ends.length; k++) {
      const [dx, dy, dz] = dirs[k]
      const t = Math.min(1, Math.max(0, (px * dx + py * dy + pz * dz) / lengths2[k]))
      ts[k] = t
      const ex = px - t * dx
      const ey = py - t * dy
      const ez = pz - t * dz
      ds[k] = Math.sqrt(ex * ex + ey * ey + ez * ez)
      if (ds[k] < best) best = ds[k]
    }
    tied.length = 0
    for (let k = 0; k < ends.length; k++) if (ds[k] <= best + TIE) tied.push(k)
    let winner = tied[0]
    if (tied.length > 1) {
      winner = -1
      const x = i % width
      const y = (i - x) / width
      for (const [ox, oy] of NEIGHBOURS) {
        const nx = x + ox
        const ny = y + oy
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue
        const s = solid[ny * width + nx]
        const near = s < 0 ? undefined : tied.find((k) => ends[k].k === s)
        if (near !== undefined) {
          winner = near
          break
        }
      }
      if (winner < 0) winner = longest.find((k) => tied.includes(k))!
    }
    const c = Math.round(255 * ts[winner])
    const { k } = ends[winner]
    coverage[k][i] = c
    if (c >= 128) used[k] = 1
  }

  const plates: Plate[] = []
  for (let k = 0; k < count; k++) {
    if (used[k]) plates.push({ role: roles[k], coverage: coverage[k] })
  }
  return plates
}

/** An integer hash of four integers to [0, 1). */
export function hash01(x: number, y: number, k: number, seed: number): number {
  let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul(k | 0, 0x9e3779b1) ^ Math.imul(seed | 0, 0x85ebca77)
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d)
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39)
  h ^= h >>> 15
  return (h >>> 0) / 4294967296
}

/** Area of a dot of radius r (cell units) inside its unit cell. */
function spotArea(r: number): number {
  if (r <= 0.5) return Math.PI * r * r
  if (r < Math.SQRT1_2) return Math.PI * r * r - 4 * (r * r * Math.acos(0.5 / r) - 0.5 * Math.sqrt(r * r - 0.25))
  return 1
}

/** AM dots at `angle` degrees on a `cell`-px screen: every value 0 or 255, mean tone = coverage. */
export function halftone(coverage: Uint8ClampedArray, width: number, height: number, angle: number, cell: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(coverage.length)
  const rad = (angle * Math.PI) / 180
  const cos = Math.cos(rad) / cell
  const sin = Math.sin(rad) / cell
  for (let y = 0; y < height; y++) {
    const cy = y + 0.5
    for (let x = 0; x < width; x++) {
      const i = y * width + x
      const c = coverage[i]
      if (c === 0) continue
      if (c >= 255) {
        out[i] = 255
        continue
      }
      const cx = x + 0.5
      const u = cx * cos + cy * sin
      const v = -cx * sin + cy * cos
      const fu = u - Math.floor(u) - 0.5
      const fv = v - Math.floor(v) - 0.5
      if (spotArea(Math.sqrt(fu * fu + fv * fv)) < c / 255) out[i] = 255
    }
  }
  return out
}

/**
 * Per-plate offsets: the ink plate is the key, each other plate `misregistration` px away at an angle seeded by
 * its role, so a plate keeps its offset whichever other plates a frame uses.
 */
export function plateOffsets(roles: PlateRole[], misregistration: number, seed: number): [number, number][] {
  return roles.map((role) => {
    if (role === 'ink') return [0, 0]
    const a = 2 * Math.PI * hash01(0, 0, PLATE_ROLES.indexOf(role), seed)
    return [Math.round(Math.cos(a) * misregistration) + 0, Math.round(Math.sin(a) * misregistration) + 0]
  })
}

/** Below half a level, so a black paper still reads 0. */
const PAPER_FLOOR = 1 / 1024

/** The plates printed in `inks` on `paper` (multiplicative overprint), with misregistration and seeded grain. */
export function overprint(
  plates: Plate[],
  width: number,
  height: number,
  inks: string[],
  paper: string,
  options: { offsets?: [number, number][]; grain?: number; seed?: number } = {},
): Raster {
  const { offsets = [], grain = 0, seed = 0 } = options
  const paperRgb = channels(paper).map((v) => Math.max(v / 255, PAPER_FLOOR))
  // Each plate filters the light by 1 − c·(1 − I/P): the ink itself at full coverage, a linear tint below it.
  const ratios = inks.map((hex) => channels(hex).map((v, ch) => 1 - v / 255 / paperRgb[ch]))
  const data = new Uint8ClampedArray(width * height * 4)
  const count = plates.length
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let l0 = paperRgb[0]
      let l1 = paperRgb[1]
      let l2 = paperRgb[2]
      for (let k = 0; k < count; k++) {
        const [dx, dy] = offsets[k] ?? [0, 0]
        const sx = x - dx
        const sy = y - dy
        if (sx < 0 || sy < 0 || sx >= width || sy >= height) continue
        let c = plates[k].coverage[sy * width + sx] / 255
        if (c === 0) continue
        if (grain) c *= 1 - grain * hash01(x, y, k, seed)
        const rk = ratios[k]
        l0 *= 1 - c * rk[0]
        l1 *= 1 - c * rk[1]
        l2 *= 1 - c * rk[2]
      }
      const o = (y * width + x) * 4
      data[o] = Math.round(255 * l0)
      data[o + 1] = Math.round(255 * l1)
      data[o + 2] = Math.round(255 * l2)
      data[o + 3] = 255
    }
  }
  return { width, height, data }
}

/** A plate as black-on-white: grey = 255 − coverage. */
export function plateRaster(plate: Plate, width: number, height: number): Raster {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let i = 0; i < width * height; i++) {
    const g = 255 - plate.coverage[i]
    data[i * 4] = g
    data[i * 4 + 1] = g
    data[i * 4 + 2] = g
    data[i * 4 + 3] = 255
  }
  return { width, height, data }
}

export interface SeparationOptions {
  palette: SeparationPalette
  settings: SeparationSettings
  seed: number
  /** Raster px per canvas px; multiplies misregistration and cell. */
  scale: number
  /** Set when the picture has overprinted ink: how two inks mix in it. */
  over?: 'multiply' | 'screen'
}

/** Plates (clean, halftoned when on) and their overprint preview. */
export function separate(raster: Raster, options: SeparationOptions): { plates: { role: PlateRole; raster: Raster }[]; preview: Raster } {
  const { palette, settings, seed, scale, over } = options
  const { width, height } = raster
  const plates = unmix(raster, palette, over).map((plate) =>
    settings.halftone
      ? { role: plate.role, coverage: halftone(plate.coverage, width, height, PLATE_ANGLES[plate.role], settings.halftone.cell * scale) }
      : plate,
  )
  const roles = plates.map((p) => p.role)
  const preview = overprint(
    plates,
    width,
    height,
    roles.map((role) => inkColour(settings.inks[role], role, palette)),
    paperColour(settings.paper, palette),
    { offsets: plateOffsets(roles, settings.misregistration * scale, seed), grain: settings.grain, seed },
  )
  return { plates: plates.map((p) => ({ role: p.role, raster: plateRaster(p, width, height) })), preview }
}
