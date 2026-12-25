import type { PaperKind } from '../../paper/paper'
import type { RasterImage } from '../image/raster'

/**
 * A photo as ink, by the way each paper is printed. Lengths are units of 1/1200 of the page's short side, like the
 * papers' own. The photo is read once per unit, and the plates are written at `FINE` pixels a unit.
 */
export const FINE = 2

/** Ways to print that belong to no paper: the photo in the page's own colours, grain alone, a worn hard plate, and one line wound over it all. */
export const OWN_METHODS = ['duotone', 'stipple', 'grit', 'spiral'] as const
export type PrintMethod = PaperKind | (typeof OWN_METHODS)[number]

/** Where the photo stands: the photo pixel at unit (x, y) is `(x - this.x) / s`. */
export interface Stand {
  x: number
  y: number
  s: number
}

export interface PrintSettings {
  method: PrintMethod
  /** Only the subject is printed. */
  subject: boolean
  /** Pixels a unit the photo is read at, up to 1: a small preview needs no more than it shows. */
  detail: number
  /** -1 to 1: more ink above 0. */
  tone: number
  /** The camera moved while the photo was taken: how far, in units along x and y. */
  move?: [number, number]
  /** The size of the dots, the grain and the slips between plates, as a multiple. */
  cell: number
  seed: number
  /** The inks and the ground, 0 to 1 a channel. */
  ink: number[]
  ground: number[]
  /** The second drum's colour, where there is one. */
  second?: number[]
  /** The photo's darkest and lightest places (`photoEnds`), where only a part of it is printed; else they are the part's own. */
  ends?: [number, number]
}

export interface Plate {
  /** How much of each fine pixel the ink takes, 0 to 255. */
  cover: Uint8Array
  color: number[]
  /** A wash rather than dots or flats. */
  smooth?: boolean
}

const clamp = (value: number, low = 0, high = 1) => (value < low ? low : value > high ? high : value)
const LUMA = [0.3, 0.59, 0.11]
export const light = (color: ArrayLike<number>) => LUMA[0] * color[0] + LUMA[1] * color[1] + LUMA[2] * color[2]

/** `Float32Array.from` with a function walks an iterator and is several times slower. */
function mapped(from: Float32Array, to: (value: number, index: number) => number): Float32Array {
  const out = new Float32Array(from.length)
  for (let i = 0; i < from.length; i += 1) out[i] = to(from[i], i)
  return out
}

/** Three box blurs, close to a Gaussian of this sigma. */
function blur(from: Float32Array, width: number, height: number, sigma: number): Float32Array {
  const radius = Math.max(1, Math.round((Math.sqrt(4 * sigma * sigma + 1) - 1) / 2))
  let a = from.slice()
  let b = new Float32Array(from.length)
  const share = 1 / (2 * radius + 1)
  const run = (count: number, length: number, stride: number, step: number) => {
    for (let line = 0; line < count; line += 1) {
      const start = line * stride
      const end = start + (length - 1) * step
      let sum = a[start] * (radius + 1)
      for (let i = 1; i <= radius; i += 1) sum += a[Math.min(end, start + i * step)]
      for (let at = start; at <= end; at += step) {
        b[at] = sum * share
        sum += a[Math.min(end, at + (radius + 1) * step)] - a[Math.max(start, at - radius * step)]
      }
    }
    ;[a, b] = [b, a]
  }
  for (let pass = 0; pass < 3; pass += 1) {
    run(height, width, width, 1)
    run(width, height, 1, width)
  }
  return a
}

/** The mean along a line this long, centred on every place. At the sides the last value goes on. */
function drag(from: Float32Array, width: number, height: number, [dx, dy]: [number, number]): Float32Array {
  // The photo is walked in parallel lines at the angle, one step a column (a row, where it is steep), with a running sum.
  const steep = Math.abs(dy) > Math.abs(dx)
  const [length, lines] = steep ? [height, width] : [width, height]
  const lean = steep ? dx / dy : dy / dx
  const half = Math.max(1, Math.round(Math.abs(steep ? dy : dx) / 2))
  const aside = Int32Array.from({ length }, (_, step) => Math.round(step * lean))
  const last = aside[length - 1]
  const to = new Float32Array(from.length)
  const index = (step: number, line: number) => (steep ? step * width + line : line * width + step)
  const row = new Float32Array(length)
  for (let start = Math.min(0, -last); start < lines + Math.max(0, -last); start += 1) {
    for (let step = 0; step < length; step += 1) row[step] = from[index(step, clamp(start + aside[step], 0, lines - 1))]
    let sum = row[0] * (half + 1)
    for (let step = 1; step <= half; step += 1) sum += row[Math.min(length - 1, step)]
    for (let step = 0; step < length; step += 1) {
      const line = start + aside[step]
      if (line >= 0 && line < lines) to[index(step, line)] = Math.max(0, sum / (2 * half + 1))
      sum += row[Math.min(length - 1, step + half + 1)] - row[Math.max(0, step - half)]
    }
  }
  return to
}

