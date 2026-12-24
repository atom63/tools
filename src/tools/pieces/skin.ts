import { LIGHT } from '../../surface/surface'
import { plate, sample } from './plates'
import { clamp, hash, noise, shading, smooth, type Pixels } from './relief'

/* The surfaces of a sticker and of a translucent sheet, as pixels that lie over their flat colours. */

/** How much of a plate's side the diagonal of a piece takes: turned any way, the piece stays on the plate. */
const TAKEN = 0.98

/** Reads a plate over a box of `w` by `h` px, turned so that its light still comes from where the page's does. */
function laid(name: string, w: number, h: number, fine: number, light: number, each: (at: number, x: number, y: number, seen: Float32Array) => void) {
  const from = plate(name, [[128, 0, 128]])
  const [wide, high] = [Math.max(2, Math.round(w * fine)), Math.max(2, Math.round(h * fine))]
  const turn = LIGHT - light
  const [c, s] = [Math.cos(turn), Math.sin(turn)]
  const scale = (TAKEN * Math.min(from.width, from.height)) / Math.hypot(w, h)
  const seen = new Float32Array(3)
  for (let at = 0; at < wide * high; at++) {
    const [x, y] = [((at % wide) + 0.5) / fine, (Math.floor(at / wide) + 0.5) / fine]
    const [dx, dy] = [(x - w / 2) * scale, (y - h / 2) * scale]
    sample(from, from.width / 2 + c * dx - s * dy, from.height / 2 + s * dx + c * dy, scale / fine, seen)
    each(at, x, y, seen)
  }
  return { wide, high }
}

/** The light on a sticker's face, `gloss` 0–1. `light` is where it comes from, radians, as the sticker lies. */
export function vinylLight(w: number, h: number, fine: number, gloss: number, light = LIGHT): Pixels {
  const tones = new Float32Array(Math.max(2, Math.round(w * fine)) * Math.max(2, Math.round(h * fine)))
  const { wide, high } = laid('vinyl', w, h, fine, light, (at, x, y, [shade, shine]) => {
    tones[at] = 1.15 * (shade - 0.5) + gloss * 1.25 * shine + 0.012 * noise(x / 0.8, y / 0.8, 7)
  })
  return shading(tones, wide, high)
}

/** Holographic foil. */
export function foil(w: number, h: number, fine: number, light = LIGHT): Pixels {
  const data = new Uint8Array(Math.max(2, Math.round(w * fine)) * Math.max(2, Math.round(h * fine)) * 4)
  const { wide, high } = laid('foil', w, h, fine, light, (at, _x, _y, seen) => {
    for (let c = 0; c < 3; c++) data[at * 4 + c] = Math.round(seen[c] * 255)
    data[at * 4 + 3] = 255
  })
  return { width: wide, height: high, data }
}

/** Lengths of a sheet of tracing paper are for one 1600 px wide; its pictures are smooth, so they are this many times smaller. */
const VELLUM_FINE = 0.4
/** Half a plate's span of slope, and how far the lamp is up. */
const SLOPE = 0.125

export interface Vellum {
  /** The milk of the paper in its own colour, by how far it stands off the page. Under the print. */
  body: Pixels
  /** The light on it, over the print. */
  light: Pixels
  /** White where it stands off, and so what is under it is blurred more. */
  off: Pixels
}

/**
 * Tracing paper of `w` by `h` px. Where it rests on the page it is clearest; where it stands off it turns milky, and a
 * fold leaves the fibres white. `cover` is how much it hides, 0 to 1.
 */
