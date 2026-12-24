import type { RasterImage } from '../image/raster'
import { simplifyLoop, traceContours, type Point } from '../mask/contour'
import type { SubjectMask } from '../mask/extract'

/**
 * Region partition for Region Pattern: the photo is sampled on a grid of square cells, the
 * cells are clustered by colour (k-means in Lab), the label map is cleaned with a majority
 * filter, and each region is traced to a smooth outline.
 *
 * Nothing here reads the seed. The partition depends only on the picture, the region count
 * and the simplify amount, so the seed axis and the flow track change the patterns while the
 * regions hold still, and the partition can be cached between animation frames.
 */

/** Label of grid cells outside the subject (subject-only scope). */
export const GROUND = -1

export interface RegionGrid {
  cols: number
  rows: number
  /** Canvas px per cell. */
  cell: number
  originX: number
  originY: number
}

export interface Region {
  /** Index into the label map. */
  id: number
  /** Mean Lab colour of the region's cells. */
  lab: [number, number, number]
  /** Mean sRGB colour, for the legend and diagnostics. */
  rgb: [number, number, number]
  /** Cell count. */
  cells: number
  /** Share of all labelled (non-ground) cells, 0..1. */
  share: number
  /** Outline path in canvas px (fill-rule evenodd). Empty when the region traced to nothing. */
  d: string
  /** Cells inside the traced outline (the blurred indicator at 0.5), for placing whole glyphs. */
  traced: Uint8Array
}

export interface RegionMap {
  grid: RegionGrid
  labels: Int16Array
  /** Regions sorted darkest first (by L). */
  regions: Region[]
  /** Labelled cells (all cells for the photo scope). */
  inside: number
}

function srgbToLinear(c: number) {
  const v = c / 255
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
}

const LINEAR = Array.from({ length: 256 }, (_, i) => srgbToLinear(i))

function labF(t: number) {
  return t > 216 / 24389 ? Math.cbrt(t) : (t * 24389) / 27 / 116 + 16 / 116
}

function toLab(r: number, g: number, b: number): [number, number, number] {
  const lr = LINEAR[Math.round(r)]
  const lg = LINEAR[Math.round(g)]
  const lb = LINEAR[Math.round(b)]
  const x = labF((0.4124 * lr + 0.3576 * lg + 0.1805 * lb) / 0.95047)
  const y = labF(0.2126 * lr + 0.7152 * lg + 0.0722 * lb)
  const z = labF((0.0193 * lr + 0.1192 * lg + 0.9505 * lb) / 1.08883)
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)]
}

/** Bilinear sample of an RGBA raster at a fractional pixel position (pixel centres at i + 0.5). */
function sample(image: RasterImage, x: number, y: number): [number, number, number] {
  const fx = Math.min(image.width - 1, Math.max(0, x - 0.5))
  const fy = Math.min(image.height - 1, Math.max(0, y - 0.5))
  const x0 = Math.floor(fx)
  const y0 = Math.floor(fy)
  const x1 = Math.min(image.width - 1, x0 + 1)
  const y1 = Math.min(image.height - 1, y0 + 1)
  const tx = fx - x0
  const ty = fy - y0
  const out: [number, number, number] = [0, 0, 0]
  for (let c = 0; c < 3; c += 1) {
    const a = image.data[(y0 * image.width + x0) * 4 + c]
    const b = image.data[(y0 * image.width + x1) * 4 + c]
    const d = image.data[(y1 * image.width + x0) * 4 + c]
    const e = image.data[(y1 * image.width + x1) * 4 + c]
    out[c] = (a + (b - a) * tx) * (1 - ty) + (d + (e - d) * tx) * ty
  }
  return out
}

export interface PartitionInput {
  /** Analysis pixels of the (cropped) photo. */
  pixels: RasterImage
  /** Canvas → analysis pixel mapping: px = (x - offsetX) / scale. */
  placement: { x: number; y: number; scale: number }
  grid: RegionGrid
  /** Subject-only scope: cells whose coverage is below 0.5 become ground. */
  mask?: { coverage: (x0: number, y0: number, x1: number, y1: number) => number; info: SubjectMask }
  count: number
  /** 0..1: majority-filter passes and outline smoothing. */
  simplify: number
}

/** 3×3 majority filter over labelled cells; ground cells never change and never vote. */
function majority(labels: Int16Array, cols: number, rows: number, k: number) {
  const out = new Int16Array(labels)
  const votes = new Int32Array(k)
  for (let y = 0; y < rows; y += 1) {
    for (let x = 0; x < cols; x += 1) {
      const i = y * cols + x
      if (labels[i] === GROUND) continue
      votes.fill(0)
      for (let dy = -1; dy <= 1; dy += 1) {
        const yy = y + dy
        if (yy < 0 || yy >= rows) continue
        for (let dx = -1; dx <= 1; dx += 1) {
          const xx = x + dx
          if (xx < 0 || xx >= cols) continue
          const l = labels[yy * cols + xx]
          if (l !== GROUND) votes[l] += dx === 0 && dy === 0 ? 2 : 1
        }
      }
      let best = labels[i]
      for (let j = 0; j < k; j += 1) if (votes[j] > votes[best]) best = j
      out[i] = best
    }
  }
  return out
}