/** How much of a moved photo stands still, as when a flash goes off at the end: the subject can still be made out. */
const STILL = 0.35

/** What the photo is at every unit: its light, how far its colour leans to the second ink, and whether it is there at all. */
function read(photo: RasterImage, width: number, height: number, stand: Stand, second: number[] | undefined) {
  const n = width * height
  const lightness = new Float32Array(n)
  const there = new Float32Array(n)
  const lean = second && new Float32Array(n)
  // A colour is a direction away from grey: red and blue less the light.
  const toward = second ? [second[0] - light(second), second[2] - light(second)] : [0, 0]
  const far = Math.hypot(toward[0], toward[1]) || 1
  // Several photo pixels to a unit are averaged, or they would come out as noise.
  const reach = Math.max(1, Math.round(1 / stand.s))
  const { data } = photo
  for (let y = 0; y < height; y += 1) {
    const top = (y + 0.5 - stand.y) / stand.s
    for (let x = 0; x < width; x += 1) {
      const left = (x + 0.5 - stand.x) / stand.s
      if (left < 0 || top < 0 || left >= photo.width || top >= photo.height) continue
      // Between pixels it is read smoothly, so an enlarged photo shows no squares.
      const fromX = left - reach / 2
      const fromY = top - reach / 2
      const x0 = Math.floor(fromX)
      const y0 = Math.floor(fromY)
      let r = 0
      let g = 0
      let b = 0
      let a = 0
      let weight = 0
      for (let j = 0; j <= reach; j += 1) for (let i = 0; i <= reach; i += 1) {
        const share = (i === 0 ? 1 - (fromX - x0) : i === reach ? fromX - x0 : 1) * (j === 0 ? 1 - (fromY - y0) : j === reach ? fromY - y0 : 1)
        if (share <= 0) continue
        const at = (clamp(y0 + j, 0, photo.height - 1) * photo.width + clamp(x0 + i, 0, photo.width - 1)) * 4
        const alpha = data[at + 3] * share
        r += data[at] * alpha
        g += data[at + 1] * alpha
        b += data[at + 2] * alpha
        a += alpha
        weight += share
      }
      if (!a) continue
      const index = y * width + x
      const l = (LUMA[0] * r + LUMA[1] * g + LUMA[2] * b) / a / 255
      lightness[index] = l
      there[index] = a / weight / 255
      if (!lean) continue
      const red = r / a / 255 - l
      const blue = b / a / 255 - l
      const along = (red * toward[0] + blue * toward[1]) / far
      const beside = Math.abs(red * toward[1] - blue * toward[0]) / far
      lean[index] = clamp((along - 0.6 * beside - 0.07) * 6)
    }
  }
  return { lightness, there, lean }
}

/** The light below which this share of the counted places lies. */
function shareBelow(values: Float32Array, counted: Float32Array, share: number): number {
  const bins = new Uint32Array(256)
  let total = 0
  for (let i = 0; i < values.length; i += 1) {
    if (counted[i] < 0.5) continue
    bins[Math.round(clamp(values[i]) * 255)] += 1
    total += 1
  }
  let sum = 0
  for (let bin = 0; bin < 256; bin += 1) {
    sum += bins[bin]
    if (sum > total * share) return bin / 255
  }
  return 1
}

