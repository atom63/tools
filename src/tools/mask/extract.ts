import type { RasterImage } from '../image/raster'
import { distanceWithin } from './distance'

/**
 * Subject Mask input layer.
 *
 * Deterministic, model-free extraction aimed at the "object on a plain backdrop"
 * photos these tools are designed around:
 *
 * 1. If the image already carries transparency (a PNG cut-out), alpha is the mask.
 * 2. Otherwise the backdrop colour is estimated from the border, and the background
 *    is flood-filled inwards from the border through pixels that are (a) close to the
 *    backdrop colour and (b) not on a strong edge. Darkening is penalised less than
 *    hue change, so soft shadows fall into the background while the subject's own
 *    silhouette edge stops the fill.
 * 3. Enclosed backdrop-coloured pockets (a mug handle, the gap under a chair seat) are
 *    removed: large ones pixel by pixel with a stricter tolerance, small ones as whole
 *    regions that are backdrop-like on average. Specks are dropped and the result smoothed.
 * 4. The silhouette is choked (eroded) slightly: the photo's edge pixels are a blend of
 *    subject and backdrop, and the flood stops on the outside of that blend, so an
 *    unchoked cut-out carries a thin backdrop-coloured rim onto any new ground.
 */

export type MaskSource = 'alpha' | 'backdrop' | 'full'

export interface SubjectMask {
  width: number
  height: number
  /** Coverage 0..1 per pixel. */
  alpha: Float32Array
  /** Tight bounds of alpha >= 0.5, in mask pixels. Full frame when empty. */
  bbox: { x: number; y: number; w: number; h: number }
  /** Fraction of the frame covered by the subject. */
  area: number
  source: MaskSource
  /** Tolerance actually used (auto resolves to a number). */
  tolerance: number
  backdrop: [number, number, number]
}

export interface MaskOptions {
  /** 0 = auto (Otsu on the backdrop distance histogram), otherwise 1..100 in Lab units. */
  tolerance: number
  /** Smoothing radius in analysis pixels (0..4). */
  smooth: number
  /** Edge choke: how far the silhouette is pulled inwards, in analysis pixels (0..4). Ignored for alpha masks. */
  choke: number
}

/** The default choke (1 analysis pixel) removes the backdrop rim without visibly thinning the shape. */
export const DEFAULT_MASK_OPTIONS: MaskOptions = { tolerance: 0, smooth: 1.5, choke: 1 }

function srgbToLinear(c: number) {
  const v = c / 255
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
}

const LINEAR = Array.from({ length: 256 }, (_, i) => srgbToLinear(i))

function labF(t: number) {
  return t > 216 / 24389 ? Math.cbrt(t) : (t * 24389) / 27 / 116 + 16 / 116
}

