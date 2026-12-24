import { pictureSvg, separateSvg } from '../separation/browser'
import type { SeparationOptions } from '../separation/separate'
import type { EffectPass } from '../effects/shader'
import { svgToPngBlob } from '../engine/rasterize'

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  URL.revokeObjectURL(url)
}

/** Saves the picture as PNG, SVG and its file, when it has one. `print` is what the pixels are drawn from, where that is not the SVG; `back` is the other side of a page that folds, and `save` takes the files somewhere other than the downloads. */
export async function exportSvgBundle(base: string, svg: string, width: number, height: number, sidecar: unknown, scale = 1, effects?: EffectPass, separation?: SeparationOptions | null, print = svg, back?: HTMLCanvasElement, save: (blob: Blob, filename: string) => unknown = downloadBlob) {
  const [w, h] = [Math.round(width * scale), Math.round(height * scale)]
  const separated = separation ? await separateSvg(print, w, h, separation) : undefined
  await save(separated && !effects ? separated.preview : await svgToPngBlob(separated ? await pictureSvg(separated.preview, w, h) : print, w, h, effects, back), `${base}.png`)
  for (const { role, png } of separated?.plates ?? []) await save(png, `${base}.plate-${role}.png`)
  await save(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }), `${base}.svg`)
  if (sidecar !== undefined) await save(new Blob([JSON.stringify(sidecar, null, 2)], { type: 'application/json;charset=utf-8' }), `${base}.json`)
}
