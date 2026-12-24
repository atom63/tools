import type { Placement } from '../image-stretch/engine'
import type { ResolvedSubject } from '../mask'

export interface Point {
  x: number
  y: number
}

/**
 * Everything the labels say, measured from the picture: where the subject sits on the canvas,
 * its extreme points, its colours and its tones. Nothing on a Micrographics sheet is filler.
 */
export interface Facts {
  /** Subject box on the canvas (px). */
  box: { x: number; y: number; w: number; h: number }
  centroid: Point
  top: Point
  bottom: Point
  /** The two ends of the subject's widest row. */
  left: Point
  right: Point
  /** Share of the frame the subject covers in its source photo, 0..1. */
  area: number
  /** Up to four main colours, most common first, with their share of the subject. */
  colours: { hex: string; share: number }[]
  /** Luminance histogram of the subject, 24 bins, normalised to the fullest bin. */
  tones: number[]
  /** Mean luminance 0..1. */
  luma: number
  source: { width: number; height: number }
  mask: { source: string; tolerance: number }
}

const hex2 = (v: number) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0').toUpperCase()

export function measureSubject(subject: ResolvedSubject, placement: Placement): Facts {
  const { mask, image } = subject
  const analysis = image.analysis
  const k = subject.scale * placement.s
  const toCanvas = (mx: number, my: number): Point => ({ x: placement.x + mx * k, y: placement.y + my * k })
  // Analysis pixels and mask pixels can differ in size; map mask coordinates onto the analysis raster.
  const ax = analysis.width / mask.width
  const ay = analysis.height / mask.height

  let sx = 0
  let sy = 0
  let n = 0
  let top: Point | undefined
  let bottom: Point | undefined
  let widestRow = 0
  let widest = -1
  let widestSpan = { x0: 0, x1: 0 }
  const samples: number[][] = []
  const tones = new Array<number>(24).fill(0)
  let lumaSum = 0
  const step = Math.max(1, Math.round(Math.sqrt((mask.width * mask.height) / 40000)))
  for (let y = 0; y < mask.height; y += 1) {
    let x0 = -1
    let x1 = -1
    let count = 0
    for (let x = 0; x < mask.width; x += 1) {
      if (mask.alpha[y * mask.width + x] < 0.5) continue
      if (x0 < 0) x0 = x
      x1 = x
      count += 1
      sx += x
      sy += y
      n += 1
      if (x % step === 0 && y % step === 0) {
        const i = (Math.min(analysis.height - 1, Math.floor(y * ay)) * analysis.width + Math.min(analysis.width - 1, Math.floor(x * ax))) * 4
        const rgb = [analysis.data[i], analysis.data[i + 1], analysis.data[i + 2]]
        samples.push(rgb)
        const luma = (0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]) / 255
        lumaSum += luma
        tones[Math.min(23, Math.floor(luma * 24))] += 1
      }
    }
    if (count === 0) continue
    if (!top) top = toCanvas((x0 + x1) / 2, y)
    bottom = toCanvas((x0 + x1) / 2, y + 1)
    if (x1 - x0 > widest) {
      widest = x1 - x0
      widestRow = y
      widestSpan = { x0, x1 }
    }
  }
  const { bbox } = mask
  const box = { x: placement.x + bbox.x * k, y: placement.y + bbox.y * k, w: bbox.w * k, h: bbox.h * k }
  const centroid = n ? toCanvas(sx / n + 0.5, sy / n + 0.5) : { x: box.x + box.w / 2, y: box.y + box.h / 2 }
  const peak = Math.max(1, ...tones)

  return {
    box,
    centroid,
    top: top ?? { x: box.x + box.w / 2, y: box.y },
    bottom: bottom ?? { x: box.x + box.w / 2, y: box.y + box.h },
    left: toCanvas(widestSpan.x0, widestRow + 0.5),
    right: toCanvas(widestSpan.x1 + 1, widestRow + 0.5),
    area: mask.area,
    colours: mainColours(samples),
    tones: tones.map((count) => count / peak),
    luma: samples.length ? lumaSum / samples.length : 0,
    source: image.source,
    mask: { source: mask.source, tolerance: mask.tolerance },
  }
}

/** k-means (k = 4) in RGB with a fixed, spread-out start, so the same photo always gives the same swatches. */
function mainColours(samples: number[][]) {
  if (samples.length === 0) return []
  const sorted = [...samples].sort((a, b) => a[0] + a[1] + a[2] - (b[0] + b[1] + b[2]))
  let centres = [0.1, 0.37, 0.63, 0.9].map((q) => [...sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]])
  let labels = new Array<number>(samples.length).fill(0)
  for (let round = 0; round < 8; round += 1) {
    labels = samples.map((s) => {
      let best = 0
      let bestD = Infinity
      centres.forEach((c, j) => {
        const d = (s[0] - c[0]) ** 2 + (s[1] - c[1]) ** 2 + (s[2] - c[2]) ** 2
        if (d < bestD) {
          bestD = d
          best = j
        }
      })
      return best
    })
    centres = centres.map((c, j) => {
      const members = samples.filter((_, i) => labels[i] === j)
      if (members.length === 0) return c
      return [0, 1, 2].map((ch) => members.reduce((sum, m) => sum + m[ch], 0) / members.length)
    })
  }
  const counts = centres.map((_, j) => labels.filter((label) => label === j).length)
  return centres
    .map((c, j) => ({ hex: `#${hex2(c[0])}${hex2(c[1])}${hex2(c[2])}`, share: counts[j] / samples.length }))
    .filter((colour) => colour.share > 0.01)
    .sort((a, b) => b.share - a.share)
}