function toLab(image: RasterImage) {
  const n = image.width * image.height
  const L = new Float32Array(n)
  const A = new Float32Array(n)
  const B = new Float32Array(n)
  for (let i = 0; i < n; i += 1) {
    const r = LINEAR[image.data[i * 4]]
    const g = LINEAR[image.data[i * 4 + 1]]
    const b = LINEAR[image.data[i * 4 + 2]]
    const x = labF((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047)
    const y = labF(0.2126 * r + 0.7152 * g + 0.0722 * b)
    const z = labF((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883)
    L[i] = 116 * y - 16
    A[i] = 500 * (x - y)
    B[i] = 200 * (y - z)
  }
  return { L, A, B }
}

/** Separable box blur, radius r, clamped edges. */
function boxBlur(src: Float32Array, width: number, height: number, radius: number) {
  if (radius <= 0) return src.slice()
  const r = Math.max(1, Math.round(radius))
  const tmp = new Float32Array(src.length)
  const out = new Float32Array(src.length)
  const size = r * 2 + 1
  for (let y = 0; y < height; y += 1) {
    const row = y * width
    let acc = 0
    for (let k = -r; k <= r; k += 1) acc += src[row + Math.min(width - 1, Math.max(0, k))]
    for (let x = 0; x < width; x += 1) {
      tmp[row + x] = acc / size
      acc += src[row + Math.min(width - 1, x + r + 1)] - src[row + Math.max(0, x - r)]
    }
  }
  for (let x = 0; x < width; x += 1) {
    let acc = 0
    for (let k = -r; k <= r; k += 1) acc += tmp[Math.min(height - 1, Math.max(0, k)) * width + x]
    for (let y = 0; y < height; y += 1) {
      out[y * width + x] = acc / size
      acc += tmp[Math.min(height - 1, y + r + 1) * width + x] - tmp[Math.max(0, y - r) * width + x]
    }
  }
  return out
}

function median(values: number[]) {
  const sorted = values.slice().sort((a, b) => a - b)
  return sorted[Math.floor(sorted.length / 2)] ?? 0
}

function otsu(values: Float32Array, max: number, bins = 128) {
  const hist = new Float64Array(bins)
  for (const v of values) hist[Math.min(bins - 1, Math.max(0, Math.floor((v / max) * bins)))] += 1
  const total = values.length
  let sumAll = 0
  for (let i = 0; i < bins; i += 1) sumAll += i * hist[i]
  let sumB = 0
  let wB = 0
  let best = 0
  let threshold = 0
  for (let i = 0; i < bins; i += 1) {
    wB += hist[i]
    if (wB === 0) continue
    const wF = total - wB
    if (wF === 0) break
    sumB += i * hist[i]
    const mB = sumB / wB
    const mF = (sumAll - sumB) / wF
    const between = wB * wF * (mB - mF) ** 2
    if (between > best) {
      best = between
      threshold = i
    }
  }
  return ((threshold + 0.5) / bins) * max
}

/** Labels 4-connected components of `on`; returns label per pixel (0 = off) and component sizes (index = label). */
function components(on: Uint8Array, width: number, height: number) {
  const labels = new Int32Array(on.length)
  const sizes = [0]
  const stack: number[] = []
  let next = 1
  for (let start = 0; start < on.length; start += 1) {
    if (!on[start] || labels[start]) continue
    let size = 0
    labels[start] = next
    stack.push(start)
    while (stack.length > 0) {
      const p = stack.pop() as number
      size += 1
      const x = p % width
      const y = (p - x) / width
      if (x > 0 && on[p - 1] && !labels[p - 1]) {
        labels[p - 1] = next
        stack.push(p - 1)
      }
      if (x < width - 1 && on[p + 1] && !labels[p + 1]) {
        labels[p + 1] = next
        stack.push(p + 1)
      }
      if (y > 0 && on[p - width] && !labels[p - width]) {
        labels[p - width] = next
        stack.push(p - width)
      }
      if (y < height - 1 && on[p + width] && !labels[p + width]) {
        labels[p + width] = next
        stack.push(p + width)
      }
    }
    sizes.push(size)
    next += 1
  }
  return { labels, sizes }
}

function finalize(alpha: Float32Array, width: number, height: number, source: MaskSource, tolerance: number, backdrop: [number, number, number]): SubjectMask {
  let minX = width
  let minY = height
  let maxX = -1
  let maxY = -1
  let covered = 0
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const a = alpha[y * width + x]
      covered += a
      if (a >= 0.5) {
        if (x < minX) minX = x
        if (x > maxX) maxX = x
        if (y < minY) minY = y
        if (y > maxY) maxY = y
      }
    }
  }
  const bbox = maxX < 0 ? { x: 0, y: 0, w: width, h: height } : { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 }
  return { width, height, alpha, bbox, area: covered / (width * height), source, tolerance, backdrop }
}

/** A region pocket's mean backdrop distance must stay under this share of the tolerance… */
const POCKET_DIST = 0.35
/** …and under this many Lab units, so a high manual tolerance cannot turn backdrop-like subject parts (a lampshade's lining) into pockets. */
const POCKET_DIST_MAX = 4
/** Its mean edge strength must stay under this share of the flood's edge barrier. */
const POCKET_EDGE = 0.5

interface BackdropAnalysis {
  /** Distance of every pixel to the backdrop colour, shadows discounted. */
  dist: Float32Array
  /** Edge strength (Sobel on blurred Lab). */
  edge: Float32Array
  backdrop: [number, number, number]
}

/**
 * Everything in the extraction that does not depend on the mask options, kept per image:
 * moving the tolerance, choke or defringe slider then only re-runs the flood and the clean-up.
 * Keyed by the pixel buffer, so a new image (or crop) is a new entry and a dropped one is collected.
 */
const analyses = new WeakMap<Uint8ClampedArray, BackdropAnalysis>()

