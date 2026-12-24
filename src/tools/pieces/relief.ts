/* What the pieces made of pixels share: noise that is the same in every engine, and light and shade as pixels. */

/** Whole-number hash of three numbers to 0–1. */
export function hash(x: number, y: number, salt: number) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(salt | 0, 1274126177)
  h = Math.imul(h ^ (h >>> 13), 1103515245)
  h = Math.imul(h ^ (h >>> 16), 1540483477)
  return ((h ^ (h >>> 15)) >>> 0) / 4294967295
}

/** Smooth noise, −1 to 1. */
export function noise(x: number, y: number, salt: number) {
  const x0 = Math.floor(x)
  const y0 = Math.floor(y)
  const fx = x - x0
  const fy = y - y0
  const u = fx * fx * (3 - 2 * fx)
  const v = fy * fy * (3 - 2 * fy)
  const top = hash(x0, y0, salt) * (1 - u) + hash(x0 + 1, y0, salt) * u
  const low = hash(x0, y0 + 1, salt) * (1 - u) + hash(x0 + 1, y0 + 1, salt) * u
  return (top * (1 - v) + low * v) * 2 - 1
}

export const clamp = (value: number, least = 0, most = 1) => Math.min(most, Math.max(least, value))
export const smooth = (from: number, to: number, value: number) => {
  const t = clamp((value - from) / (to - from))
  return t * t * (3 - 2 * t)
}

/** An RGBA picture under way. */
export interface Pixels {
  width: number
  height: number
  data: Uint8Array
}

/** Light and shade alone, to lie over a flat colour: white where `tones` is above nought, black where it is below. */
export function shading(tones: Float32Array, width: number, height: number): Pixels {
  const data = new Uint8Array(width * height * 4)
  for (let at = 0; at < tones.length; at++) {
    const white = tones[at] > 0 ? 255 : 0
    data.fill(white, at * 4, at * 4 + 3)
    data[at * 4 + 3] = Math.round(clamp(Math.abs(tones[at])) * 255)
  }
  return { width, height, data }
}
