import { distanceTo } from '../mask/distance'
import { toolRng, type SeedBlend } from '../seed'

export { distanceTo }

/**
 * Turns a coverage grid (0..1) into a landform: the shape is a plateau whose rim sits at
 * `rim`, rising to 1 at its innermost point; outside, the ground falls away over `reach` cells.
 */
export function landform(coverage: Float32Array, cols: number, rows: number, reach: number, rim = 0.42) {
  const inside = (i: number) => coverage[i] >= 0.5
  const toOutside = distanceTo((i) => !inside(i), cols, rows)
  const toInside = distanceTo(inside, cols, rows)
  let maxIn = 1
  for (let i = 0; i < toOutside.length; i += 1) if (inside(i)) maxIn = Math.max(maxIn, toOutside[i])
  const out = new Float32Array(cols * rows)
  for (let i = 0; i < out.length; i += 1) {
    if (inside(i)) {
      // Square-root rise: contours hug the silhouette near the rim and ring the peak inside.
      out[i] = rim + (1 - rim) * Math.sqrt(Math.min(1, (toOutside[i] - 0.5) / maxIn))
    } else {
      const t = (toInside[i] - 0.5) / Math.max(1, reach)
      out[i] = rim * Math.exp(-t * t * 1.6) * (1 - 0.25 * Math.min(1, t))
    }
  }
  return out
}

/** Seeded value noise (a few octaves) on the same grid. Lattice values are drawn in a fixed order. */
export function terrainNoise(cols: number, rows: number, cell: number, seed: number, seedBlend: SeedBlend | undefined) {
  const rng = toolRng(seed, seedBlend, (s) => s * 2654435 + 101)
  const octaves = [
    { size: 520, weight: 0.6 },
    { size: 210, weight: 0.28 },
    { size: 90, weight: 0.12 },
  ]
  const out = new Float32Array(cols * rows)
  for (const octave of octaves) {
    const lc = Math.ceil((cols * cell) / octave.size) + 2
    const lr = Math.ceil((rows * cell) / octave.size) + 2
    const lattice = Float32Array.from({ length: lc * lr }, () => rng.next() * 2 - 1)
    for (let y = 0; y < rows; y += 1) {
      const gy = ((y + 0.5) * cell) / octave.size
      const y0 = Math.floor(gy)
      const ty = gy - y0
      const sy = ty * ty * (3 - 2 * ty)
      for (let x = 0; x < cols; x += 1) {
        const gx = ((x + 0.5) * cell) / octave.size
        const x0 = Math.floor(gx)
        const tx = gx - x0
        const sx = tx * tx * (3 - 2 * tx)
        const a = lattice[y0 * lc + x0]
        const b = lattice[y0 * lc + x0 + 1]
        const c = lattice[(y0 + 1) * lc + x0]
        const d = lattice[(y0 + 1) * lc + x0 + 1]
        out[y * cols + x] += octave.weight * (a + (b - a) * sx + (c - a + (d - c - b + a) * sx) * sy)
      }
    }
  }
  return out
}

/** Box blur, a few passes, to take the grid steps out of a landform before tracing. */
export function soften(values: Float32Array, cols: number, rows: number, passes = 2) {
  let src = values
  for (let p = 0; p < passes; p += 1) {
    const tmp = new Float32Array(src.length)
    for (let y = 0; y < rows; y += 1) {
      for (let x = 0; x < cols; x += 1) {
        const l = src[y * cols + Math.max(0, x - 1)]
        const r = src[y * cols + Math.min(cols - 1, x + 1)]
        tmp[y * cols + x] = (l + src[y * cols + x] + r) / 3
      }
    }
    const next = new Float32Array(src.length)
    for (let y = 0; y < rows; y += 1) {
      for (let x = 0; x < cols; x += 1) {
        const u = tmp[Math.max(0, y - 1) * cols + x]
        const d = tmp[Math.min(rows - 1, y + 1) * cols + x]
        next[y * cols + x] = (u + tmp[y * cols + x] + d) / 3
      }
    }
    src = next
  }
  return src
}

/**
 * Ripple field: rings spread outward from the edge of a coverage shape, one `pitch` (cells) apart,
 * like water around a dropped stone. Values are already on the tracing scale: level k (of `levels`)
 * is traced at (k + 1) / (levels + 1). The top level sits on the shape's edge and the others step
 * outward, so the inside of the shape (held at or above the top level) never carries a ring.
 * `wobble` (cells, from the seeded `noise`) bends the outer rings and fades to nothing at the edge.
 */
export function rippleField(coverage: Float32Array, cols: number, rows: number, levels: number, pitch: number, wobble = 0, noise?: Float32Array) {
  const inside = (i: number) => coverage[i] >= 0.5
  const toOutside = distanceTo((i) => !inside(i), cols, rows)
  const toInside = distanceTo(inside, cols, rows)
  const step = 1 / (levels + 1)
  const top = levels * step
  const out = new Float32Array(cols * rows)
  for (let i = 0; i < out.length; i += 1) {
    if (inside(i)) {
      out[i] = Math.min(1, top + ((toOutside[i] - 0.5) / pitch) * step)
    } else {
      const d = toInside[i] - 0.5
      const bend = noise ? noise[i] * wobble * Math.min(1, d / pitch) : 0
      // Never pull a cell back past half its distance, so no ring reaches the edge.
      out[i] = top - (Math.max(d * 0.5, d + bend) / pitch) * step
    }
  }
  // One blur pass takes the grid steps out of the distance; the edge level stays put because the
  // field is linear across it.
  const smooth = soften(out, cols, rows, 1)
  for (let i = 0; i < out.length; i += 1) if (inside(i)) smooth[i] = Math.max(smooth[i], top + step * 0.25)
  return smooth
}