/**
 * Connected pieces smaller than `minCells`, or so thin that most of their cells are on their
 * edge, join the label they touch most. Scans in a fixed
 * order, so the result is deterministic.
 */
function absorbSpecks(labels: Int16Array, cols: number, rows: number, k: number, minCells: number) {
  const out = new Int16Array(labels)
  const seen = new Uint8Array(labels.length)
  const stack: number[] = []
  const piece: number[] = []
  const touch = new Int32Array(k)
  for (let start = 0; start < out.length; start += 1) {
    if (seen[start] || out[start] === GROUND) continue
    const label = out[start]
    piece.length = 0
    touch.fill(0)
    let interior = 0
    stack.push(start)
    seen[start] = 1
    while (stack.length > 0) {
      const i = stack.pop() as number
      piece.push(i)
      let same = 0
      const x = i % cols
      const y = (i - x) / cols
      const neighbours = [x > 0 ? i - 1 : -1, x < cols - 1 ? i + 1 : -1, y > 0 ? i - cols : -1, y < rows - 1 ? i + cols : -1]
      for (const j of neighbours) {
        if (j < 0) continue
        const l = out[j]
        if (l === label) {
          same += 1
          if (!seen[j]) {
            seen[j] = 1
            stack.push(j)
          }
        } else if (l !== GROUND) touch[l] += 1
      }
      if (same === neighbours.filter((j) => j >= 0).length) interior += 1
    }
    // Slivers (seams of anti-aliased edges, one or two cells wide) go too, whatever their length.
    if (piece.length >= minCells && interior >= piece.length * 0.3) continue
    let best = -1
    for (let j = 0; j < k; j += 1) if (touch[j] > 0 && (best < 0 || touch[j] > touch[best])) best = j
    if (best >= 0) for (const i of piece) out[i] = best
  }
  return out
}

