import type { ResolvedSubject } from '../mask'

export type ImageFilter = 'photo' | 'dither' | 'pixel' | 'halftone'

/** Cell size of each filter, in label units (canvas px per unit is about 1.6 on a 1600 px sheet). */
export const FILTER_CELL: Record<Exclude<ImageFilter, 'photo'>, number> = { dither: 3, pixel: 14, halftone: 9 }

function fmt(value: number, digits = 2) {
  return Number(value.toFixed(digits)).toString()
}

const BAYER8 = [0, 32, 8, 40, 2, 34, 10, 42, 48, 16, 56, 24, 50, 18, 58, 26, 12, 44, 4, 36, 14, 46, 6, 38, 60, 28, 52, 20, 62, 30, 54, 22, 3, 35, 11, 43, 1, 33, 9, 41, 51, 19, 59, 27, 49, 17, 57, 25, 15, 47, 7, 39, 13, 45, 5, 37, 63, 31, 55, 23, 61, 29, 53, 21].map((v) => (v + 0.5) / 64)

function luminance(hex: string) {
  const n = parseInt(hex.replace('#', '').slice(0, 6), 16)
  return (0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255
}

const hex2 = (v: number) => Math.round(v).toString(16).padStart(2, '0')

/**
 * Redraws the subject cut-out as a print-like surface instead of the photo: a 1-bit ordered
 * dither, a mosaic of flat pixels in the photo's colours, or halftone dots. Cells are sampled
 * from the full-resolution pixels and kept inside the silhouette, so the result is plain SVG
 * (paths and rects), identical in Node, workers and the browser.
 *
 * `place` maps image (href) pixels to the target frame, as the photo's own transform does;
 * `cell` is the cell size in that frame.
 */
export function renderFilteredSubject(subject: ResolvedSubject, place: { x: number; y: number; s: number }, filter: Exclude<ImageFilter, 'photo'>, cell: number, palette: { background: string; ink: string }) {
  const { pixels } = subject.image
  const k = subject.scale
  const { bbox } = subject.mask
  const x0 = place.x + bbox.x * k * place.s
  const y0 = place.y + bbox.y * k * place.s
  const cols = Math.ceil((bbox.w * k * place.s) / cell)
  const rows = Math.ceil((bbox.h * k * place.s) / cell)
  // Contrast against the ground: on a light ground dark pixels take ink, on a dark ground light ones do.
  const ground = luminance(palette.background)
  const sample = (cx: number, cy: number) => {
    const hx = Math.min(pixels.width - 1, Math.max(0, Math.round((cx - place.x) / place.s)))
    const hy = Math.min(pixels.height - 1, Math.max(0, Math.round((cy - place.y) / place.s)))
    const i = (hy * pixels.width + hx) * 4
    return [pixels.data[i], pixels.data[i + 1], pixels.data[i + 2]]
  }
  // Mean colour of a cell from a 3 × 3 grid of samples.
  const mean = (cx: number, cy: number, size: number) => {
    let r = 0
    let g = 0
    let b = 0
    for (let j = 0; j < 3; j += 1) {
      for (let i = 0; i < 3; i += 1) {
        const [sr, sg, sb] = sample(cx + ((i - 1) * size) / 3, cy + ((j - 1) * size) / 3)
        r += sr
        g += sg
        b += sb
      }
    }
    return [r / 9, g / 9, b / 9]
  }
  const inside = (gx: number, gy: number) => {
    const mx0 = (gx - place.x) / place.s / k
    const my0 = (gy - place.y) / place.s / k
    const size = cell / place.s / k
    return subject.coverage(mx0, my0, mx0 + size, my0 + size)
  }

  if (filter === 'pixel') {
    // Flat blocks; neighbouring cells of one colour merge into a run, colours quantised to 4 bits.
    const runs: string[] = []
    for (let r = 0; r < rows; r += 1) {
      let run: { start: number; fill: string } | undefined
      const flush = (end: number) => {
        if (run) runs.push(`<rect x="${fmt(x0 + run.start * cell)}" y="${fmt(y0 + r * cell)}" width="${fmt((end - run.start) * cell + 0.4)}" height="${fmt(cell + 0.4)}" fill="${run.fill}" />`)
        run = undefined
      }
      for (let c = 0; c <= cols; c += 1) {
        let fill: string | undefined
        if (c < cols) {
          const gx = x0 + c * cell
          const gy = y0 + r * cell
          if (inside(gx, gy) >= 0.5) {
            const [cr, cg, cb] = mean(gx + cell / 2, gy + cell / 2, cell)
            fill = `#${[cr, cg, cb].map((v) => hex2(Math.round(v / 17) * 17)).join('')}`
          }
        }
        if (run && run.fill !== fill) flush(c)
        if (fill && !run) run = { start: c, fill }
      }
    }
    return { svg: `<g shape-rendering="crispEdges">${runs.join('')}</g>`, cells: runs.length }
  }

  let d = ''
  let marks = 0
  for (let r = 0; r < rows; r += 1) {
    let start = -1
    for (let c = 0; c <= cols; c += 1) {
      let on = false
      if (c < cols) {
        const gx = x0 + c * cell
        const gy = y0 + r * cell
        const cover = inside(gx, gy)
        if (cover > 0.35) {
          const [cr, cg, cb] = filter === 'dither' ? sample(gx + cell / 2, gy + cell / 2) : mean(gx + cell / 2, gy + cell / 2, cell)
          const luma = (0.2126 * cr + 0.7152 * cg + 0.0722 * cb) / 255
          // Tone 0..1 as ink coverage; a slight curve keeps mid-tones open.
          const tone = Math.min(1, Math.pow(Math.abs(luma - ground) * 1.15, 0.9))
          if (filter === 'dither') {
            on = tone > BAYER8[(r % 8) * 8 + (c % 8)]
          } else if (tone > 0.04) {
            const radius = Math.sqrt(tone) * cell * 0.6
            const cx = gx + cell / 2
            const cy = gy + cell / 2
            d += `M${fmt(cx - radius)} ${fmt(cy)}a${fmt(radius)} ${fmt(radius)} 0 1 0 ${fmt(radius * 2)} 0a${fmt(radius)} ${fmt(radius)} 0 1 0 ${fmt(-radius * 2)} 0Z`
            marks += 1
          }
        }
      }
      // Dither: horizontal runs of ink cells become one rectangle.
      if (filter === 'dither') {
        if (on && start < 0) start = c
        if (!on && start >= 0) {
          d += `M${fmt(x0 + start * cell)} ${fmt(y0 + r * cell)}h${fmt((c - start) * cell)}v${fmt(cell)}h${fmt(-(c - start) * cell)}Z`
          marks += 1
          start = -1
        }
      }
    }
  }
  return { svg: `<path d="${d}" fill="${palette.ink}"${filter === 'dither' ? ' shape-rendering="crispEdges"' : ''} />`, cells: marks }
}