export function vellum(w: number, h: number, cover: number, stock: [number, number, number], light = LIGHT): Vellum {
  const from = plate('vellum', [[128, 128, 40], [0, 0, 0]])
  const half = from.height / 2
  const [wide, high] = [Math.round(w * VELLUM_FINE), Math.round(h * VELLUM_FINE)]
  const [scaleX, scaleY] = [from.width / wide, half / high]
  const [lx, ly] = [Math.cos(light), Math.sin(light)]
  const tones = new Float32Array(wide * high)
  const [body, off] = [new Uint8Array(wide * high * 4), new Uint8Array(wide * high * 4)]
  const [seen, white] = [new Float32Array(3), new Float32Array(3)]
  for (let at = 0; at < wide * high; at++) {
    const [i, j] = [at % wide, Math.floor(at / wide)]
    sample(from, (i + 0.5) * scaleX, (j + 0.5) * scaleY, 1, seen, [0, half])
    sample(from, (i + 0.5) * scaleX, half + (j + 0.5) * scaleY, 1, white, [half, from.height])
    // Slope towards the light: a sheet that falls away from it is in shade, as heights rise against it.
    const lean = -((seen[0] - 0.5) * lx + (seen[1] - 0.5) * ly) * 2 * SLOPE
    const [x, y] = [(i + 0.5) / wide - 0.5, (j + 0.5) / high - 0.5]
    const stands = seen[2]
    // A long soft lamp lies in the satin of the paper; its edge wanders with every wave of the sheet.
    const glare = Math.exp(-(((lean + 0.055 * (x * lx + y * ly) - 0.012) / 0.02) ** 2))
    tones[at] = 1.5 * lean + 0.07 * glare - 0.02
    const milk = clamp(cover * (0.80 + 0.62 * smooth(0, 0.75, stands)) + 0.5 * white[0], 0, 0.97)
    for (let c = 0; c < 3; c++) body[at * 4 + c] = stock[c]
    body[at * 4 + 3] = Math.round(milk * 255)
    off.fill(Math.round(255 * smooth(0.03, 0.5, stands)), at * 4, at * 4 + 3)
    off[at * 4 + 3] = 255
  }
  return { body: { width: wide, height: high, data: body }, light: shading(tones, wide, high), off: { width: wide, height: high, data: off } }
}

/**
 * The fibre of the paper as a tile of `side` px that joins itself on every side: a felt of long threads and clouds of
 * pulp, as relief under the page's light, so the sheet has a tooth and is not a veil of one colour.
 */
export function pulp(side: number): Pixels {
  const high = new Float32Array(side * side)
  // Noise whose cells divide the tile, wrapped round its edges.
  const wrapped = (x: number, y: number, cells: number, salt: number) => {
    const [u, v] = [(x / side) * cells, (y / side) * cells]
    const [i, j] = [Math.floor(u), Math.floor(v)]
    const [fx, fy] = [u - i, v - j].map((t) => t * t * (3 - 2 * t))
    const at = (a: number, b: number) => hash((i + a) % cells, (j + b) % cells, salt)
    return ((at(0, 0) * (1 - fx) + at(1, 0) * fx) * (1 - fy) + (at(0, 1) * (1 - fx) + at(1, 1) * fx) * fy) * 2 - 1
  }
  const place = (x: number, y: number) => (((Math.round(y) % side) + side) % side) * side + (((Math.round(x) % side) + side) % side)
  for (let at = 0; at < high.length; at++) {
    const [x, y] = [at % side, Math.floor(at / side)]
    high[at] = 0.55 * wrapped(x, y, side / 8, 32) + 0.6 * wrapped(x, y, side / 4, 33) + 0.7 * wrapped(x, y, side / 2, 36)
  }
  // Threads: thin, bent, every way, one over the other.
  for (let k = 0; k < (side * side) / 90; k++) {
    const r = (salt: number) => hash(k, salt, 35)
    let [x, y, turn] = [r(1) * side, r(2) * side, r(3) * 2 * Math.PI]
    const [thick, bend, long] = [0.35 + 0.75 * r(5) ** 2, (r(7) - 0.5) * 0.1, 8 + 34 * r(6)]
    for (let step = 0; step < long; step++) {
      high[place(x, y)] += thick * Math.min(1, step / 4, (long - step) / 4)
      x += Math.cos(turn)
      y += Math.sin(turn)
      turn += bend
    }
  }
  const [lx, ly] = [Math.cos(LIGHT), Math.sin(LIGHT)]
  const tones = high.map((_, at) => {
    const [x, y] = [at % side, Math.floor(at / side)]
    const [across, down] = [high[place(x + 1, y)] - high[place(x - 1, y)], high[place(x, y + 1)] - high[place(x, y - 1)]]
    // The slope takes the light; where more pulp lies the sheet lets less through.
    return clamp(0.038 * -(across * lx + down * ly) + 0.03 * high[at] - 0.035 + 0.03 * wrapped(x, y, side / 32, 31), -0.4, 0.4)
  })
  return shading(tones, side, side)
}