/** The light of a photo's darkest and lightest places, less a hundredth at each end. */
export function photoEnds({ width, height, data }: RasterImage): [number, number] {
  const lightness = Float32Array.from({ length: width * height }, (_, i) => (LUMA[0] * data[i * 4] + LUMA[1] * data[i * 4 + 1] + LUMA[2] * data[i * 4 + 2]) / 255)
  const there = Float32Array.from({ length: width * height }, (_, i) => data[i * 4 + 3] / 255)
  return [shareBelow(lightness, there, 0.01), shareBelow(lightness, there, 0.99)]
}

/** Grain from the seed: whole-number hashes, the same everywhere. */
function speck(x: number, y: number, seed: number) {
  let h = Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1) ^ Math.imul(seed, 0x9e3779b1)
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b)
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

/**
 * Soft grain, spread about 1 around 0, with grains of a size in fine pixels. It is asked along rows, so the corners of
 * the grain it stands on are kept until the next one.
 */
function grains(size: number, seed: number) {
  let [i, j, top, topNext, foot, footNext] = [NaN, NaN, 0, 0, 0, 0]
  return (x: number, y: number) => {
    const column = Math.floor(x / size)
    const row = Math.floor(y / size)
    if (column !== i || row !== j) {
      const next = row === j && column === i + 1
      top = next ? topNext : speck(column, row, seed)
      foot = next ? footNext : speck(column, row + 1, seed)
      topNext = speck(column + 1, row, seed)
      footNext = speck(column + 1, row + 1, seed)
      i = column
      j = row
    }
    const fx = x / size - column
    const fy = y / size - row
    return ((top * (1 - fx) + topNext * fx) * (1 - fy) + (foot * (1 - fx) + footNext * fx) * fy - 0.5) * 5
  }
}

