import type { PaletteAxis } from '../../engine/types'
import type { ResolvedSubject } from '../mask'

export type Rgb = [number, number, number]

export function hexToRgb(hex: string): Rgb {
  const value = hex.replace('#', '')
  const full = value.length === 3 ? Array.from(value, (c) => c + c).join('') : value.slice(0, 6)
  return [parseInt(full.slice(0, 2), 16), parseInt(full.slice(2, 4), 16), parseInt(full.slice(4, 6), 16)]
}

export function rgbToHex([r, g, b]: Rgb) {
  return `#${[r, g, b].map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('').toUpperCase()}`
}

function luminance([r, g, b]: Rgb) {
  const lin = (c: number) => {
    const v = c / 255
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
}

export function contrast(a: string, b: string) {
  const la = luminance(hexToRgb(a))
  const lb = luminance(hexToRgb(b))
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
}

export function mix(a: string, b: string, t: number) {
  const x = hexToRgb(a)
  const y = hexToRgb(b)
  return rgbToHex([x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t, x[2] + (y[2] - x[2]) * t])
}

/** Pushes a colour's saturation up around its own grey, like a sign painted from the photo. */
function enrich([r, g, b]: Rgb, amount: number): Rgb {
  const grey = (r + g + b) / 3
  return [grey + (r - grey) * amount, grey + (g - grey) * amount, grey + (b - grey) * amount]
}

/**
 * The subject's main colours: k-means (k = 5) over the pixels inside the mask, seeded at
 * luminance quantiles so the result is the same on every run. Returns hex, darkest first.
 */
export function subjectColours(subject: ResolvedSubject, k = 5): string[] {
  // A resolved subject is one cached object per image and mask settings, so its colours are kept on it.
  const key = `${k}`
  let byK = colourMemo.get(subject)
  if (!byK) {
    byK = new Map()
    colourMemo.set(subject, byK)
  }
  const hit = byK.get(key)
  if (hit) return hit.slice()
  const colours = measureSubjectColours(subject, k)
  byK.set(key, colours)
  return colours.slice()
}

const colourMemo = new WeakMap<ResolvedSubject, Map<string, string[]>>()

function measureSubjectColours(subject: ResolvedSubject, k: number): string[] {
  const { mask, image } = subject
  const pixels = image.analysis
  const points: Rgb[] = []
  const stride = Math.max(1, Math.floor(Math.sqrt((mask.width * mask.height) / 9000)))
  for (let y = 0; y < mask.height; y += stride) {
    for (let x = 0; x < mask.width; x += stride) {
      if (mask.alpha[y * mask.width + x] < 0.7) continue
      // The mask and the analysis image share a grid.
      const px = Math.min(pixels.width - 1, Math.round((x * pixels.width) / mask.width))
      const py = Math.min(pixels.height - 1, Math.round((y * pixels.height) / mask.height))
      const i = (py * pixels.width + px) * 4
      points.push([pixels.data[i], pixels.data[i + 1], pixels.data[i + 2]])
    }
  }
  if (points.length < k) return []
  const sorted = [...points].sort((a, b) => luminance(a) - luminance(b))
  let centres: Rgb[] = Array.from({ length: k }, (_, i) => [...sorted[Math.floor(((i + 0.5) / k) * sorted.length)]] as Rgb)
  const counts = new Array<number>(k).fill(0)
  for (let iteration = 0; iteration < 10; iteration += 1) {
    const sums = centres.map(() => [0, 0, 0])
    counts.fill(0)
    for (const p of points) {
      let best = 0
      let bestD = Infinity
      centres.forEach((c, j) => {
        const d = (p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2 + (p[2] - c[2]) ** 2
        if (d < bestD) {
          bestD = d
          best = j
        }
      })
      sums[best][0] += p[0]
      sums[best][1] += p[1]
      sums[best][2] += p[2]
      counts[best] += 1
    }
    centres = centres.map((c, j) => (counts[j] > 0 ? [sums[j][0] / counts[j], sums[j][1] / counts[j], sums[j][2] / counts[j]] : c))
  }
  return centres
    .map((c, j) => ({ c, n: counts[j] }))
    .filter((entry) => entry.n > points.length * 0.03)
    .sort((a, b) => luminance(a.c) - luminance(b.c))
    .map((entry) => rgbToHex(enrich(entry.c, 1.35)))
}

/** Our own street-sign set: lacquer red, sign yellow, cobalt, shop green, chalk, ink, and a faded pink. */
export const STREET_COLOURS = ['#C9301F', '#F1C02B', '#1F4C9C', '#1D7A48', '#EFEADF', '#161514', '#D9849A', '#E9772A']

export type ColourSource = 'photo' | 'street' | 'palette'

export interface SignColours {
  grounds: string[]
  dark: string
  light: string
}

/**
 * Sign grounds for a colour source. Photo colours get a darker and a lighter step each, so
 * a wall painted from a beige object still has its range; ink and paper join every set.
 */
export function signColours(source: ColourSource, roles: PaletteAxis['roles'], subject: ResolvedSubject | undefined): SignColours {
  const dark = contrast(roles.ink, '#FFFFFF') > contrast(roles.background, '#FFFFFF') ? roles.ink : roles.background
  const light = dark === roles.ink ? roles.background : roles.ink
  const darkInk = contrast(dark, '#FFFFFF') > 9 ? dark : '#141414'
  const lightPaper = contrast(light, '#000000') > 12 ? light : '#F4F1EA'
  if (source === 'street') return { grounds: STREET_COLOURS, dark: '#161514', light: '#F6F3EC' }
  if (source === 'photo' && subject) {
    const base = subjectColours(subject)
    if (base.length > 0) {
      const grounds = base.flatMap((colour) => [colour, mix(colour, '#000000', 0.38), mix(colour, '#FFFFFF', 0.42)])
      return { grounds: [...grounds, darkInk, lightPaper], dark: darkInk, light: lightPaper }
    }
  }
  const named = [roles.background, roles.ink, roles.accent, roles.secondary].filter((value): value is string => Boolean(value))
  const grounds = [...named, mix(roles.accent, roles.background, 0.45), mix(roles.secondary ?? roles.ink, roles.background, 0.5)]
  return { grounds, dark: darkInk, light: lightPaper }
}

/** Text colour for a ground: mostly ink or paper, sometimes another ground with enough contrast. */
export function textColour(ground: string, colours: SignColours, u: number) {
  const candidates = colours.grounds.filter((colour) => colour !== ground && contrast(colour, ground) >= 4.5)
  if (u > 0.82 && candidates.length > 0) return candidates[Math.floor(((u - 0.82) / 0.18) * candidates.length) % candidates.length]
  return contrast(colours.dark, ground) >= contrast(colours.light, ground) ? colours.dark : colours.light
}
