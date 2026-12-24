import { decode as decodeJpeg } from 'jpeg-js'

/** RGBA pixels, row-major, 4 bytes per pixel. */
export interface RasterImage {
  width: number
  height: number
  data: Uint8ClampedArray
}

/**
 * Decodes a baseline JPEG in pure JS. Used for bundled samples so the decoded pixels
 * (and therefore masks and SVG output) are identical in Node and every browser.
 */
export function decodeJpegBytes(bytes: ArrayBuffer): RasterImage {
  const decoded = decodeJpeg(new Uint8Array(bytes), { useTArray: true, formatAsRGBA: true })
  return { width: decoded.width, height: decoded.height, data: new Uint8ClampedArray(decoded.data.buffer, decoded.data.byteOffset, decoded.data.byteLength) }
}

/** Area-average downscale so the long side is at most `maxSide`. Returns the input when already small enough. */
export function downscale(image: RasterImage, maxSide: number): RasterImage {
  const scale = maxSide / Math.max(image.width, image.height)
  if (scale >= 1) return image
  const width = Math.max(1, Math.round(image.width * scale))
  const height = Math.max(1, Math.round(image.height * scale))
  const out = new Uint8ClampedArray(width * height * 4)
  const sx = image.width / width
  const sy = image.height / height
  for (let y = 0; y < height; y += 1) {
    const y0 = Math.floor(y * sy)
    const y1 = Math.max(y0 + 1, Math.floor((y + 1) * sy))
    for (let x = 0; x < width; x += 1) {
      const x0 = Math.floor(x * sx)
      const x1 = Math.max(x0 + 1, Math.floor((x + 1) * sx))
      let r = 0
      let g = 0
      let b = 0
      let a = 0
      for (let yy = y0; yy < y1; yy += 1) {
        let i = (yy * image.width + x0) * 4
        for (let xx = x0; xx < x1; xx += 1, i += 4) {
          r += image.data[i]
          g += image.data[i + 1]
          b += image.data[i + 2]
          a += image.data[i + 3]
        }
      }
      const n = (y1 - y0) * (x1 - x0)
      const o = (y * width + x) * 4
      out[o] = Math.round(r / n)
      out[o + 1] = Math.round(g / n)
      out[o + 2] = Math.round(b / n)
      out[o + 3] = Math.round(a / n)
    }
  }
  return { width, height, data: out }
}

export function bytesToBase64(bytes: Uint8Array) {
  let binary = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk))
  }
  return btoa(binary)
}

/** FNV-1a over a sparse sample of the pixels plus dimensions: a stable key for uploaded images. */
export function rasterFingerprint(image: RasterImage) {
  let hash = 0x811c9dc5
  const mix = (value: number) => {
    hash ^= value & 0xff
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  mix(image.width)
  mix(image.width >> 8)
  mix(image.height)
  mix(image.height >> 8)
  const step = Math.max(1, Math.floor(image.data.length / 4 / 65536)) * 4
  for (let i = 0; i < image.data.length; i += step) {
    mix(image.data[i])
    mix(image.data[i + 1])
    mix(image.data[i + 2])
    mix(image.data[i + 3])
  }
  return hash.toString(16).padStart(8, '0')
}