export function printPhoto(photo: RasterImage, width: number, height: number, stand: Stand, inside: ((x: number, y: number) => number) | undefined, settings: PrintSettings): Plate[] {
  const { method, tone, detail, seed, ink, ground, second } = settings
  const cell = settings.cell * detail
  const { lightness, there, lean } = read(photo, width, height, stand, second)
  if (inside) for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) if (there[y * width + x]) there[y * width + x] *= inside(x + 0.5, y + 0.5)
  // The photo's own darkest and lightest places are the ends, so a flat photo prints as strongly as a hard one.
  // On the pressed sheet the subject may be a small figure on much snow, so there even a small share counts.
  const end = method === 'cotton' ? 0.0005 : 0.01
  const dark = settings.ends?.[0] ?? shareBelow(lightness, there, end)
  const high = Math.min(1, Math.max(dark + 0.3, settings.ends?.[1] ?? shareBelow(lightness, there, 1 - end)))
  // A photo that is nearly all white has no dark end, so it prints next to nothing, not a slab of ink.
  const low = Math.min(dark, high - 0.3)
  const { move } = settings
  const moved = !!move && Math.hypot(...move) >= 2
  if (moved) {
    // Only what is there leaves a trail, so a cut-out does not drag in its backdrop.
    const shares = there.slice()
    const trail = drag(shares, width, height, move)
    for (let i = 0; i < there.length; i += 1) there[i] = STILL * shares[i] + (1 - STILL) * trail[i]
    for (const field of lean ? [lightness, lean] : [lightness]) {
      const dragged = drag(mapped(field, (value, i) => value * shares[i]), width, height, move)
      for (let i = 0; i < field.length; i += 1) if (there[i]) field[i] = (STILL * shares[i] * field[i] + (1 - STILL) * dragged[i]) / there[i]
    }
  }
  // On a dark ground the ink is the light: the picture never turns negative.
  // A receipt and a carbon copy turn any ink dark, and a black card prints the ink of a plain light page in its light.
  const plain = light(ground) > 0.5 && Math.max(...ground) - Math.min(...ground) < 0.12
  const onDark = method === 'thermal' || method === 'carbon' ? false : light(ink) > light(ground) || (method === 'black' && plain)
  const even = mapped(lightness, (value) => {
    const level = clamp((value - low) / (high - low))
    return onDark ? level : 1 - level
  })
  const more = 2 ** (-1.2 * tone)
  const wide = width * FINE
  const tall = height * FINE

  /** Writes a plate: a value of the photo at every fine pixel, read between the units it stands on. */
  const plate = (color: number[], of: Float32Array, ink: (value: number, x: number, y: number, index: number) => number, slip: [number, number] = [0, 0]): Plate => {
    const cover = new Uint8Array(wide * tall)
    const [dx, dy] = slip.map((by) => Math.round(by * cell * FINE))
    // Where a fine pixel lies between the units: the one before it, and how far it is on the way to the next.
    const places = (count: number, by: number, last: number) =>
      Float32Array.from({ length: count }, (_, at) => Math.min(last - 0.001, Math.max(0, (at - by + 0.5) / FINE - 0.5)))
    const [across, down] = [places(wide, dx, width - 1), places(tall, dy, height - 1)]
    for (let y = 0; y < tall; y += 1) {
      const j = Math.floor(down[y])
      const fy = down[y] - j
      for (let x = 0; x < wide; x += 1) {
        const i = Math.floor(across[x])
        const fx = across[x] - i
        const at = j * width + i
        const under = at + width
        const d = fx * fy
        const b = fx - d
        const c = fy - d
        const a = 1 - fx - c
        const here = there[at] * a + there[at + 1] * b + there[under] * c + there[under + 1] * d
        if (here <= 0) continue
        const value = of[at] * a + of[at + 1] * b + of[under] * c + of[under + 1] * d
        const index = (fy < 0.5 ? at : under) + (fx < 0.5 ? 0 : 1)
        // A trail is printed like any light tone, in smaller dots or fewer grains, not in thinner ink.
        cover[y * wide + x] = Math.round(moved ? 255 * clamp(ink(value * here, x, y, index)) : 255 * here * clamp(ink(value, x, y, index)))
      }
    }
    return { cover, color }
  }

  /**
   * A screen of round dots: how much of a fine pixel is ink where the photo asks for `share` of it. Below `bare` it
   * prints nothing, so a plain backdrop stays paper instead of a field of specks.
   */
  const screen = (size: number, degrees: number, bare = 0.07) => {
    const turn = (degrees * Math.PI) / 180
    const pitch = size * cell * FINE
    const [c, s] = [(Math.cos(turn) * Math.PI) / pitch, (Math.sin(turn) * Math.PI) / pitch]
    const edge = pitch * 0.55
    // Two waves across each other, from the angles of the column and of the row.
    const count = Math.max(wide, tall)
    const table = (wave: (value: number) => number, by: number) => Float64Array.from({ length: count }, (_, at) => wave(at * by))
    const cosC = table(Math.cos, c)
    const sinC = table(Math.sin, c)
    const cosS = table(Math.cos, s)
    const sinS = table(Math.sin, s)
    return (asked: number, x: number, y: number) => {
      const share = (asked - bare) / (1 - bare)
      if (share <= 0) return 0
      const threshold = 0.5 + 0.25 * (cosC[x] * cosS[y] - sinC[x] * sinS[y] + cosC[y] * cosS[x] + sinC[y] * sinS[x])
      return clamp((share * 1.04 - 0.02 - threshold) * edge + 0.5)
    }
  }
  const soft = (field: Float32Array, sigma: number) => blur(field, width, height, sigma * detail)
  /** The least ink of a cut-out: less where it is only a trail. */
  const floor = (least: number, index: number) => (moved ? least * there[index] : least)
  const toned = (power: number) => mapped(even, (value) => value ** (power * more))

  switch (method) {
    case 'riso': {
      const [first, other] = [screen(6.5, 45), screen(6.5, 75)]
      const ink1 = soft(toned(1.25), 0.8)
      if (!lean) return [plate(ink, ink1, (value, x, y) => first(value, x, y))]
      const warm = soft(lean, 1.5)
      return [
        plate(ink, ink1, (value, x, y, index) => first(value, x, y) * (1 - 0.75 * warm[index])),
        plate(second!, warm, (value, x, y, index) => other(value * (0.5 + 0.45 * even[index]), x, y), [2, -2]),
      ]
    }
    case 'xuan':
    case 'gold': {
      // No dots: a wash. A cut-out keeps a body of ink, so its light places do not open onto the sheet.
      const body = settings.subject ? 0.42 : 0
      return [{ ...plate(ink, soft(toned(1.2), 0.7), (value, _x, _y, index) => floor(body, index) + (0.97 - body) * Math.max(0, value - 0.06) / 0.94), smooth: true }]
    }
    case 'map': {
      // Flat separations, one ink each, from the light one that lies over all the others to the darkest.
      const levels = soft(even, 3 * settings.cell)
      const parts = 5
      return Array.from({ length: parts }, (_, i) => {
        const from = ((i + 0.6) / (parts + 0.4)) ** (1 / more)
        const mix = ((i + 1) / parts) ** 0.85
        return plate(
          ink.map((value, c) => ground[c] + (value - ground[c]) * mix),
          levels,
          (value) => (value - from) * 70 + 0.5,
          [i % 2, -(i % 3)],
        )
      })
    }
    case 'newsprint': {
      // The palest fifth prints nothing at all, so the picture stands on bare paper.
      const dots = screen(7, 45)
      const ink1 = toned(1.1)
      const near = soft(ink1, 2)
      return [plate(ink, soft(mapped(ink1, (value, i) => (near[i] < 0.17 ? 0 : value)), 0.8), dots)]
    }
    case 'copier': {
      // Toner or none. The line between them follows the light around it, so a dark corner keeps its shapes.
      const around = soft(even, 45)
      const grain = grains(1.5 * cell * FINE, seed)
      return [
        plate(ink, soft(even, 0.6), (value, x, y, index) => {
          const line = 0.52 - 0.22 * tone + 0.3 * (around[index] - 0.5)
          // Grain reaches 2.5 either way: where not even that would turn the place, none is drawn.
          const plain = value - line
          return plain < -0.36 ? 0 : plain > 0.42 ? 1 : (plain + 0.11 * grain(x, y)) * 4.5 + 0.35
        }),
      ]
    }
    case 'cotton': {
      // The sheet is the ground. Of a whole photo only the stronger half is printed, or its backdrop would grey the paper.
      const drawn = soft(mapped(even, (value) => (settings.subject ? 0.12 + 0.86 * value ** (1.2 * more) : clamp((value - 0.45) / 0.5) ** more)), 0.5)
      if (!lean) return [{ ...plate(ink, drawn, (value) => value), smooth: true }]
      const warm = soft(lean, 0.7)
      return [
        { ...plate(ink, drawn, (value, _x, _y, index) => value * (1 - warm[index] * 0.8)), smooth: true },
        { ...plate(second!, warm, (value, _x, _y, index) => value * (0.6 + 0.35 * even[index])), smooth: true },
      ]
    }
    case 'black':
    case 'paste': {
      const dots = screen(5.5, 30, onDark ? 0.16 : 0.07)
      return [plate(ink, soft(toned(onDark ? 0.9 : 1.15), 0.7), dots)]
    }
    case 'board':
    case 'screen': {
      // A flat cut-out in the dark plate: dots only where the light falls on it.
      const dots = screen(5, 45)
      return [plate(ink, soft(toned(0.85), 0.7), (value, x, y) => (value > 0.88 ? 1 : dots(clamp((value - 0.12) * 1.3), x, y)))]
    }
    case 'laid': {
      // An engraver's lines: they swell where the photo is dark and break off where it is light.
      const pitch = 6.5 * cell * FINE
      return [
        plate(ink, soft(toned(1.05), 0.9), (value, x, y) => {
          if (value < 0.1) return 0
          const from = y / pitch + 0.35 * Math.sin(x / pitch / 7)
          return ((0.06 + 0.86 * value) / 2 - Math.abs(from - Math.floor(from) - 0.5)) * pitch + 0.5
        }),
      ]
    }
    case 'corrugated':
      // A rubber plate on a box holds only coarse dots.
      return [plate(ink, soft(toned(1.1), 1.2), screen(10, 45, 0.12))]
    case 'form':
      // Pins strike on a square grid.
      return [plate(ink, soft(toned(1.05), 0.8), screen(5, 0, 0.1))]
    case 'duotone': {
      // A film's grain, which also hides the steps of a plate.
      const grain = grains(1.2 * cell * FINE, seed)
      const tones = soft(toned(1.05), 0.4)
      const grained = (value: number, x: number, y: number) => value + 0.045 * grain(x, y) * Math.min(1, value * 6)
      if (!second) return [plate(ink, tones, grained)]
      if (!settings.subject) {
        // Over a whole page a strong second colour looks like a heat map: the ink carries the photo and the second only tints it.
        const clean = (value: number, x: number, y: number) => (grained(value, x, y) - 0.07) / 0.93
        return [plate(second, tones, (value, x, y) => 0.4 * clamp(1.6 * clean(value, x, y))), plate(ink, tones, clean)]
      }
      // A subject alone goes from the ground through the second colour to the ink.
      return [
        plate(second, tones, (value, x, y) => grained(value, x, y) / 0.55),
        plate(ink, tones, (value, x, y) => (grained(value, x, y) - 0.4) / 0.6),
      ]
    }
    case 'stipple': {
      // Grains of one size, thrown: the darker the photo, the more of them.
      const size = Math.max(1, 1.6 * cell * FINE)
      // A cut-out keeps some grains where it is light, or a pale hand would be gone.
      const least = settings.subject ? 0.22 : 0
      return [plate(ink, soft(toned(1.25), 0.6), (value, x, y, index) => {
        const share = floor(least, index) + (1 - least) * value
        return share > 0.04 && speck(Math.floor(x / size), Math.floor(y / size), seed) < share ? 1 : 0
      })]
    }
    case 'grit': {
      // A photo pushed to flat ink and bare paper, as on a cheap two-colour poster. What lies between breaks up into clumps of
      // grain, the line follows the light around it so that folds and faces stay, and the flat ink has pinholes from a dirty plate.
      const size = 1.3 * cell * FINE
      const [fine, coarse] = [grains(size, seed), grains(size * 3.1, seed + 7)]
      const around = soft(even, 26)
      return [
        plate(ink, soft(even, 0.7), (value, x, y, index) => {
          const own = value - around[index]
          const from = 0.55 * (value - 0.5) + 1.15 * own + 0.2 * tone
          const breaks = 1 - 0.75 * Math.abs(2 * value - 1)
          // Grain reaches 2.5 either way: where not even that would turn the place, none is drawn.
          if (from + 0.3125 * breaks < -0.072) return 0
          const hole = value > 0.5 && speck(Math.floor(x / size / 1.4), Math.floor(y / size / 1.4), seed + 13) < 0.006 ? 1 : 0
          if (!hole && from - 0.3125 * breaks > 0.072) return 1
          const broken = (0.075 * fine(x, y) + 0.05 * coarse(x, y)) * breaks
          return (from + broken) * 7 + 0.5 - hole * 6
        }),
      ]
    }
    case 'spiral': {
      // One line, wound from the middle of the picture's weight to the corners: thin where little ink is asked for, but never broken off.
      const pitch = 12 * cell * FINE
      // Read as softly as the line is wide, or the photo's texture would tear its edge.
      const tones = soft(toned(1.1), Math.max(1.2, 1.9 * settings.cell))
      let [sum, left, top] = [0, 0, 0]
      for (let i = 0; i < tones.length; i += 1) {
        // Without the tone, so more ink makes the line thicker and does not move it.
        const weight = even[i] * there[i]
        sum += weight
        left += weight * (i % width)
        top += weight * Math.floor(i / width)
      }
      const [cx, cy] = sum ? [(left / sum) * FINE, (top / sum) * FINE] : [wide / 2, tall / 2]
      const least = settings.subject ? 0.24 : 0.1
      // Two fine pixels of paper stay between the turns.
      const most = Math.min(0.94, 1 - 2 / pitch)
      return [plate(ink, tones, (value, x, y, index) => {
        const turns = Math.hypot(x - cx, y - cy) / pitch - Math.atan2(y - cy, x - cx) / (2 * Math.PI)
        const low = floor(least, index)
        return ((low + (most - low) * value) / 2 - Math.abs(turns - Math.floor(turns) - 0.5)) * pitch + 0.5
      })]
    }
    case 'pearl':
      return [plate(ink, soft(toned(1.05), 0.5), screen(4.5, 45))]
    case 'thermal':
    case 'carbon':
      // The paper makes its own dots or grain, so it is given plain tones.
      return [{ ...plate(ink, soft(toned(1.15), 0.5), (value) => (value - 0.06) / 0.94), smooth: true }]
    case 'blueprint': {
      // What is printed turns white on this paper, so the photo's light is printed and it comes out the right way round.
      const lit = soft(mapped(even, (value) => (onDark ? value : 1 - value) ** (1.6 * more)), 0.5)
      return [{ ...plate(ink, lit, (value) => 0.96 * value), smooth: true }]
    }
  }
}