/** Separable box blur (radius 1), `passes` times. */
function blur(values: Float32Array, cols: number, rows: number, passes: number) {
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

function fmt(value: number) {
  return Number(value.toFixed(1)).toString()
}

/** Closed loop as quadratic curves through the midpoints of the simplified polygon (grid → canvas). */
function smoothLoop(loop: Point[], grid: RegionGrid, curved: boolean) {
  const tx = (p: Point) => `${fmt(grid.originX + p[0] * grid.cell)} ${fmt(grid.originY + p[1] * grid.cell)}`
  if (!curved) return `M${loop.map(tx).join('L')}Z`
  const n = loop.length
  const p = (i: number) => loop[((i % n) + n) % n]
  const mid = (i: number): Point => [(p(i)[0] + p(i + 1)[0]) / 2, (p(i)[1] + p(i + 1)[1]) / 2]
  let d = `M${tx(mid(0))}`
  for (let i = 1; i <= n; i += 1) d += `Q${tx(p(i))} ${tx(mid(i))}`
  return `${d}Z`
}

function loopArea(loop: Point[]) {
  let sum = 0
  for (let i = 0; i < loop.length; i += 1) {
    const a = loop[i]
    const b = loop[(i + 1) % loop.length]
    sum += a[0] * b[1] - b[0] * a[1]
  }
  return Math.abs(sum) / 2
}

/** k-means in Lab, initialised at lightness quantiles so every run (and every machine) agrees. */
function kMeans(insideCells: number[], L: Float32Array, A: Float32Array, B: Float32Array, base: Int16Array, k: number) {
  const labels = new Int16Array(base)
  const byL = [...insideCells].sort((a, b) => L[a] - L[b] || a - b)
  let centres = Array.from({ length: k }, (_, j) => {
    const i = byL[Math.floor(((j + 0.5) / k) * byL.length)]
    return [L[i], A[i], B[i]]
  })
  const chroma = 0.8
  // Centres and sums in flat arrays: the same arithmetic in the same order, without an array per centre.
  const flat = new Float64Array(k * 3)
  centres.forEach((c, j) => flat.set(c, j * 3))
  const sums = new Float64Array(k * 4)
  for (let iteration = 0; iteration < 14; iteration += 1) {
    sums.fill(0)
    for (const i of insideCells) {
      const l = L[i]
      const a = A[i]
      const b = B[i]
      let best = 0
      let bestD = Infinity
      for (let j = 0; j < k; j += 1) {
        const d = (l - flat[j * 3]) ** 2 + chroma * ((a - flat[j * 3 + 1]) ** 2 + (b - flat[j * 3 + 2]) ** 2)
        if (d < bestD) {
          bestD = d
          best = j
        }
      }
      labels[i] = best
      sums[best * 4] += l
      sums[best * 4 + 1] += a
      sums[best * 4 + 2] += b
      sums[best * 4 + 3] += 1
    }
    for (let j = 0; j < k; j += 1) {
      const n = sums[j * 4 + 3]
      if (n > 0) {
        flat[j * 3] = sums[j * 4] / n
        flat[j * 3 + 1] = sums[j * 4 + 1] / n
        flat[j * 3 + 2] = sums[j * 4 + 2] / n
      }
    }
  }
  centres = centres.map((_, j) => [flat[j * 3], flat[j * 3 + 1], flat[j * 3 + 2]])
  return { labels, centres }
}

/** Centres closer than this (ΔE) are one colour that k-means split; they always merge. */
const SAME_COLOUR = 2.5
/** Two regions are one surface when the colour step across their shared edge is below this (median ΔE per cell)... */
const SURFACE_STEP = 2
/** ... and their mean colours are no further apart than this, so a soft shadow can join its backdrop but an object cannot. */
const SURFACE_SPAN = 20
/** Fewest shared edge cells for the step to count. */
const SURFACE_EDGE = 8

/**
 * Joins neighbouring regions that are one surface: k-means cuts a soft gradient (a backdrop
 * falling off into shadow) into bands of similar colour, but across the band edges the colour
 * barely steps. A real edge steps sharply, so the median step across the shared boundary tells
 * the two apart. Pairs are joined in a fixed order (union-find), and labels are renumbered
 * 0..count-1 in order of first appearance of their lowest old label.
 */
function mergeSurfaces(labels: Int16Array, cols: number, rows: number, k: number, centres: number[][], L: Float32Array, A: Float32Array, B: Float32Array) {
  const steps = new Map<number, number[]>()
  for (let i = 0; i < labels.length; i += 1) {
    const a = labels[i]
    if (a === GROUND) continue
    const x = i % cols
    for (const j of [x < cols - 1 ? i + 1 : -1, i + cols < cols * rows ? i + cols : -1]) {
      if (j < 0) continue
      const b = labels[j]
      if (b === GROUND || b === a) continue
      const key = Math.min(a, b) * k + Math.max(a, b)
      const d = Math.sqrt((L[i] - L[j]) ** 2 + (A[i] - A[j]) ** 2 + (B[i] - B[j]) ** 2)
      const list = steps.get(key)
      if (list) list.push(d)
      else steps.set(key, [d])
    }
  }
  const parent = Array.from({ length: k }, (_, j) => j)
  const find = (j: number): number => (parent[j] === j ? j : (parent[j] = find(parent[j])))
  const pairs = [...steps.entries()]
    .map(([key, list]) => {
      list.sort((p, q) => p - q)
      const a = Math.floor(key / k)
      const b = key % k
      const span = Math.sqrt(centres[a].reduce((sum, c, t) => sum + (c - centres[b][t]) ** 2, 0))
      return { a, b, key, median: list[list.length >> 1], edge: list.length, span }
    })
    .filter((pair) => pair.span < SAME_COLOUR || (pair.edge >= SURFACE_EDGE && pair.median < SURFACE_STEP && pair.span < SURFACE_SPAN))
    .sort((p, q) => p.median - q.median || p.key - q.key)
  for (const { a, b } of pairs) {
    const ra = find(a)
    const rb = find(b)
    if (ra !== rb) parent[Math.max(ra, rb)] = Math.min(ra, rb)
  }
  const present = new Uint8Array(k)
  for (const l of labels) if (l !== GROUND) present[find(l)] = 1
  const remap = new Int16Array(k).fill(-1)
  let count = 0
  for (let j = 0; j < k; j += 1) if (present[j]) remap[j] = count++
  const out = new Int16Array(labels.length)
  for (let i = 0; i < labels.length; i += 1) out[i] = labels[i] === GROUND ? GROUND : remap[find(labels[i])]
  return { labels: out, count }
}

export function partitionRegions(input: PartitionInput): RegionMap {
  const { pixels, placement, grid, mask } = input
  const { cols, rows, cell } = grid
  const n = cols * rows
  const k = Math.max(2, Math.min(12, Math.round(input.count)))
  const labels = new Int16Array(n).fill(GROUND)
  const L = new Float32Array(n)
  const A = new Float32Array(n)
  const B = new Float32Array(n)
  const R = new Float32Array(n)
  const G = new Float32Array(n)
  const Bl = new Float32Array(n)
  const insideCells: number[] = []

  for (let y = 0; y < rows; y += 1) {
    for (let x = 0; x < cols; x += 1) {
      const i = y * cols + x
      const cx = grid.originX + (x + 0.5) * cell
      const cy = grid.originY + (y + 0.5) * cell
      const px = (cx - placement.x) / placement.scale
      const py = (cy - placement.y) / placement.scale
      if (mask) {
        const h = cell / placement.scale / 2
        if (mask.coverage(px - h, py - h, px + h, py + h) < 0.5) continue
      }
      const rgb = sample(pixels, px, py)
      const lab = toLab(rgb[0], rgb[1], rgb[2])
      L[i] = lab[0]
      A[i] = lab[1]
      B[i] = lab[2]
      R[i] = rgb[0]
      G[i] = rgb[1]
      Bl[i] = rgb[2]
      insideCells.push(i)
    }
  }

  if (insideCells.length < k) return { grid, labels, regions: [], inside: insideCells.length }

  // Clustering reads the colours through a small blur (normalised by the inside share, so the
  // ground never bleeds in): photo noise and soft backdrop gradients stop breaking into specks.
  {
    const weight = new Float32Array(n)
    for (const i of insideCells) weight[i] = 1
    const w = blur(weight, cols, rows, 2)
    for (const field of [L, A, B]) {
      const weighted = new Float32Array(n)
      for (const i of insideCells) weighted[i] = field[i]
      const smooth = blur(weighted, cols, rows, 2)
      for (const i of insideCells) field[i] = smooth[i] / Math.max(1e-6, w[i])
    }
  }

  // Cluster, clean up, then merge regions that are one surface (a soft gradient the k-means
  // cut into bands). Merging frees cluster slots, so the clustering runs again with that many
  // more clusters (up to twice) and the slots go to the picture's real edges instead.
  const simplify = Math.min(1, Math.max(0, input.simplify))
  const minCells = Math.max(24, insideCells.length * (0.0015 + simplify * 0.004))
  const run = (clusters: number) => {
    const raw = kMeans(insideCells, L, A, B, labels, clusters)
    let cleaned = raw.labels
    const passes = Math.round(simplify * 6)
    for (let p = 0; p < passes; p += 1) cleaned = majority(cleaned, cols, rows, clusters)
    cleaned = absorbSpecks(cleaned, cols, rows, clusters, minCells)
    return mergeSurfaces(cleaned, cols, rows, clusters, raw.centres, L, A, B)
  }
  let merged = run(k)
  for (let round = 0, clusters = k; round < 2 && merged.count < k; round += 1) {
    clusters += k - merged.count
    if (clusters > 16) break
    const next = run(clusters)
    if (next.count > k) break
    merged = next
  }
  const cleaned = merged.labels
  const kk = merged.count

  const stats = Array.from({ length: kk }, () => ({ cells: 0, lab: [0, 0, 0], rgb: [0, 0, 0] }))
  for (const i of insideCells) {
    const s = stats[cleaned[i]]
    s.cells += 1
    s.lab[0] += L[i]
    s.lab[1] += A[i]
    s.lab[2] += B[i]
    s.rgb[0] += R[i]
    s.rgb[1] += G[i]
    s.rgb[2] += Bl[i]
  }

  // Each region's indicator is blurred and traced at 0.5. Blur is linear and the indicators
  // (with the ground's) sum to one, so two neighbours' outlines meet on the same line.
  const blurPasses = 1 + Math.round(simplify * 3)
  const epsilon = 0.25 + simplify * 0.5
  const minArea = 2 + simplify * 10
  const regions: Region[] = []
  for (let j = 0; j < kk; j += 1) {
    const s = stats[j]
    if (s.cells === 0) continue
    const indicator = new Float32Array(n)
    for (let i = 0; i < n; i += 1) indicator[i] = cleaned[i] === j ? 1 : 0
    const field = blur(indicator, cols, rows, blurPasses)
    const traced = new Uint8Array(n)
    for (let i = 0; i < n; i += 1) traced[i] = field[i] >= 0.5 ? 1 : 0
    const asMask = { width: cols, height: rows, alpha: field } as unknown as SubjectMask
    const d = traceContours(asMask, 0.5)
      .map((loop) => simplifyLoop(loop, epsilon))
      .filter((loop) => loop.length >= 3 && loopArea(loop) >= minArea)
      .map((loop) => smoothLoop(loop, grid, simplify > 0.05))
      .join('')
    regions.push({
      id: j,
      lab: s.lab.map((v) => v / s.cells) as [number, number, number],
      rgb: s.rgb.map((v) => Math.round(v / s.cells)) as [number, number, number],
      cells: s.cells,
      share: s.cells / insideCells.length,
      d,
      traced,
    })
  }
  regions.sort((a, b) => a.lab[0] - b.lab[0] || a.id - b.id)
  return { grid, labels: cleaned, regions, inside: insideCells.length }
}
