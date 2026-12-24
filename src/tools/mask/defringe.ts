import type { RasterImage } from '../image/raster'
import { distanceWithin } from './distance'
import type { SubjectMask } from './extract'

/**
 * Colour decontamination (defringe) for cut-outs.
 *
 * A photo's edge pixels are a mix of subject and backdrop: on a warm grey or white
 * backdrop they read as a light rim once the subject is placed on a dark or saturated
 * ground. For every pixel in a thin band around the silhouette this estimates
 *
 * - F, the subject's own colour, carried outwards from deeper inside the shape, and
 * - K, the local backdrop colour, carried inwards from outside the shape,
 *
 * then unmixes the observed colour C = a·F + (1 − a)·K in linear light and keeps only
 * the subject's share. Pixels that already match the subject (a ≈ 1) come back
 * unchanged, so the correction stays inside the fringe. Pixels outside the silhouette
 * get F as well, so the clip path's anti-aliasing blends subject colour, not backdrop.
 */

export interface DefringeOptions {
  /** 0..1 mix between the original and the decontaminated colour. */
  strength: number
  /** Full-resolution pixels per mask pixel. */
  scale: number
}

function srgbToLinear(c: number) {
  const v = c / 255
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
}

const LINEAR = Float32Array.from({ length: 256 }, (_, i) => srgbToLinear(i))

function linearToSrgb(v: number) {
  const c = v <= 0 ? 0 : v >= 1 ? 1 : v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055
  return Math.round(c * 255)
}

function smoothstep(a: number, b: number, x: number) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

/** Clamps v to the interval spanned by a and b. */
function between(v: number, a: number, b: number) {
  return a < b ? Math.min(b, Math.max(a, v)) : Math.min(a, Math.max(b, v))
}

/** Bilinear sample of the mask alpha at full-resolution pixel centre (x, y). */
function sampleAlpha(mask: SubjectMask, scale: number, x: number, y: number) {
  const mx = Math.min(mask.width - 1, Math.max(0, (x + 0.5) / scale - 0.5))
  const my = Math.min(mask.height - 1, Math.max(0, (y + 0.5) / scale - 0.5))
  const x0 = Math.floor(mx)
  const y0 = Math.floor(my)
  const x1 = Math.min(mask.width - 1, x0 + 1)
  const y1 = Math.min(mask.height - 1, y0 + 1)
  const tx = mx - x0
  const ty = my - y0
  const a = mask.alpha
  const top = a[y0 * mask.width + x0] * (1 - tx) + a[y0 * mask.width + x1] * tx
  const bottom = a[y1 * mask.width + x0] * (1 - tx) + a[y1 * mask.width + x1] * tx
  return top * (1 - ty) + bottom * ty
}

