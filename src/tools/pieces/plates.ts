import { decodeJpegBytes, type RasterImage } from '../image/raster'
import type { ToolAssetLoader } from '../types'
import { clamp } from './relief'

/*
 * Pictures of real-looking stuff, made for these tools: each was a sheet or a strip that Blender creased, pressed flat
 * and lit (scripts/materials). A plate is lit from the upper left, as everything on a page is.
 */

const plates = new Map<string, RasterImage>()
const loads = new Map<string, Promise<void>>()

/** Loads plates by name, once in a thread; undefined when they are all there. */
export function loadPlates(names: string[], loadAsset: ToolAssetLoader): Promise<void> | undefined {
  const missing = names.filter((name) => !plates.has(name))
  if (!missing.length) return undefined
  return Promise.all(
    missing.map((name) => {
      const load =
        loads.get(name) ??
        loadAsset(`materials/${name}.jpg`).then(
          (bytes) => void plates.set(name, decodeJpegBytes(bytes)),
          (error: unknown) => {
            loads.delete(name)
            throw error
          },
        )
      loads.set(name, load)
      return load
    }),
  ).then(() => undefined)
}

export const loadedPlate = (name: string) => plates.has(name)

/** A plate by its name; before it is loaded, one of flat colour in the given rows, so a piece can be drawn at once. */
export function plate(name: string, flat: [number, number, number][]): RasterImage {
  return plates.get(name) ?? { width: 1, height: flat.length, data: Uint8ClampedArray.from(flat.flatMap((colour) => [...colour, 255])) }
}

/** The mean colour of a plate round a point, over `reach` plate px a side; `rows` keeps to a band of it. */
export function sample({ width, height, data }: RasterImage, x: number, y: number, reach: number, out: Float32Array, rows: [number, number] = [0, height]) {
  // Two by two points of a bilinear read are enough: a plate is never much finer than what is drawn from it.
  const steps = reach > 1.2 ? Math.min(4, Math.ceil(reach)) : 1
  out.fill(0)
  for (let j = 0; j < steps; j++) {
    for (let i = 0; i < steps; i++) {
      const px = clamp(x + ((i + 0.5) / steps - 0.5) * reach - 0.5, 0, width - 1)
      const py = clamp(y + ((j + 0.5) / steps - 0.5) * reach - 0.5, rows[0], rows[1] - 1)
      const [x0, y0] = [Math.floor(px), Math.floor(py)]
      const [x1, y1] = [Math.min(width - 1, x0 + 1), Math.min(rows[1] - 1, y0 + 1)]
      const [fx, fy] = [px - x0, py - y0]
      for (let c = 0; c < 3; c++) {
        const top = data[(y0 * width + x0) * 4 + c] * (1 - fx) + data[(y0 * width + x1) * 4 + c] * fx
        const low = data[(y1 * width + x0) * 4 + c] * (1 - fx) + data[(y1 * width + x1) * 4 + c] * fx
        out[c] += (top * (1 - fy) + low * fy) / (steps * steps * 255)
      }
    }
  }
}