function analyseBackdrop(image: RasterImage): BackdropAnalysis {
  const cached = analyses.get(image.data)
  if (cached) return cached
  const { width, height, data } = image
  const n = width * height

  // 2. Backdrop estimate from a border band.
  const lab = toLab(image)
  const L = boxBlur(lab.L, width, height, 1)
  const A = boxBlur(lab.A, width, height, 1)
  const B = boxBlur(lab.B, width, height, 1)
  const band = Math.max(2, Math.round(Math.min(width, height) * 0.02))
  const borderL: number[] = []
  const borderA: number[] = []
  const borderB: number[] = []
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (x >= band && x < width - band && y >= band && y < height - band) continue
      const i = y * width + x
      borderL.push(L[i])
      borderA.push(A[i])
      borderB.push(B[i])
    }
  }
  const bg: [number, number, number] = [median(borderL), median(borderA), median(borderB)]

  // Linear-light rgb (blurred) for a shadow test on chromaticity.
  const channel = (offset: number) => {
    const out = new Float32Array(n)
    for (let i = 0; i < n; i += 1) out[i] = LINEAR[data[i * 4 + offset]]
    return boxBlur(out, width, height, 1)
  }
  const R = channel(0)
  const G = channel(1)
  const Bl = channel(2)
  const borderChroma: [number[], number[]] = [[], []]
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (x >= band && x < width - band && y >= band && y < height - band) continue
      const i = y * width + x
      const sum = R[i] + G[i] + Bl[i] + 1e-3
      borderChroma[0].push(R[i] / sum)
      borderChroma[1].push(G[i] / sum)
    }
  }
  const bgChroma = [median(borderChroma[0]), median(borderChroma[1])]

  // Distance to backdrop: shadows (darker, same hue) count for less than hue shifts.
  const dist = new Float32Array(n)
  for (let i = 0; i < n; i += 1) {
    const dL = L[i] - bg[0]
    const chroma = Math.hypot(A[i] - bg[1], B[i] - bg[2])
    // Darkening that keeps the backdrop's rgb chromaticity (scale-invariant, so it holds
    // for multiplicative shadows of any depth) looks like a cast shadow.
    const sum = R[i] + G[i] + Bl[i] + 1e-3
    const shift = Math.hypot(R[i] / sum - bgChroma[0], G[i] / sum - bgChroma[1]) * 1000
    const wL = dL < 0 ? (shift < 7 ? 0.15 : 0.45) : 0.8
    dist[i] = Math.hypot(dL * wL, chroma)
  }

  // Edge strength (Sobel on blurred L plus chroma), used as a barrier to the flood.
  const edge = new Float32Array(n)
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const i = y * width + x
      const nw = i - width - 1
      const ne = i - width + 1
      const sw = i + width - 1
      const se = i + width + 1
      const lx = L[ne] + 2 * L[i + 1] + L[se] - L[nw] - 2 * L[i - 1] - L[sw]
      const ly = L[sw] + 2 * L[i + width] + L[se] - L[nw] - 2 * L[i - width] - L[ne]
      const ax = A[ne] + 2 * A[i + 1] + A[se] - A[nw] - 2 * A[i - 1] - A[sw]
      const ay = A[sw] + 2 * A[i + width] + A[se] - A[nw] - 2 * A[i - width] - A[ne]
      const bx = B[ne] + 2 * B[i + 1] + B[se] - B[nw] - 2 * B[i - 1] - B[sw]
      const by = B[sw] + 2 * B[i + width] + B[se] - B[nw] - 2 * B[i - width] - B[ne]
      edge[i] = Math.hypot(lx, ly) * 0.5 + Math.hypot(ax, ay, bx, by)
    }
  }
  const analysis = { dist, edge, backdrop: bg }
  analyses.set(image.data, analysis)
  return analysis
}

/** The lowest automatic tolerance, in Lab units. */
const AUTO_MIN = 5
/** Pixels this far from the backdrop are not backdrop noise or a soft shadow's rim. */
const PALE_FROM = 4
/** A subject is partly pale when its pale pixels are this share of its clear ones. */
const PALE_SHARE = 0.5

