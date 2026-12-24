import { renderPool } from '../render/pool'
import { type PlateRole, type Raster, type SeparationOptions } from './separate'

/*
 * The browser side of spot separation: draw an SVG to pixels, separate, encode PNG. The CLI's session
 * (`cli/browser.ts`) takes the same steps in headless Chromium, so both write the same pixels.
 */

async function loadSvg(svg: string): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }))
  try {
    const img = new Image()
    img.decoding = 'async'
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve()
      img.onerror = () => reject(new Error('Unable to rasterize SVG'))
      img.src = url
    })
    return img
  } finally {
    URL.revokeObjectURL(url)
  }
}

/** RGBA pixels of an SVG drawn at `width × height` (the `svgToPngBlob` draw). */
export async function rasterizeSvg(svg: string, width: number, height: number): Promise<Raster> {
  const img = await loadSvg(svg)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) throw new Error('Canvas is unavailable')
  context.drawImage(img, 0, 0, width, height)
  return { width, height, data: context.getImageData(0, 0, width, height).data }
}

export async function encodePng(raster: Raster): Promise<Blob> {
  const canvas = document.createElement('canvas')
  canvas.width = raster.width
  canvas.height = raster.height
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Canvas is unavailable')
  context.putImageData(new ImageData(raster.data as Uint8ClampedArray<ArrayBuffer>, raster.width, raster.height), 0, 0)
  return new Promise<Blob>((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('PNG export failed'))), 'image/png'))
}

/**
 * The overprint preview and one plate per used role, as PNG. The separation runs in a render worker and the
 * PNGs are encoded one at a time, so a 4x export neither freezes the page nor holds every canvas at once.
 */
export async function separateSvg(svg: string, width: number, height: number, options: SeparationOptions): Promise<{ preview: Blob; plates: { role: PlateRole; png: Blob }[] }> {
  const raster = await rasterizeSvg(svg, width, height)
  const { plates, preview } = await renderPool().schedule({ type: 'separate', raster, options, plates: true }, { lane: 1 }).promise
  const pngs: { role: PlateRole; png: Blob }[] = []
  for (const plate of plates) pngs.push({ role: plate.role, png: await encodePng(plate.raster) })
  return { preview: await encodePng(preview), plates: pngs }
}

function dataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}

/** A picture as an SVG that holds it as one image, for what takes an SVG. */
export async function pictureSvg(png: Blob, width: number, height: number): Promise<string> {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><image href="${await dataUrl(png)}" width="${width}" height="${height}" /></svg>`
}

/** The overprint preview of a raster, separated in a render worker. */
export async function separatedPreview(raster: Raster, options: SeparationOptions, signal?: AbortSignal): Promise<Raster> {
  return (await renderPool().schedule({ type: 'separate', raster, options }, { lane: 1, signal }).promise).preview
}

/** A loop frame: an SVG holding the separated preview as one image. */
export async function separatedFrameSvg(svg: string, width: number, height: number, options: SeparationOptions): Promise<string> {
  return pictureSvg(await encodePng(await separatedPreview(await rasterizeSvg(svg, width, height), options)), width, height)
}
