import { zlibSync } from 'fflate'
import { bytesToBase64 } from '../image/raster'

const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})

function chunk(type: string, body: Uint8Array): Uint8Array {
  const out = new Uint8Array(body.length + 12)
  const view = new DataView(out.buffer)
  view.setUint32(0, body.length)
  for (let i = 0; i < 4; i += 1) out[4 + i] = type.charCodeAt(i)
  out.set(body, 8)
  let crc = 0xffffffff
  for (let i = 4; i < body.length + 8; i += 1) crc = CRC[(crc ^ out[i]) & 255] ^ (crc >>> 8)
  view.setUint32(body.length + 8, (crc ^ 0xffffffff) >>> 0)
  return out
}

function pngHref(chunks: Uint8Array[]): string {
  const parts = [Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10), ...chunks, chunk('IEND', new Uint8Array())]
  const file = new Uint8Array(parts.reduce((sum, { length }) => sum + length, 0))
  let at = 0
  for (const part of parts) {
    file.set(part, at)
    at += part.length
  }
  return `data:image/png;base64,${bytesToBase64(file)}`
}

/** RGBA pixels as a PNG data URL. */
export function rgbaHref({ width, height, data }: { width: number; height: number; data: Uint8Array }): string {
  const row = width * 4 + 1
  const pixels = new Uint8Array(row * height)
  // Each row from the one above it: soft pictures pack to about half of what they take plain.
  for (let y = 0; y < height; y += 1) {
    pixels[y * row] = 2
    for (let x = 0; x < width * 4; x += 1) pixels[y * row + 1 + x] = data[y * width * 4 + x] - (y ? data[(y - 1) * width * 4 + x] : 0)
  }
  const head = new Uint8Array(13)
  const view = new DataView(head.buffer)
  view.setUint32(0, width)
  view.setUint32(4, height)
  head.set([8, 6, 0, 0, 0], 8)
  return pngHref([chunk('IHDR', head), chunk('IDAT', zlibSync(pixels, { level: 6 }))])
}

/**
 * One ink on nothing, as a PNG data URL: `cover` says how much of each pixel it takes, 0 to 255. Four bits a pixel are
 * enough for the soft edge of a dot; a wash (`smooth`) needs eight, or it shows bands.
 */
export function plateHref(cover: Uint8Array, width: number, height: number, ink: string, smooth = false): string {
  const STEPS = smooth ? 255 : 15
  const row = (smooth ? width : Math.ceil(width / 2)) + 1
  const pixels = new Uint8Array(row * height)
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const value = cover[y * width + x]
      const step = smooth ? value : (value + 8) / 17 | 0
      if (smooth) pixels[y * row + 1 + x] = step
      else if (step) pixels[y * row + 1 + (x >> 1)] |= x & 1 ? step : step << 4
    }
  }
  const head = new Uint8Array(13)
  const view = new DataView(head.buffer)
  view.setUint32(0, width)
  view.setUint32(4, height)
  head.set([smooth ? 8 : 4, 3, 0, 0, 0], 8)
  const color = [1, 3, 5].map((at) => parseInt(ink.slice(at, at + 2), 16))
  return pngHref([
    chunk('IHDR', head),
    chunk('PLTE', Uint8Array.from({ length: (STEPS + 1) * 3 }, (_, i) => color[i % 3])),
    chunk('tRNS', Uint8Array.from({ length: STEPS + 1 }, (_, i) => Math.round((i * 255) / STEPS))),
    chunk('IDAT', zlibSync(pixels, { level: 4 })),
  ])
}