/**
 * The automatic tolerance: Otsu's threshold on the backdrop distance, kept in a sane band. Otsu splits the
 * backdrop from the subject's clear colours, so on a subject that is partly as pale as the backdrop (a white fish
 * with red marks on white) the threshold lands above its pale parts and the flood eats them. Where the pixels
 * between PALE_FROM and the threshold are PALE_SHARE or more of the pixels above it, they are part of the
 * subject, and the tolerance is the lowest one.
 */
function autoTolerance(dist: Float32Array) {
  const auto = Math.min(32, Math.max(AUTO_MIN, otsu(dist, 100) * 0.55))
  if (auto <= AUTO_MIN) return auto
  let pale = 0
  let clear = 0
  for (const d of dist) {
    if (d >= auto) clear += 1
    else if (d >= PALE_FROM) pale += 1
  }
  return pale >= PALE_SHARE * clear ? AUTO_MIN : auto
}

/**
 * The mask of a photo whose subject was cut out beforehand (`ToolImage.cutout`), at the photo's own size: its soft edge puts
 * the contour between two pixels, which the flood below, at the analysis size, cannot. `choke` (px of the cut-out) pulls the
 * edge in further.
 */
export function cutoutMask(cutout: RasterImage, choke = 0): SubjectMask {
  const { width, height, data } = cutout
  const alpha = new Float32Array(width * height)
  // JPEG leaves a little noise on the flat black and white.
  for (let i = 0; i < alpha.length; i += 1) alpha[i] = Math.min(1, Math.max(0, (data[i * 4] - 8) / 239))
  if (choke > 0) {
    const hard = alpha.map((a) => (a >= 0.5 ? 1 : 0))
    const depth = distanceWithin(hard, 0, width, height, choke + 1)
    for (let i = 0; i < alpha.length; i += 1) alpha[i] = hard[i] ? Math.min(alpha[i], Math.min(1, Math.max(0, depth[i] - choke))) : 0
  }
  return finalize(alpha, width, height, 'backdrop', 0, [255, 255, 255])
}