/** Returns a copy of `image` with the subject's edge decontaminated, or `image` itself when there is nothing to do. */
export function defringe(image: RasterImage, mask: SubjectMask, options: DefringeOptions): RasterImage {
  const strength = Math.max(0, Math.min(1, options.strength))
  if (strength <= 0 || mask.source !== 'backdrop') return image
  const { scale } = options
  // The blend in the photo spans about two analysis pixels (the 3×3 pre-blur plus the
  // optical edge); the band covers that with some room, measured inside the silhouette.
  // A photo resampled to the analysis size (scale > 1) gets at least a 6 px band. The flood stops
  // short of a high-contrast edge, so the mask's edge sits about three analysis pixels out from the
  // photo's; in full-size pixels that grows with the scale, while `ceil(scale * 2.5)` stays at 5 for
  // every scale up to 2. Just over 640 px a 3 px band left a rim of nearly pure backdrop, and just
  // under 1280 px (scale 1.95) a 5 px band still left 85% backdrop on a diagonal (both found by
  // verify:properties). From scale 2 to 2.4, the bundled samples included, the band is 6 as before.
  const band = Math.max(scale > 1 ? 6 : 3, Math.ceil(scale * 2.5))
  const outer = 3
  const margin = band + outer + 2

  // Work in the subject's bounding box only.
  const bx0 = Math.max(0, Math.floor(mask.bbox.x * scale) - margin)
  const by0 = Math.max(0, Math.floor(mask.bbox.y * scale) - margin)
  const bx1 = Math.min(image.width, Math.ceil((mask.bbox.x + mask.bbox.w) * scale) + margin)
  const by1 = Math.min(image.height, Math.ceil((mask.bbox.y + mask.bbox.h) * scale) + margin)
  const cols = bx1 - bx0
  const rows = by1 - by0
  if (cols <= 2 || rows <= 2) return image
  const n = cols * rows

  const inside = new Uint8Array(n)
  for (let y = 0; y < rows; y += 1) {
    for (let x = 0; x < cols; x += 1) inside[y * cols + x] = sampleAlpha(mask, scale, bx0 + x, by0 + y) >= 0.5 ? 1 : 0
  }
  // Only the band reads these depths, so they are measured within it.
  const depthIn = distanceWithin(inside, 0, cols, rows, band)
  const depthOut = distanceWithin(inside, 1, cols, rows, outer)

  // Signed depth: positive inside, negative outside. Band = |fringe| region we rewrite.
  const depth = new Float32Array(n)
  const inBand = new Uint8Array(n)
  const bandPixels: number[] = []
  for (let i = 0; i < n; i += 1) {
    depth[i] = inside[i] ? depthIn[i] : -depthOut[i]
    if ((inside[i] && depthIn[i] <= band) || (!inside[i] && depthOut[i] <= outer)) {
      inBand[i] = 1
      bandPixels.push(i)
    }
  }
  if (bandPixels.length === 0) return image

  // Linear-light colour, read straight from the photo: only the band and the pixels next to
  // it are looked at, so nothing is converted for the whole region.
  const source = image.data
  const stride = image.width
  const at = (i: number) => {
    const x = i % cols
    return ((by0 + (i - x) / cols) * stride + bx0 + x) * 4
  }
  // Band pixels get a slot each; F and K hold colours per slot.
  const slot = new Int32Array(n)
  const count = bandPixels.length
  for (let k = 0; k < count; k += 1) slot[bandPixels[k]] = k
  const C = new Float32Array(count * 3)
  for (let k = 0; k < count; k += 1) {
    const s = at(bandPixels[k])
    C[k * 3] = LINEAR[source[s]]
    C[k * 3 + 1] = LINEAR[source[s + 1]]
    C[k * 3 + 2] = LINEAR[source[s + 2]]
  }

  // Carries colour into the band from one side, nearest first, averaging the 8-neighbours
  // already assigned. A pixel with no assigned neighbour (the middle of a part thinner
  // than the band) keeps its own colour, which is the purest available there.
  const propagate = (knownValue: number, order: number[], fallback?: [number, number, number]) => {
    const out = new Float32Array(count * 3)
    const has = new Uint8Array(count)
    for (const p of order) {
      const x = p % cols
      const y = (p - x) / cols
      let r = 0
      let g = 0
      let b = 0
      let neighbours = 0
      for (let dy = -1; dy <= 1; dy += 1) {
        const yy = y + dy
        if (yy < 0 || yy >= rows) continue
        for (let dx = -1; dx <= 1; dx += 1) {
          const xx = x + dx
          if ((dx === 0 && dy === 0) || xx < 0 || xx >= cols) continue
          const q = yy * cols + xx
          if (inBand[q]) {
            const k = slot[q]
            if (!has[k]) continue
            r += out[k * 3]
            g += out[k * 3 + 1]
            b += out[k * 3 + 2]
          } else {
            if (inside[q] !== knownValue) continue
            const s = at(q)
            r += LINEAR[source[s]]
            g += LINEAR[source[s + 1]]
            b += LINEAR[source[s + 2]]
          }
          neighbours += 1
        }
      }
      const k = slot[p]
      if (neighbours > 0) {
        out[k * 3] = r / neighbours
        out[k * 3 + 1] = g / neighbours
        out[k * 3 + 2] = b / neighbours
      } else if (fallback) {
        out[k * 3] = fallback[0]
        out[k * 3 + 1] = fallback[1]
        out[k * 3 + 2] = fallback[2]
      } else {
        out[k * 3] = C[k * 3]
        out[k * 3 + 1] = C[k * 3 + 1]
        out[k * 3 + 2] = C[k * 3 + 2]
      }
      has[k] = 1
    }
    return out
  }

  // Deepest first for the subject colour, outermost first for the backdrop colour.
  // Ties break on index so the order (and the output) is identical on every platform.
  const deepestFirst = bandPixels.slice().sort((a, b) => depth[b] - depth[a] || a - b)
  const outermostFirst = deepestFirst.slice().reverse()
  const F = propagate(1, deepestFirst)

  let kr = 0
  let kg = 0
  let kb = 0
  let kn = 0
  for (let y = 0; y < rows; y += 1) {
    let s = ((by0 + y) * stride + bx0) * 4
    for (let x = 0; x < cols; x += 1, s += 4) {
      const i = y * cols + x
      if (inside[i] || inBand[i]) continue
      kr += LINEAR[source[s]]
      kg += LINEAR[source[s + 1]]
      kb += LINEAR[source[s + 2]]
      kn += 1
    }
  }
  const backdrop: [number, number, number] = kn > 0 ? [kr / kn, kg / kn, kb / kn] : [1, 1, 1]
  const K = propagate(0, outermostFirst, backdrop)

  const data = new Uint8ClampedArray(image.data)
  for (let j = 0; j < count; j += 1) {
    const p = bandPixels[j]
    const c0 = C[j * 3]
    const c1 = C[j * 3 + 1]
    const c2 = C[j * 3 + 2]
    const f0 = F[j * 3]
    const f1 = F[j * 3 + 1]
    const f2 = F[j * 3 + 2]
    const k0 = K[j * 3]
    const k1 = K[j * 3 + 1]
    const k2 = K[j * 3 + 2]
    let d0 = f0
    let d1 = f1
    let d2 = f2
    if (inside[p]) {
      const v0 = f0 - k0
      const v1 = f1 - k1
      const v2 = f2 - k2
      const den = v0 * v0 + v1 * v1 + v2 * v2
      // Subject and backdrop too alike to tell apart: leave the pixel alone.
      if (den < 0.0025) continue
      const a = Math.min(1, Math.max(0, ((c0 - k0) * v0 + (c1 - k1) * v1 + (c2 - k2) * v2) / den))
      if (a >= 0.999) continue
      // Unmix where the estimate is trustworthy, lean on the carried colour where it is not.
      const t = smoothstep(0.12, 0.55, a)
      const inv = 1 / Math.max(a, 0.05)
      // The unmixed colour is kept between the observed and the carried colour, so a
      // slightly-off backdrop estimate can never overshoot into an oversaturated rim.
      d0 = f0 + t * (between(k0 + (c0 - k0) * inv, c0, f0) - f0)
      d1 = f1 + t * (between(k1 + (c1 - k1) * inv, c1, f1) - f1)
      d2 = f2 + t * (between(k2 + (c2 - k2) * inv, c2, f2) - f2)
    }
    // Fade the correction out towards the inner edge of the band.
    const w = strength * (inside[p] ? 1 - smoothstep(band * 0.6, band, depth[p]) : 1)
    const x = p % cols
    const y = (p - x) / cols
    const s = ((by0 + y) * image.width + bx0 + x) * 4
    data[s] = linearToSrgb(c0 + w * (d0 - c0))
    data[s + 1] = linearToSrgb(c1 + w * (d1 - c1))
    data[s + 2] = linearToSrgb(c2 + w * (d2 - c2))
  }
  return { width: image.width, height: image.height, data }
}