export function extractSubjectMask(image: RasterImage, options: MaskOptions = DEFAULT_MASK_OPTIONS): SubjectMask {
  const { width, height, data } = image
  const n = width * height

  // 1. Existing transparency wins.
  let translucent = 0
  for (let i = 0; i < n; i += 1) if (data[i * 4 + 3] < 250) translucent += 1
  if (translucent > n * 0.005) {
    const raw = new Float32Array(n)
    for (let i = 0; i < n; i += 1) raw[i] = data[i * 4 + 3] / 255
    return finalize(raw, width, height, 'alpha', 0, [255, 255, 255])
  }

  const { dist, edge, backdrop: bg } = analyseBackdrop(image)

  // Auto tolerance from the distance histogram, kept in a sane band.
  const tolerance = options.tolerance > 0 ? options.tolerance : autoTolerance(dist)
  const edgeLimit = 10 + tolerance * 0.6

  // 3. Flood the backdrop inward from the border.
  const background = new Uint8Array(n)
  const queue = new Int32Array(n)
  let head = 0
  let tail = 0
  const passable = (i: number) => dist[i] < tolerance && edge[i] < edgeLimit
  const seed = (i: number) => {
    if (!background[i] && passable(i)) {
      background[i] = 1
      queue[tail++] = i
    }
  }
  for (let x = 0; x < width; x += 1) {
    seed(x)
    seed((height - 1) * width + x)
  }
  for (let y = 0; y < height; y += 1) {
    seed(y * width)
    seed(y * width + width - 1)
  }
  while (head < tail) {
    const p = queue[head++]
    const x = p % width
    if (x > 0) seed(p - 1)
    if (x < width - 1) seed(p + 1)
    if (p >= width) seed(p - width)
    if (p < n - width) seed(p + width)
  }

  // Nothing flooded means no usable backdrop: treat the whole frame as the subject.
  if (tail === 0) {
    return finalize(new Float32Array(n).fill(1), width, height, 'full', tolerance, bg)
  }

  // 4. Enclosed backdrop pockets: background seen through the subject (under a chair seat,
  //    inside a mug handle) that the flood cannot reach from the border.
  //    a) Large, strictly backdrop-coloured pockets, judged pixel by pixel.
  const pocket = new Uint8Array(n)
  for (let i = 0; i < n; i += 1) pocket[i] = !background[i] && dist[i] < Math.min(tolerance * 0.5, 3.5) && edge[i] < edgeLimit * 0.5 ? 1 : 0
  const pockets = components(pocket, width, height)
  const minPocket = n * 0.004
  for (let i = 0; i < n; i += 1) {
    const label = pockets.labels[i]
    if (label && pockets.sizes[label] >= minPocket) background[i] = 1
  }
  //    b) Smaller pockets, judged as whole regions: each enclosed region the flood would have
  //       crossed is backdrop when, on average, it sits well inside the tolerance and is flat.
  //       Thin rails split a gap into several small pieces (a chair's side stretcher), so the
  //       size floor is low; the averages keep backdrop-like parts of the subject (a white
  //       lamp interior, pale wood) out, since those sit near the tolerance or carry texture.
  const enclosed = new Uint8Array(n)
  for (let i = 0; i < n; i += 1) enclosed[i] = !background[i] && passable(i) ? 1 : 0
  const regions = components(enclosed, width, height)
  const distSum = new Float64Array(regions.sizes.length)
  const edgeSum = new Float64Array(regions.sizes.length)
  for (let i = 0; i < n; i += 1) {
    const label = regions.labels[i]
    if (!label) continue
    distSum[label] += dist[i]
    edgeSum[label] += edge[i]
  }
  const minRegion = Math.max(24, n * 0.0003)
  const pocketDist = Math.min(tolerance * POCKET_DIST, POCKET_DIST_MAX)
  const isPocket = regions.sizes.map((size, label) => label > 0 && size >= minRegion && distSum[label] / size < pocketDist && edgeSum[label] / size < edgeLimit * POCKET_EDGE)
  for (let i = 0; i < n; i += 1) if (isPocket[regions.labels[i]]) background[i] = 1

  // 5. Keep meaningful subject components only.
  const subject = new Uint8Array(n)
  for (let i = 0; i < n; i += 1) subject[i] = background[i] ? 0 : 1
  const parts = components(subject, width, height)
  const largest = Math.max(0, ...parts.sizes.slice(1))
  const keepAbove = Math.max(n * 0.0015, largest * 0.02)
  const hard = new Float32Array(n)
  for (let i = 0; i < n; i += 1) {
    const label = parts.labels[i]
    hard[i] = label && parts.sizes[label] >= keepAbove ? 1 : 0
  }

  // 6. Choke: drop subject pixels within `choke` of the background (Euclidean, so corners stay round).
  const choke = Math.max(0, Math.min(4, options.choke))
  if (choke > 0) {
    const depth = distanceWithin(hard, 0, width, height, choke)
    for (let i = 0; i < n; i += 1) if (hard[i] && depth[i] <= choke) hard[i] = 0
  }

  // 7. Smooth: blur then re-sharpen around 0.5 so the contour is clean but anti-aliased.
  const radius = Math.max(0, Math.min(4, options.smooth))
  const blurred = radius > 0 ? boxBlur(boxBlur(hard, width, height, radius), width, height, radius) : hard
  const alpha = new Float32Array(n)
  for (let i = 0; i < n; i += 1) alpha[i] = Math.min(1, Math.max(0, (blurred[i] - 0.5) * 2.5 + 0.5))

  return finalize(alpha, width, height, 'backdrop', Number(tolerance.toFixed(2)), bg)
}

/** Fraction of mask coverage inside a rect (mask pixels), via a summed-area table. */
export function createCoverage(mask: SubjectMask) {
  const w = mask.width + 1
  const table = new Float64Array(w * (mask.height + 1))
  for (let y = 0; y < mask.height; y += 1) {
    let row = 0
    for (let x = 0; x < mask.width; x += 1) {
      row += mask.alpha[y * mask.width + x]
      table[(y + 1) * w + x + 1] = table[y * w + x + 1] + row
    }
  }
  return (x0: number, y0: number, x1: number, y1: number) => {
    const ax = Math.max(0, Math.min(mask.width, Math.floor(x0)))
    const ay = Math.max(0, Math.min(mask.height, Math.floor(y0)))
    const bx = Math.max(0, Math.min(mask.width, Math.ceil(x1)))
    const by = Math.max(0, Math.min(mask.height, Math.ceil(y1)))
    const area = (bx - ax) * (by - ay)
    if (area <= 0) return 0
    return (table[by * w + bx] - table[ay * w + bx] - table[by * w + ax] + table[ay * w + ax]) / area
  }
}
